import { buildHandoverSnapshot, type CreateHandoverInput } from './handover';
import { applyImportPreview } from './importers';
import {
  evaluateTaskReadiness,
  findGitWriterConflict,
  hasBackingVerifiedGitLock,
  isWritePermission,
  normalizeTarget,
} from './safety';
import { createBlankTask, createSeedState } from './seed';
import type {
  AppState,
  AuditEvent,
  CoordinationTask,
  EpistemicStatus,
  EvidenceItem,
  HandoverSnapshot,
  ImpactAssessment,
  ImportPreview,
  LifecycleStage,
  LifecycleStageId,
  ProposedAction,
  QuotaEntry,
  ResourceLock,
  Result,
  TruthSource,
} from './types';

const STAGE_ORDER: readonly LifecycleStageId[] = [
  'intake',
  'spec',
  'execution',
  'review2',
  'acceptance',
];

function nextRevision(state: AppState): number {
  return state.revision + 1;
}

let eventSeq = 0;

function makeAuditEvent(
  input: Omit<AuditEvent, 'id' | 'timestamp'>,
): AuditEvent {
  return {
    ...input,
    id: `audit-${Date.now()}-${++eventSeq}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
  };
}

function dedupeByFingerprint<T>(items: T[], getKey: (item: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const key = getKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function canonicalSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalSerialize(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalSerialize(obj[k])}`).join(',')}}`;
}

function dedupeAuditEvents(items: AuditEvent[]): AuditEvent[] {
  return dedupeByFingerprint(items, (a) => canonicalSerialize(a));
}

function dedupeHandovers(items: HandoverSnapshot[]): HandoverSnapshot[] {
  return dedupeByFingerprint(items, (h) => canonicalSerialize(h));
}

function getActiveTask(state: AppState): CoordinationTask {
  return state.tasks.find((t) => t.id === state.activeTaskId) ?? state.tasks[0];
}

function replaceActiveTask(
  state: AppState,
  nextTask: CoordinationTask,
): AppState {
  const ts = new Date().toISOString();
  return {
    ...state,
    revision: nextRevision(state),
    tasks: state.tasks.map((t) =>
      t.id === nextTask.id ? { ...nextTask, updatedAt: ts } : t,
    ),
  };
}

function commitActiveTaskWithGates(
  state: AppState,
  nextTask: CoordinationTask,
): Result<AppState> {
  const nextState = replaceActiveTask(state, nextTask);
  const gateCheck = validateTasksBusinessGates(nextState.tasks);
  if (!gateCheck.ok) return gateCheck;
  return { ok: true, data: nextState };
}

// Conflict detection delegated to findGitWriterConflict in safety.ts

export function selectTaskTransition(state: AppState, taskId: string): Result<AppState> {
  if (!state.tasks.some((t) => t.id === taskId)) {
    return { ok: false, error: 'Không tìm thấy nhiệm vụ được chọn.' };
  }
  return {
    ok: true,
    data: {
      ...state,
      revision: nextRevision(state),
      activeTaskId: taskId,
    },
  };
}

export function toggleThemeTransition(state: AppState): AppState {
  return {
    ...state,
    revision: nextRevision(state),
    theme: state.theme === 'light' ? 'dark' : 'light',
  };
}

export function createBlankTaskTransition(state: AppState, title?: string): AppState {
  const blank = createBlankTask(title ?? `Nhiệm vụ phối hợp ${state.tasks.length + 1}`);
  return {
    ...state,
    revision: nextRevision(state),
    activeTaskId: blank.id,
    tasks: [blank, ...state.tasks],
  };
}

export function resetToSeedPreservingHistory(
  state: AppState,
  rationale: string,
): Result<AppState> {
  if (!rationale.trim()) {
    return {
      ok: false,
      error: 'Cần nhập lý do trước khi khôi phục khung mẫu (lịch sử cũ vẫn được bảo toàn).',
    };
  }

  const archivedAudits = dedupeAuditEvents([
    ...state.preservedAuditLog,
    ...state.tasks.flatMap((t) => t.auditLog),
  ]);
  const archivedHandovers = dedupeHandovers([
    ...state.preservedHandovers,
    ...state.tasks.flatMap((t) => t.handovers),
  ]);

  const seed = createSeedState();
  const resetEvent = makeAuditEvent({
    kind: 'config_change',
    actor: 'human',
    summary: 'Khôi phục khung mẫu (đã bảo toàn toàn bộ lịch sử quyết định & handover trước đó)',
    afterValue: `Bảo toàn ${archivedAudits.length} nhật ký và ${archivedHandovers.length} handover`,
    rationale: rationale.trim(),
  });

  return {
    ok: true,
    data: {
      ...seed,
      revision: nextRevision(state),
      theme: state.theme,
      preservedAuditLog: [...archivedAudits, resetEvent],
      preservedHandovers: archivedHandovers,
    },
  };
}

export function updateTaskMetaTransition(
  state: AppState,
  patch: {
    title?: string;
    goal?: string;
    repoOrScope?: string;
    repoStatus?: EpistemicStatus;
    currentStage?: LifecycleStageId;
  },
): Result<AppState> {
  const task = getActiveTask(state);
  const nextRepo = patch.repoOrScope !== undefined ? patch.repoOrScope.trim() : task.repoOrScope;
  const repoChanged =
    patch.repoOrScope !== undefined &&
    normalizeTarget(nextRepo) !== normalizeTarget(task.repoOrScope);
  const nextRepoStatus =
    task.repoStatus === 'verified' && repoChanged && nextRepo
      ? 'unverified'
      : (patch.repoStatus ?? task.repoStatus);

  if (nextRepoStatus === 'verified' && !nextRepo) {
    return {
      ok: false,
      error: 'Không thể đánh dấu phạm vi "Đã xác minh" khi đường dẫn repo/phạm vi đang trống.',
    };
  }

  const event = makeAuditEvent({
    kind: patch.currentStage ? 'stage_update' : 'config_change',
    actor: 'human',
    summary: patch.currentStage
      ? `Chuyển chặng hiện tại sang ${patch.currentStage}`
      : 'Cập nhật thông tin phạm vi / mục tiêu nhiệm vụ',
    afterValue: patch.repoOrScope ?? patch.currentStage ?? patch.goal,
    rationale: 'Người dùng cập nhật trên bảng điều phối.',
  });

  return commitActiveTaskWithGates(state, {
    ...task,
    ...patch,
    repoOrScope: nextRepo,
    repoStatus: nextRepo ? nextRepoStatus : 'missing',
    auditLog: [...task.auditLog, event],
  });
}

export function updateStageTransition(
  state: AppState,
  stageId: LifecycleStageId,
  patch: Partial<LifecycleStage>,
  rationale: string,
): Result<AppState> {
  if (!rationale.trim()) {
    return { ok: false, error: 'Cần nhập lý do khi cập nhật chặng phối hợp.' };
  }

  const task = getActiveTask(state);
  const prevStage = task.stages.find((s) => s.id === stageId);
  if (!prevStage) {
    return { ok: false, error: `Không tìm thấy chặng ${stageId}.` };
  }

  const nextStage: LifecycleStage = { ...prevStage, ...patch };

  const event = makeAuditEvent({
    kind: 'stage_update',
    actor: 'human',
    summary: `Cập nhật ${prevStage.label}`,
    beforeValue: `${prevStage.ownerTool} / ${prevStage.permission} / ${prevStage.status} / ${prevStage.verificationStatus}`,
    afterValue: `${nextStage.ownerTool} / ${nextStage.permission} / ${nextStage.status} / ${nextStage.verificationStatus}`,
    rationale: rationale.trim(),
  });

  return commitActiveTaskWithGates(state, {
    ...task,
    stages: task.stages.map((s) => (s.id === stageId ? nextStage : s)),
    auditLog: [...task.auditLog, event],
  });
}

export function addEvidenceTransition(
  state: AppState,
  item: Omit<EvidenceItem, 'id' | 'verifiedAt'>,
): Result<AppState> {
  if (!item.title.trim()) {
    return { ok: false, error: 'Cần nhập tiêu đề dữ kiện.' };
  }
  if (item.status === 'verified' && !item.sourceRef.trim()) {
    return { ok: false, error: 'Trạng thái "Đã xác minh" bắt buộc có nguồn/bằng chứng.' };
  }

  const task = getActiveTask(state);
  const ts = new Date().toISOString();
  const newItem: EvidenceItem = {
    ...item,
    id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    verifiedAt: item.status === 'verified' ? ts : '',
  };

  const event = makeAuditEvent({
    kind: 'config_change',
    actor: 'human',
    summary: `Thêm mục [${item.status}]: ${item.title}`,
    afterValue: item.sourceRef || 'Chưa có nguồn',
    rationale: item.detail,
  });

  return commitActiveTaskWithGates(state, {
    ...task,
    evidenceItems: [...task.evidenceItems, newItem],
    auditLog: [...task.auditLog, event],
  });
}

export function promoteEvidenceTransition(
  state: AppState,
  id: string,
  nextStatus: EpistemicStatus,
  sourceRef: string,
): Result<AppState> {
  if (nextStatus === 'verified' && !sourceRef.trim()) {
    return { ok: false, error: 'Phải nhập nguồn/bằng chứng khi xác minh dữ kiện.' };
  }

  const task = getActiveTask(state);
  const target = task.evidenceItems.find((e) => e.id === id);
  if (!target) {
    return { ok: false, error: 'Không tìm thấy mục dữ kiện.' };
  }

  const ts = new Date().toISOString();
  const event = makeAuditEvent({
    kind: 'decision',
    actor: 'human',
    summary: `Xác minh dữ kiện: ${target.title}`,
    beforeValue: target.status,
    afterValue: `${nextStatus} (${sourceRef.trim()})`,
    rationale: `Người dùng bổ sung bằng chứng: ${sourceRef.trim()}`,
    decisionOutcome: 'approved',
  });

  return commitActiveTaskWithGates(state, {
    ...task,
    evidenceItems: task.evidenceItems.map((e) =>
      e.id === id
        ? { ...e, status: nextStatus, sourceRef: sourceRef.trim(), verifiedAt: ts }
        : e,
    ),
    auditLog: [...task.auditLog, event],
  });
}

export function addDependencyTransition(
  state: AppState,
  label: string,
  waitingOn: string,
): Result<AppState> {
  if (!label.trim()) {
    return { ok: false, error: 'Cần nhập mô tả phụ thuộc.' };
  }
  const task = getActiveTask(state);
  return commitActiveTaskWithGates(state, {
    ...task,
    dependencies: [
      ...task.dependencies,
      {
        id: `dep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: label.trim(),
        waitingOn: waitingOn.trim() || 'Chưa rõ đối tượng chờ',
        status: 'open',
        verificationStatus: 'unverified',
      },
    ],
  });
}

