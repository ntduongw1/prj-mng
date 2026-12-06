import type {
  CoordinationTask,
  EpistemicStatus,
  GapItem,
  ImpactAssessment,
  LifecycleStage,
  LifecycleStageId,
  LockSafetyReport,
  ProposedAction,
  ResourceLock,
  TaskReadinessReport,
  ToolId,
  WritePermission,
} from './types';

interface ImpactInput {
  category: ImpactAssessment['category'];
  title: string;
  summary: string;
  affectedTools: ToolId[];
  sourceStatus: EpistemicStatus;
  sourceRef: string;
  windowsImpact: string;
}

const PREREQUISITE_STAGE_IDS: readonly LifecycleStageId[] = [
  'intake',
  'spec',
  'execution',
  'review2',
];

function resolveDotSegments(rawRest: string, clampRoot: boolean): string[] {
  const stack: string[] = [];
  for (const seg of rawRest.split('\\')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (stack.length > 0 && stack[stack.length - 1] !== '..') {
        stack.pop();
      } else if (!clampRoot) {
        stack.push('..');
      }
    } else {
      stack.push(seg.toLowerCase());
    }
  }
  return stack;
}

export function normalizeTarget(raw: string): string {
  const trimmed = raw.trim().normalize('NFC');
  if (!trimmed) return '';

  let s = trimmed.replace(/\//g, '\\');

  const uncExtendedMatch = s.match(/^\\\\[?.]\\unc\\(.+)$/i);
  if (uncExtendedMatch) {
    s = `\\\\${uncExtendedMatch[1]}`;
  } else {
    const driveExtendedMatch = s.match(/^\\\\[?.]\\([a-zA-Z]:.*)$/);
    if (driveExtendedMatch) {
      s = driveExtendedMatch[1];
    }
  }

  const uncMatch = s.match(/^\\\\([^\\]+)\\([^\\]+)(?:\\(.*))?$/);
  if (uncMatch && uncMatch[1] !== '.' && uncMatch[1] !== '..' && uncMatch[2] !== '.' && uncMatch[2] !== '..') {
    const root = `\\\\${uncMatch[1].toLowerCase()}\\${uncMatch[2].toLowerCase()}`;
    const stack = resolveDotSegments(uncMatch[3] ?? '', true);
    return stack.length > 0 ? `${root}\\${stack.join('\\')}` : root;
  }

  const driveMatch = s.match(/^([a-zA-Z]:)(\\*)(.*)$/);
  if (driveMatch) {
    const drive = driveMatch[1].toLowerCase();
    const isAbsolute = driveMatch[2].length > 0;
    const stack = resolveDotSegments(driveMatch[3], isAbsolute);
    if (isAbsolute) {
      return stack.length > 0 ? `${drive}\\${stack.join('\\')}` : `${drive}\\`;
    }
    return stack.length > 0 ? `${drive}${stack.join('\\')}` : drive;
  }

  const rootedMatch = s.match(/^\\+(.*)$/);
  if (rootedMatch) {
    const stack = resolveDotSegments(rootedMatch[1], true);
    return stack.length > 0 ? `\\${stack.join('\\')}` : '\\';
  }

  const stack = resolveDotSegments(s, false);
  if (stack.length > 0) return stack.join('\\');
  return s === '.' || s.endsWith('\\.') || s.endsWith('\\..') ? '.' : '';
}

export function isWritePermission(
  mode: WritePermission,
): mode is 'single-writer-git' | 'sandbox-write' {
  return mode === 'single-writer-git' || mode === 'sandbox-write';
}

interface ActiveGitWriter {
  taskId: string;
  taskCode: string;
  source: 'lock' | 'stage';
  sourceId: string;
  sourceIndex?: number;
  holderTool: ToolId | null;
  targetPath: string;
  normalizedTarget: string;
}

export function hasBackingVerifiedGitLock(
  task: CoordinationTask,
  stage: LifecycleStage,
): boolean {
  if (!isWritePermission(stage.permission)) return true;
  const repoTarget = normalizeTarget(task.repoOrScope);
  if (!repoTarget || task.repoStatus !== 'verified') return false;

  return task.locks.some(
    (lock) =>
      lock.key === 'git-working-tree' &&
      lock.verificationStatus === 'verified' &&
      lock.holderTool === stage.ownerTool &&
      Boolean(lock.evidenceRef.trim()) &&
      normalizeTarget(lock.targetPathOrProfile) === repoTarget &&
      (lock.writeMode === stage.permission ||
        (lock.writeMode === 'single-writer-git' && stage.permission === 'sandbox-write')),
  );
}

function buildLockGitWriters(
  taskId: string,
  taskCode: string,
  locks: ResourceLock[],
): ActiveGitWriter[] {
  const writers: ActiveGitWriter[] = [];
  locks.forEach((lock, idx) => {
    if (lock.key === 'git-working-tree' && isWritePermission(lock.writeMode)) {
      writers.push({
        taskId,
        taskCode,
        source: 'lock',
        sourceId: lock.id,
        sourceIndex: idx,
        holderTool:
          lock.holderTool === 'none' || lock.holderTool === 'unknown' ? null : lock.holderTool,
        targetPath: lock.targetPathOrProfile,
        normalizedTarget: normalizeTarget(lock.targetPathOrProfile),
      });
    }
  });
  return writers;
}

function collectActiveGitWriters(tasks: CoordinationTask[]): ActiveGitWriter[] {
  const writers: ActiveGitWriter[] = [];

  for (const task of tasks) {
    writers.push(...buildLockGitWriters(task.id, task.code, task.locks));

    task.stages.forEach((stage, idx) => {
      if (isWritePermission(stage.permission)) {
        writers.push({
          taskId: task.id,
          taskCode: task.code,
          source: 'stage',
          sourceId: stage.id,
          sourceIndex: idx,
          holderTool: stage.ownerTool,
          targetPath: task.repoOrScope,
          normalizedTarget: normalizeTarget(task.repoOrScope),
        });
      }
    });
  }

  return writers;
}

function writersConflict(a: ActiveGitWriter, b: ActiveGitWriter): boolean {
  const sameIndex =
    a.sourceIndex === undefined ||
    b.sourceIndex === undefined ||
    a.sourceIndex === b.sourceIndex;
  if (a.taskId === b.taskId && a.source === b.source && a.sourceId === b.sourceId && sameIndex) {
    return false;
  }
  if (a.normalizedTarget !== b.normalizedTarget) {
    return false;
  }
  if (a.taskId !== b.taskId) {
    return true;
  }
  if (a.source === 'lock' && b.source === 'lock') {
    return true;
  }
  if (a.holderTool === null || b.holderTool === null) {
    return true;
  }
  return a.holderTool !== b.holderTool;
}

export function findGitWriterConflict(
  tasks: CoordinationTask[],
  candidate: {
    taskId: string;
    source: 'lock' | 'stage';
    sourceId: string;
    sourceIndex?: number;
    holderTool: ToolId | null;
    targetPath: string;
  },
): string | null {
  const normalizedTarget = normalizeTarget(candidate.targetPath);
  if (!normalizedTarget) return null;

  const candidateWriter: ActiveGitWriter = {
    taskId: candidate.taskId,
    taskCode: '',
    source: candidate.source,
    sourceId: candidate.sourceId,
    sourceIndex: candidate.sourceIndex,
    holderTool: candidate.holderTool,
    targetPath: candidate.targetPath,
    normalizedTarget,
  };

  for (const w of collectActiveGitWriters(tasks)) {
    if (writersConflict(candidateWriter, w)) {
      const origin = w.source === 'stage' ? `chặng ${w.sourceId}` : 'khóa Git';
      return `${w.taskCode} (${w.holderTool ?? 'unknown'} · ${origin})`;
    }
  }

  return null;
}

export function evaluateLockSafety(
  activeLocks: ResourceLock[],
  allTasks?: CoordinationTask[],
): LockSafetyReport {
  const reasons: string[] = [];
  let unverifiedCount = 0;
  let conflictCount = 0;

  if (activeLocks.length === 0) {
    return {
      overall: 'unverified',
      reasons: ['Chưa khai báo khóa tài nguyên nào — không được coi là an toàn.'],
      unverifiedCount: 1,
      conflictCount: 0,
    };
  }

  for (const lock of activeLocks) {
    const missingTarget = !lock.targetPathOrProfile.trim();
    const missingEvidence = !lock.evidenceRef.trim();
    const unknownHolder = lock.holderTool === 'unknown';

    if (lock.verificationStatus !== 'verified' || missingTarget || missingEvidence || unknownHolder) {
      unverifiedCount += 1;
      if (lock.verificationStatus !== 'verified') {
        reasons.push(
          `${lock.label}: trạng thái ${
            lock.verificationStatus === 'missing' ? 'thiếu dữ liệu' : 'chưa kiểm chứng'
          } — không được tự coi là an toàn.`,
        );
      } else {
        reasons.push(
          `${lock.label}: gắn nhãn verified nhưng thiếu đường dẫn, bằng chứng hoặc holder vẫn chưa rõ.`,
        );
      }
    }

    if (lock.conflictNote.toLowerCase().includes('xung đột thực tế')) {
      conflictCount += 1;
      reasons.push(`${lock.label}: ${lock.conflictNote}`);
    }
  }

  const scopedLocks =
    allTasks && allTasks.length > 0
      ? allTasks.flatMap((t) => t.locks.map((lock) => ({ taskCode: t.code, lock })))
      : activeLocks.map((lock) => ({ taskCode: 'ACTIVE', lock }));

  const gitWriters: ActiveGitWriter[] =
    allTasks && allTasks.length > 0
      ? collectActiveGitWriters(allTasks)
      : buildLockGitWriters('ACTIVE', 'ACTIVE', activeLocks);

  const conflictingGitTargets = new Map<string, Set<string>>();
  for (let i = 0; i < gitWriters.length; i += 1) {
    for (let j = i + 1; j < gitWriters.length; j += 1) {
      if (writersConflict(gitWriters[i], gitWriters[j])) {
        const key = gitWriters[i].normalizedTarget || '__empty_git_target__';
        const holders = conflictingGitTargets.get(key) ?? new Set<string>();
        holders.add(
          `${gitWriters[i].taskCode}:${gitWriters[i].holderTool ?? 'unknown'}(${gitWriters[i].source})`,
        );
        holders.add(
          `${gitWriters[j].taskCode}:${gitWriters[j].holderTool ?? 'unknown'}(${gitWriters[j].source})`,
        );
        conflictingGitTargets.set(key, holders);
      }
    }
  }

  const exclusiveHoldersByKey = new Map<string, Array<{ taskCode: string; lock: ResourceLock }>>();

  for (const entry of scopedLocks) {
    const { lock } = entry;
    const activeHolder = lock.holderTool !== 'none' && lock.holderTool !== 'unknown';

    if ((lock.key === 'chrome-default' || lock.key === 'tinkercad-profile') && activeHolder) {
      const profileKey = `${lock.key}::${normalizeTarget(lock.targetPathOrProfile) || lock.key}`;
      const list = exclusiveHoldersByKey.get(profileKey) ?? [];
      list.push(entry);
      exclusiveHoldersByKey.set(profileKey, list);
    }
  }

  for (const [targetKey, holderSet] of conflictingGitTargets.entries()) {
    conflictCount += 1;
    const holders = [...holderSet].join(', ');
    reasons.push(
      `Xung đột Single-writer Git trên cùng đường dẫn "${
        targetKey === '__empty_git_target__' ? 'chưa rõ đường dẫn' : targetKey
      }" (${holders}).`,
    );
  }

  for (const [, entries] of exclusiveHoldersByKey.entries()) {
    if (entries.length > 1) {
      conflictCount += 1;
      const holders = entries.map((e) => `${e.taskCode}:${e.lock.holderTool}`).join(', ');
      reasons.push(
        `Xung đột profile độc quyền "${entries[0].lock.label}" giữa nhiều công cụ/nhiệm vụ (${holders}).`,
      );
    }
  }

  if (allTasks && allTasks.length > 0) {
    for (const task of allTasks) {
      for (const stage of task.stages) {
        if (isWritePermission(stage.permission) && !hasBackingVerifiedGitLock(task, stage)) {
          unverifiedCount += 1;
          reasons.push(
            `${task.code} · ${stage.label}: đang cấp quyền ghi (${stage.permission}) nhưng chưa có khóa Git Working Tree đã xác minh khớp công cụ và đường dẫn repo.`,
          );
        }
      }
    }
  }

  let overall: LockSafetyReport['overall'] = 'verified_safe';
  if (conflictCount > 0) {
    overall = 'conflict_risk';
  } else if (unverifiedCount > 0) {
    overall = 'unverified';
  }

  return { overall, reasons, unverifiedCount, conflictCount };
}

export function evaluateTaskReadiness(
  task: CoordinationTask,
  allTasks?: CoordinationTask[],
): TaskReadinessReport {
  const missingItems: GapItem[] = [];
  const unverifiedItems: GapItem[] = [];

  if (!task.repoOrScope.trim() || task.repoStatus === 'missing') {
    missingItems.push({
      area: 'Nhiệm vụ',
      label: 'Đường dẫn repo / phạm vi đích',
      status: 'missing',
      detail: 'Chưa xác định repo Git hoặc phạm vi làm việc cụ thể trên Windows.',
    });
  } else if (task.repoStatus !== 'verified') {
    unverifiedItems.push({
      area: 'Nhiệm vụ',
      label: 'Đường dẫn repo / phạm vi đích',
      status: 'unverified',
      detail: `Phạm vi "${task.repoOrScope}" mới ở trạng thái ${task.repoStatus}.`,
    });
  }

  if (task.stages.length < 5) {
    missingItems.push({
      area: 'Chuỗi chặng',
      label: 'Thiếu đầy đủ 5 chặng phối hợp',
      status: 'missing',
      detail: 'Cần đủ 5 chặng từ Tiếp nhận đến Nghiệm thu.',
    });
  }

  for (const stageId of PREREQUISITE_STAGE_IDS) {
    const stage = task.stages.find((s) => s.id === stageId);
    if (!stage) {
      missingItems.push({
        area: 'Chuỗi chặng',
        label: `Thiếu chặng ${stageId}`,
        status: 'missing',
        detail: 'Chặng bắt buộc bị thiếu khỏi danh sách.',
      });
      continue;
    }
    if (stage.status !== 'completed') {
      missingItems.push({
        area: stage.label,
        label: `Chặng chưa hoàn tất (${stage.status})`,
        status: 'missing',
        detail: `Cổng yêu cầu: ${stage.gateCondition}`,
      });
    }
    if (stage.verificationStatus === 'missing' || !stage.evidenceRef.trim()) {
      missingItems.push({
        area: stage.label,
        label: stage.missingNote || 'Thiếu bằng chứng hoàn thành chặng',
        status: 'missing',
        detail: `Cổng: ${stage.gateCondition}`,
      });
    } else if (stage.verificationStatus !== 'verified') {
      unverifiedItems.push({
        area: stage.label,
        label: stage.evidenceRef,
        status: 'unverified',
        detail: `Trạng thái hiện tại: ${stage.verificationStatus}`,
      });
    }
  }

  if (task.evidenceItems.length === 0) {
    missingItems.push({
      area: 'Dữ kiện & Bằng chứng',
      label: 'Chưa có dữ kiện nào được ghi nhận',
      status: 'missing',
      detail: 'Cần ít nhất 1 dữ kiện đã xác minh kèm bằng chứng.',
    });
  } else {
    for (const item of task.evidenceItems) {
      if (item.status === 'missing' || (item.status === 'verified' && !item.sourceRef.trim())) {
        missingItems.push({
          area: 'Dữ kiện & Bằng chứng',
          label: item.title,
          status: 'missing',
          detail: item.detail || 'Thiếu nguồn/bằng chứng cụ thể.',
        });
      } else if (item.status === 'unverified' || item.status === 'assumption') {
        unverifiedItems.push({
          area: 'Dữ kiện & Bằng chứng',
          label: item.title,
          status: 'unverified',
          detail: item.detail,
        });
      }
    }
  }

  for (const dep of task.dependencies) {
    if (dep.status !== 'resolved') {
      missingItems.push({
        area: 'Phụ thuộc (waits_on)',
        label: dep.label,
        status: 'missing',
        detail: `Đang ở trạng thái ${dep.status}: ${dep.waitingOn}`,
      });
    } else if (dep.verificationStatus !== 'verified') {
      unverifiedItems.push({
        area: 'Phụ thuộc (waits_on)',
        label: dep.label,
        status: 'unverified',
        detail: 'Phụ thuộc đã gỡ nhưng chưa xác minh.',
      });
    }
  }

  const lockSafety = evaluateLockSafety(task.locks, allTasks);
  if (lockSafety.overall === 'conflict_risk') {
    missingItems.push({
      area: 'Khóa tài nguyên',
      label: 'Phát hiện nguy cơ xung đột khóa tài nguyên',
      status: 'missing',
      detail: lockSafety.reasons.join(' | '),
    });
  } else if (lockSafety.overall === 'unverified') {
    unverifiedItems.push({
      area: 'Khóa tài nguyên',
      label: 'Chưa kiểm chứng toàn bộ khóa tài nguyên',
      status: 'unverified',
      detail: lockSafety.reasons.join(' | '),
    });
  }

  if (task.quotas.length === 0) {
    missingItems.push({
      area: 'Hạn mức (Quota)',
      label: 'Thiếu thông tin kiểm soát quota',
      status: 'missing',
      detail: 'Cần khai báo trạng thái quota của các công cụ.',
    });
  } else {
    for (const quota of task.quotas) {
      if (quota.verificationStatus === 'missing') {
        missingItems.push({
          area: 'Hạn mức (Quota)',
          label: `Quota ${quota.tool}`,
          status: 'missing',
          detail: quota.policyNote,
        });
      } else if (quota.verificationStatus !== 'verified') {
        unverifiedItems.push({
          area: 'Hạn mức (Quota)',
          label: `Quota ${quota.tool}`,
          status: 'unverified',
          detail: quota.policyNote,
        });
      }
    }
  }

  if (task.truthSources.length === 0) {
    missingItems.push({
      area: 'Nguồn bền vững',
      label: 'Thiếu danh sách nguồn sự thật',
      status: 'missing',
      detail: 'Cần khai báo tối thiểu BRIDGE.md, Git/local và HANDOVER.md.',
    });
  } else {
    for (const src of task.truthSources) {
      if (src.syncStatus === 'missing' || !src.location.trim()) {
        missingItems.push({
          area: 'Nguồn bền vững',
          label: src.name,
          status: 'missing',
          detail: src.location || 'Chưa khai báo đường dẫn/ID.',
        });
      } else if (src.syncStatus !== 'verified') {
        unverifiedItems.push({
          area: 'Nguồn bền vững',
          label: src.name,
          status: 'unverified',
          detail: `Trạng thái đồng bộ: ${src.syncStatus}`,
        });
      }
    }
  }

  const pendingApprovalsCount = task.impactAssessments.reduce(
    (sum, item) => sum + item.proposals.filter((p) => p.status === 'pending').length,
    0,
  );

  for (const item of task.impactAssessments) {
    if (item.sourceStatus === 'verified' && !item.sourceRef.trim()) {
      missingItems.push({
        area: 'Đánh giá tác động',
        label: item.title,
        status: 'missing',
        detail: 'Đã gắn verified nhưng thiếu nguồn tham chiếu.',
      });
    }
  }

  const readyForAcceptance =
    missingItems.length === 0 &&
    unverifiedItems.length === 0 &&
    pendingApprovalsCount === 0 &&
    lockSafety.overall === 'verified_safe';

  return {
    readyForAcceptance,
    missingItems,
    unverifiedItems,
    pendingApprovalsCount,
  };
}

export function generateImpactProposals(input: ImpactInput): ProposedAction[] {
  const batchId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const scopeText = input.affectedTools.join(', ') || 'toàn quy trình';

  if (input.category === 'official_cli') {
    return [
      {
        id: `prop-${batchId}-1`,
        title: 'Giữ chế độ read-only mặc định cho lời gọi cross-CLI cho đến khi kiểm thử bản CLI mới',
        rationale: `Áp dụng cho [${scopeText}]. Nguồn thông tin hiện ở trạng thái "${input.sourceStatus}"; không tự mở quyền ghi khi chưa xác minh hành vi CLI trên Windows.`,
        targetArea: 'permission',
        status: 'pending',
      },
      {
        id: `prop-${batchId}-2`,
        title: 'Kiểm tra binary chính thức & ranh giới auth (không trích xuất OAuth token) trước khi chạy tự động',
        rationale: input.windowsImpact || 'Đảm bảo agy.exe / codex.exe giữ nguyên keyring cục bộ theo BRIDGE.md §3.',
        targetArea: 'compliance',
        status: 'pending',
      },
      {
        id: `prop-${batchId}-3`,
        title: 'Cập nhật ghi chú phiên bản CLI vào BRIDGE.md / Nhật ký cấu hình sau khi người dùng xác nhận',
        rationale: `Tham chiếu nguồn: ${input.sourceRef || 'Chưa cung cấp nguồn chính thức'}.`,
        targetArea: 'workflow',
        status: 'pending',
      },
    ];
  }

  if (input.category === 'quota_limit') {
    return [
      {
        id: `prop-${batchId}-1`,
        title: 'Khóa chạy tác vụ nền / batch tốn quota trên công cụ bị ảnh hưởng',
        rationale: `Phạm vi: [${scopeText}]. Ngăn tiêu hao hạn mức ngoài dự kiến trên Windows khi chưa có phê duyệt mới.`,
        targetArea: 'quota',
        status: 'pending',
      },
      {
        id: `prop-${batchId}-2`,
        title: 'Điều chuyển bước framing / Review 2 sang công cụ còn dư hạn mức theo vai trò BRIDGE.md',
        rationale: input.windowsImpact || 'ChatGPT Chat cho framing/Review 2, hoặc codex exec read-only gọn nhẹ.',
        targetArea: 'workflow',
        status: 'pending',
      },
    ];
  }

  return [
    {
      id: `prop-${batchId}-1`,
      title: 'Tạm giữ trạng thái chặn (blocked) với luồng cross-CLI hoặc profile trình duyệt chịu tác động điều khoản',
      rationale: `Phạm vi: [${scopeText}]. Không tự suy đoán hợp lệ khi điều khoản/compliance thay đổi.`,
      targetArea: 'compliance',
      status: 'pending',
    },
    {
      id: `prop-${batchId}-2`,
      title: 'Yêu cầu người dùng xác nhận điều khoản mới trước khi cập nhật BRIDGE.md và mở lại quy trình',
      rationale: input.windowsImpact || 'Bảo toàn tính tuân thủ cho tài khoản cá nhân trên Windows.',
      targetArea: 'workflow',
      status: 'pending',
    },
  ];
}