export function toggleDependencyTransition(state: AppState, id: string): Result<AppState> {
  const task = getActiveTask(state);
  if (!task.dependencies.some((d) => d.id === id)) {
    return { ok: false, error: 'Không tìm thấy phụ thuộc.' };
  }
  return commitActiveTaskWithGates(state, {
    ...task,
    dependencies: task.dependencies.map((d) =>
      d.id === id
        ? {
            ...d,
            status: d.status === 'resolved' ? 'open' : 'resolved',
            verificationStatus: d.status === 'resolved' ? 'unverified' : 'verified',
          }
        : d,
    ),
  });
}

export function updateLockTransition(
  state: AppState,
  lockId: string,
  patch: Partial<ResourceLock>,
  rationale: string,
): Result<AppState> {
  if (!rationale.trim()) {
    return { ok: false, error: 'Cần nhập lý do hoặc bằng chứng khi cập nhật khóa tài nguyên.' };
  }

  const task = getActiveTask(state);
  const lockIndex = task.locks.findIndex((l) => l.id === lockId);
  const target = lockIndex >= 0 ? task.locks[lockIndex] : undefined;
  if (!target) {
    return { ok: false, error: 'Không tìm thấy khóa tài nguyên.' };
  }

  const holderChanged = patch.holderTool !== undefined && patch.holderTool !== target.holderTool;
  const modeChanged = patch.writeMode !== undefined && patch.writeMode !== target.writeMode;
  const pathChanged =
    patch.targetPathOrProfile !== undefined &&
    normalizeTarget(patch.targetPathOrProfile) !== normalizeTarget(target.targetPathOrProfile);
  const evidenceChanged =
    patch.evidenceRef !== undefined && patch.evidenceRef.trim() !== target.evidenceRef.trim();

  const merged: ResourceLock = { ...target, ...patch };

  if (
    target.verificationStatus === 'verified' &&
    (holderChanged || modeChanged || pathChanged) &&
    !evidenceChanged
  ) {
    merged.verificationStatus = 'unverified';
  }

  const event = makeAuditEvent({
    kind: 'lock_update',
    actor: 'human',
    summary: `Cập nhật khóa [${target.label}]`,
    beforeValue: `${target.holderTool} · ${target.writeMode} · ${target.verificationStatus}`,
    afterValue: `${merged.holderTool} · ${merged.writeMode} · ${merged.verificationStatus}`,
    rationale: rationale.trim(),
  });

  return commitActiveTaskWithGates(state, {
    ...task,
    locks: task.locks.map((l) => (l.id === lockId ? merged : l)),
    auditLog: [...task.auditLog, event],
  });
}

export function updateQuotaTransition(
  state: AppState,
  tool: QuotaEntry['tool'],
  patch: Partial<QuotaEntry>,
  rationale: string,
): Result<AppState> {
  const task = getActiveTask(state);
  const target = task.quotas.find((q) => q.tool === tool);
  if (!target) {
    return { ok: false, error: `Không tìm thấy cấu hình quota cho ${tool}.` };
  }
  const merged = { ...target, ...patch };
  if (merged.verificationStatus === 'verified' && merged.usageLevel === 'unknown') {
    return {
      ok: false,
      error: 'Không thể xác minh quota khi mức sử dụng vẫn là "Chưa rõ".',
    };
  }

  const event = makeAuditEvent({
    kind: 'config_change',
    actor: 'human',
    summary: `Cập nhật trạng thái Quota công cụ ${tool}`,
    beforeValue: `${target.usageLevel} (${target.verificationStatus})`,
    afterValue: `${merged.usageLevel} (${merged.verificationStatus})`,
    rationale: rationale.trim() || 'Cập nhật kiểm tra quota.',
  });

  return commitActiveTaskWithGates(state, {
    ...task,
    quotas: task.quotas.map((q) => (q.tool === tool ? merged : q)),
    auditLog: [...task.auditLog, event],
  });
}

export function updateTruthSourceTransition(
  state: AppState,
  id: string,
  patch: Partial<TruthSource>,
  rationale: string,
): Result<AppState> {
  const task = getActiveTask(state);
  const target = task.truthSources.find((s) => s.id === id);
  if (!target) {
    return { ok: false, error: 'Không tìm thấy nguồn bền vững.' };
  }
  const merged = { ...target, ...patch };
  if (merged.syncStatus === 'verified' && !merged.location.trim()) {
    return {
      ok: false,
      error: 'Không thể xác minh nguồn bền vững khi đường dẫn / ID đang trống.',
    };
  }

  const event = makeAuditEvent({
    kind: 'config_change',
    actor: 'human',
    summary: rationale.trim() || `Cập nhật nguồn ${target.name}`,
    beforeValue: `${target.location} (${target.syncStatus})`,
    afterValue: `${merged.location} (${merged.syncStatus})`,
    rationale: rationale.trim() || 'Cập nhật nguồn trạng thái bền vững.',
  });

  return commitActiveTaskWithGates(state, {
    ...task,
    truthSources: task.truthSources.map((s) => (s.id === id ? merged : s)),
    auditLog: [...task.auditLog, event],
  });
}

export function applyMarkdownImportTransition(
  state: AppState,
  preview: ImportPreview,
  approvalNote: string,
): Result<AppState> {
  const task = getActiveTask(state);
  const nextTask = applyImportPreview(task, preview, approvalNote);
  const nextState = replaceActiveTask(state, nextTask);
  const gateCheck = validateTasksBusinessGates(nextState.tasks);
  if (!gateCheck.ok) return gateCheck;
  return { ok: true, data: nextState };
}

function validateTasksBusinessGates(candidateTasks: CoordinationTask[]): Result<void> {
  for (const task of candidateTasks) {
    if (task.repoStatus === 'verified' && !task.repoOrScope.trim()) {
      return {
        ok: false,
        error: `Vi phạm cổng nhiệm vụ (${task.code}): repoStatus là "verified" nhưng thiếu repoOrScope.`,
      };
    }

    let readiness: ReturnType<typeof evaluateTaskReadiness> | null = null;
    const getReadiness = () => {
      if (!readiness) {
        readiness = evaluateTaskReadiness(task, candidateTasks);
      }
      return readiness;
    };

    if (task.currentStage === 'acceptance' && !getReadiness().readyForAcceptance) {
      const r = getReadiness();
      return {
        ok: false,
        error: `Vi phạm cổng Nghiệm thu (${task.code}): còn ${r.missingItems.length} mục thiếu, ${r.unverifiedItems.length} mục chưa kiểm chứng, ${r.pendingApprovalsCount} đề xuất chờ duyệt.`,
      };
    }

    for (let stageIdx = 0; stageIdx < task.stages.length; stageIdx += 1) {
      const stage = task.stages[stageIdx];
      if (isWritePermission(stage.permission)) {
        if (!task.repoOrScope.trim() || task.repoStatus !== 'verified') {
          return {
            ok: false,
            error: `Vi phạm cổng quyền ghi (${task.code} · ${stage.label}): không thể cấp ${stage.permission} khi repo chưa được xác minh.`,
          };
        }
        if (!hasBackingVerifiedGitLock(task, stage)) {
          return {
            ok: false,
            error: `Vi phạm cổng khóa Git (${task.code} · ${stage.label}): chỉ được cấp quyền ghi (${stage.permission}) khi khóa Git Working Tree đã được xác minh cho công cụ "${stage.ownerTool}", khớp đường dẫn repo "${task.repoOrScope}" và có bằng chứng kiểm tra.`,
          };
        }
        const conflict = findGitWriterConflict(candidateTasks, {
          taskId: task.id,
          source: 'stage',
          sourceId: stage.id,
          sourceIndex: stageIdx,
          holderTool: stage.ownerTool,
          targetPath: task.repoOrScope,
        });
        if (conflict) {
          return {
            ok: false,
            error: `Vi phạm cổng Single-writer (${task.code} · ${stage.label}): xung đột với ${conflict}.`,
          };
        }
      }

      if (stage.verificationStatus === 'verified' && !stage.evidenceRef.trim()) {
        return {
          ok: false,
          error: `Vi phạm cổng bằng chứng (${task.code} · ${stage.label}): đã gắn verified nhưng thiếu evidenceRef.`,
        };
      }

      if (stage.status === 'completed') {
        if (stage.verificationStatus !== 'verified' || !stage.evidenceRef.trim()) {
          return {
            ok: false,
            error: `Vi phạm cổng chặng (${task.code} · ${stage.label}): completed nhưng chưa verified kèm bằng chứng.`,
          };
        }
        const targetIdx = STAGE_ORDER.indexOf(stage.id);
        for (let i = 0; i < targetIdx; i += 1) {
          const prior = task.stages.find((s) => s.id === STAGE_ORDER[i]);
          if (!prior || prior.status !== 'completed' || prior.verificationStatus !== 'verified') {
            return {
              ok: false,
              error: `Vi phạm cổng thứ tự chặng (${task.code} · ${stage.label}): chặng trước chưa hoàn tất và xác minh.`,
            };
          }
        }
        if (stage.id === 'acceptance' && !getReadiness().readyForAcceptance) {
          const r = getReadiness();
          return {
            ok: false,
            error: `Vi phạm cổng Nghiệm thu (${task.code}): còn ${r.missingItems.length} mục thiếu, ${r.unverifiedItems.length} mục chưa kiểm chứng, ${r.pendingApprovalsCount} đề xuất chờ duyệt.`,
          };
        }
      }
    }

    for (let lockIdx = 0; lockIdx < task.locks.length; lockIdx += 1) {
      const lock = task.locks[lockIdx];
      if (lock.key === 'git-working-tree' && isWritePermission(lock.writeMode)) {
        if (
          lock.verificationStatus !== 'verified' ||
          lock.holderTool === 'none' ||
          lock.holderTool === 'unknown' ||
          !lock.targetPathOrProfile.trim() ||
          !lock.evidenceRef.trim()
        ) {
          return {
            ok: false,
            error: `Vi phạm cổng khóa Git (${task.code} · ${lock.label}): chỉ cấp quyền ghi khi khóa đã xác minh, rõ holder, có đường dẫn và bằng chứng.`,
          };
        }
        const conflict = findGitWriterConflict(candidateTasks, {
          taskId: task.id,
          source: 'lock',
          sourceId: lock.id,
          sourceIndex: lockIdx,
          holderTool: lock.holderTool,
          targetPath: lock.targetPathOrProfile,
        });
        if (conflict) {
          return {
            ok: false,
            error: `Vi phạm cổng Single-writer (${task.code} · ${lock.label}): xung đột với ${conflict}.`,
          };
        }
      }

      if (
        lock.verificationStatus === 'verified' &&
        (lock.holderTool === 'unknown' ||
          !lock.targetPathOrProfile.trim() ||
          !lock.evidenceRef.trim())
      ) {
        return {
          ok: false,
          error: `Vi phạm cổng khóa (${task.code} · ${lock.label}): verified nhưng thiếu holder/đường dẫn/bằng chứng.`,
        };
      }
    }

    for (const item of task.evidenceItems) {
      if (item.status === 'verified' && !item.sourceRef.trim()) {
        return {
          ok: false,
          error: `Vi phạm cổng dữ kiện (${task.code} · ${item.title}): verified nhưng thiếu sourceRef.`,
        };
      }
    }

    for (const quota of task.quotas) {
      if (quota.verificationStatus === 'verified' && quota.usageLevel === 'unknown') {
        return {
          ok: false,
          error: `Vi phạm cổng quota (${task.code} · ${quota.tool}): verified nhưng usageLevel là unknown.`,
        };
      }
    }

    for (const src of task.truthSources) {
      if (src.syncStatus === 'verified' && !src.location.trim()) {
        return {
          ok: false,
          error: `Vi phạm cổng nguồn bền vững (${task.code} · ${src.name}): verified nhưng thiếu location.`,
        };
      }
    }

    for (const assessment of task.impactAssessments) {
      if (assessment.sourceStatus === 'verified' && !assessment.sourceRef.trim()) {
        return {
          ok: false,
          error: `Vi phạm cổng đánh giá tác động (${task.code} · ${assessment.title}): đã gắn verified nhưng thiếu sourceRef.`,
        };
      }
    }
  }

  return { ok: true, data: undefined };
}

function validateDecidedProposalsInvariant(
  prevTask: CoordinationTask,
  importedTask: CoordinationTask,
): Result<void> {
  const decidedMap = new Map<string, { status: 'approved' | 'rejected'; title: string }>();
  for (const assessment of prevTask.impactAssessments) {
    for (const proposal of assessment.proposals) {
      if (proposal.status !== 'pending') {
        decidedMap.set(`${assessment.id}:${proposal.id}`, {
          status: proposal.status,
          title: proposal.title,
        });
      }
    }
  }
  if (decidedMap.size === 0) {
    return { ok: true, data: undefined };
  }

  const importedMap = new Map<string, ProposedAction['status']>();
  for (const assessment of importedTask.impactAssessments) {
    for (const proposal of assessment.proposals) {
      importedMap.set(`${assessment.id}:${proposal.id}`, proposal.status);
    }
  }

  for (const [key, prevProp] of decidedMap.entries()) {
    if (importedMap.has(key) && importedMap.get(key) !== prevProp.status) {
      return {
        ok: false,
        error: `Vi phạm cổng bất biến quyết định (${importedTask.code} · ${prevProp.title}): đề xuất đã chốt "${prevProp.status}" không thể chuyển thành "${importedMap.get(key)}" qua bản nhập JSON.`,
      };
    }
  }
  return { ok: true, data: undefined };
}

export function applyJsonSnapshotTransition(
  state: AppState,
  rawSnapshot: NonNullable<ImportPreview['rawSnapshot']>,
  note: string,
): Result<AppState> {
  const ts = new Date().toISOString();
  const activeTask = getActiveTask(state);
  const reason = note.trim() || 'Người dùng xác nhận nạp snapshot JSON.';

  if ('tasks' in rawSnapshot && Array.isArray(rawSnapshot.tasks)) {
    const existingById = new Map(state.tasks.map((t) => [t.id, t]));
    const importedIds = new Set(rawSnapshot.tasks.map((t) => t.id));

    const displacedAudits = state.tasks
      .filter((t) => !importedIds.has(t.id))
      .flatMap((t) => t.auditLog);
    const displacedHandovers = state.tasks
      .filter((t) => !importedIds.has(t.id))
      .flatMap((t) => t.handovers);

    const mergedTasks = rawSnapshot.tasks.map((impTask) => {
      const prevTask = existingById.get(impTask.id);
      const mergedAudits = dedupeAuditEvents([
        ...(prevTask?.auditLog ?? []),
        ...impTask.auditLog,
      ]);
      const mergedHandovers = dedupeHandovers([
        ...(prevTask?.handovers ?? []),
        ...impTask.handovers,
      ]);
      return {
        ...impTask,
        auditLog: mergedAudits,
        handovers: mergedHandovers,
      };
    });

    for (const impTask of rawSnapshot.tasks) {
      const prevTask = existingById.get(impTask.id);
      if (prevTask) {
        const invariantCheck = validateDecidedProposalsInvariant(prevTask, impTask);
        if (!invariantCheck.ok) return invariantCheck;
      }
    }

    const gateCheck = validateTasksBusinessGates(mergedTasks);
    if (!gateCheck.ok) return gateCheck;

    const importEvent = makeAuditEvent({
      kind: 'import_applied',
      actor: 'human',
      summary: `Nạp toàn bộ snapshot JSON (${rawSnapshot.tasks.length} nhiệm vụ, bảo toàn lịch sử append-only)`,
      rationale: reason,
    });

    const targetId = mergedTasks.some((t) => t.id === rawSnapshot.activeTaskId)
      ? rawSnapshot.activeTaskId
      : mergedTasks[0].id;

    return {
      ok: true,
      data: {
        ...state,
        revision: nextRevision(state),
        activeTaskId: targetId,
        tasks: mergedTasks.map((t) =>
          t.id === targetId ? { ...t, updatedAt: ts, auditLog: [...t.auditLog, importEvent] } : t,
        ),
        preservedAuditLog: dedupeAuditEvents([
          ...state.preservedAuditLog,
          ...(rawSnapshot.preservedAuditLog ?? []),
          ...displacedAudits,
        ]),
        preservedHandovers: dedupeHandovers([
          ...state.preservedHandovers,
          ...(rawSnapshot.preservedHandovers ?? []),
          ...displacedHandovers,
        ]),
      },
    };
  }

  const importedTask = rawSnapshot as CoordinationTask;
  const invariantCheck = validateDecidedProposalsInvariant(activeTask, importedTask);
  if (!invariantCheck.ok) return invariantCheck;

  const importEvent = makeAuditEvent({
    kind: 'import_applied',
    actor: 'human',
    summary: `Nạp snapshot JSON cho nhiệm vụ ${importedTask.code} (bảo toàn lịch sử cũ)`,
    rationale: reason,
  });

  const mergedTask: CoordinationTask = {
    ...importedTask,
    id: activeTask.id,
    auditLog: [...dedupeAuditEvents([...activeTask.auditLog, ...importedTask.auditLog]), importEvent],
    handovers: dedupeHandovers([...activeTask.handovers, ...importedTask.handovers]),
  };

  const nextState = replaceActiveTask(state, mergedTask);
  const gateCheck = validateTasksBusinessGates(nextState.tasks);
  if (!gateCheck.ok) return gateCheck;

  return { ok: true, data: nextState };
}

export function createAssessmentTransition(
  state: AppState,
  assessment: ImpactAssessment,
): Result<AppState> {
  const task = getActiveTask(state);
  if (task.impactAssessments.some((a) => a.id === assessment.id)) {
    return { ok: false, error: 'Đánh giá tác động bị trùng ID.' };
  }
  if (new Set(assessment.affectedTools).size !== assessment.affectedTools.length) {
    return { ok: false, error: 'Đánh giá tác động chứa công cụ chịu ảnh hưởng trùng lặp.' };
  }
  const seenProposalIds = new Set<string>();
  for (const proposal of assessment.proposals) {
    if (seenProposalIds.has(proposal.id)) {
      return { ok: false, error: `Đánh giá tác động có đề xuất bị trùng ID: ${proposal.id}.` };
    }
    seenProposalIds.add(proposal.id);
  }
  const event = makeAuditEvent({
    kind: 'config_change',
    actor: 'human',
    summary: `Tạo đánh giá tác động: "${assessment.title}"`,
    afterValue: `Sinh ${assessment.proposals.length} đề xuất ở trạng thái Chờ xác nhận`,
    rationale: assessment.windowsImpact,
    relatedId: assessment.id,
  });

  return commitActiveTaskWithGates(state, {
    ...task,
    impactAssessments: [assessment, ...task.impactAssessments],
    auditLog: [...task.auditLog, event],
  });
}

export function decideProposalTransition(
  state: AppState,
  assessmentId: string,
  proposalId: string,
  decision: 'approved' | 'rejected',
  note: string,
): Result<AppState> {
  const trimmedNote = note.trim();
  if (!trimmedNote) {
    return {
      ok: false,
      error: 'Cần nhập lý do khi phê duyệt hoặc từ chối đề xuất.',
    };
  }
  const task = getActiveTask(state);
  const ts = new Date().toISOString();
  const targetAssessment = task.impactAssessments.find((a) => a.id === assessmentId);
  if (!targetAssessment) {
    return { ok: false, error: 'Không tìm thấy đánh giá tác động.' };
  }
  const targetProposal = targetAssessment.proposals.find((p) => p.id === proposalId);
  if (!targetProposal) {
    return { ok: false, error: 'Không tìm thấy đề xuất cần phê duyệt.' };
  }
  if (targetProposal.status !== 'pending') {
    return {
      ok: false,
      error: 'Đề xuất này đã được chốt trước đó và không thể phê duyệt lại.',
    };
  }

  const event = makeAuditEvent({
    kind: 'decision',
    actor: 'human',
    summary: `${decision === 'approved' ? 'PHÊ DUYỆT' : 'TỪ CHỐI'} đề xuất: ${targetProposal.title}`,
    beforeValue: 'Chờ xác nhận',
    afterValue: decision === 'approved' ? 'Đã phê duyệt' : 'Đã từ chối',
    rationale: trimmedNote,
    relatedId: proposalId,
    decisionOutcome: decision,
  });

  return commitActiveTaskWithGates(state, {
    ...task,
    impactAssessments: task.impactAssessments.map((a) =>
      a.id === assessmentId
        ? {
            ...a,
            proposals: a.proposals.map((p) =>
              p.id === proposalId
                ? { ...p, status: decision, decidedAt: ts, decisionNote: trimmedNote }
                : p,
            ),
          }
        : a,
    ),
    auditLog: [...task.auditLog, event],
  });
}

export function createHandoverTransition(
  state: AppState,
  input: CreateHandoverInput,
): AppState {
  const task = getActiveTask(state);
  const snapshot: HandoverSnapshot = buildHandoverSnapshot(task, input, state.tasks);
  const event = makeAuditEvent({
    kind: 'handover',
    actor: snapshot.fromTool,
    summary: `Lưu Handover từ ${snapshot.fromTool} → ${snapshot.toTool} (chặng ${snapshot.stage})`,
    afterValue: `Đã xác minh: ${snapshot.verifiedFacts.length} · Chưa kiểm chứng: ${snapshot.unverifiedAreas.length}`,
    rationale: snapshot.currentState,
    relatedId: snapshot.id,
  });

  return replaceActiveTask(state, {
    ...task,
    handovers: [...task.handovers, snapshot],
    auditLog: [...task.auditLog, event],
  });
}
