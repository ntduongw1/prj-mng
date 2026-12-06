import type {
  AppState,
  AuditEvent,
  CoordinationTask,
  EpistemicStatus,
  EvidenceItem,
  HandoverSnapshot,
  ImpactAssessment,
  LifecycleStage,
  LifecycleStageId,
  ProposedAction,
  QuotaEntry,
  ResourceLock,
  Result,
  StageStatus,
  TaskDependency,
  ToolId,
  TruthSource,
  WritePermission,
} from './types';

const TOOL_IDS: ReadonlySet<string> = new Set(['chatgpt', 'antigravity', 'codex', 'human']);
const EPISTEMIC_STATUSES: ReadonlySet<string> = new Set(['verified', 'assumption', 'missing', 'unverified']);
const STAGE_IDS: readonly LifecycleStageId[] = ['intake', 'spec', 'execution', 'review2', 'acceptance'];
const STAGE_ID_SET: ReadonlySet<string> = new Set(STAGE_IDS);
const STAGE_STATUSES: ReadonlySet<string> = new Set([
  'not_started',
  'in_progress',
  'blocked',
  'waiting_approval',
  'completed',
]);
const WRITE_PERMISSIONS: ReadonlySet<string> = new Set([
  'read-only',
  'single-writer-git',
  'sandbox-write',
  'blocked',
]);
const LOCK_KEYS: ReadonlySet<string> = new Set([
  'git-working-tree',
  'chrome-default',
  'tinkercad-profile',
  'cross-cli-readonly',
]);
const QUOTA_TOOLS: ReadonlySet<string> = new Set(['chatgpt', 'antigravity', 'codex']);
const QUOTA_LEVELS: ReadonlySet<string> = new Set(['normal', 'warning', 'critical', 'unknown']);
const TRUTH_KINDS: ReadonlySet<string> = new Set(['bridge', 'agents', 'handover', 'notion', 'git', 'kanzo']);
const AUDIT_KINDS: ReadonlySet<string> = new Set([
  'decision',
  'config_change',
  'handover',
  'import_applied',
  'lock_update',
  'stage_update',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function formatUnknownValue(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return `${value}`;
  }
  return typeof value;
}

function validateStage(raw: unknown, index: number): Result<LifecycleStage> {
  if (!isRecord(raw)) {
    return { ok: false, error: `stages[${index}] không phải object hợp lệ.` };
  }
  if (!isString(raw.id) || !STAGE_ID_SET.has(raw.id)) {
    return { ok: false, error: `stages[${index}].id không hợp lệ.` };
  }
  if (!isString(raw.label) || !isString(raw.gateCondition) || !isString(raw.evidenceRef) || !isString(raw.missingNote)) {
    return { ok: false, error: `stages[${index}] thiếu trường chuỗi bắt buộc.` };
  }
  if (!isString(raw.ownerTool) || !TOOL_IDS.has(raw.ownerTool)) {
    return { ok: false, error: `stages[${index}].ownerTool không hợp lệ.` };
  }
  if (!isString(raw.permission) || !WRITE_PERMISSIONS.has(raw.permission)) {
    return { ok: false, error: `stages[${index}].permission không hợp lệ.` };
  }
  if (!isString(raw.status) || !STAGE_STATUSES.has(raw.status)) {
    return { ok: false, error: `stages[${index}].status không hợp lệ.` };
  }
  if (!isString(raw.verificationStatus) || !EPISTEMIC_STATUSES.has(raw.verificationStatus)) {
    return { ok: false, error: `stages[${index}].verificationStatus không hợp lệ.` };
  }

  return {
    ok: true,
    data: {
      id: raw.id as LifecycleStageId,
      label: raw.label,
      ownerTool: raw.ownerTool as ToolId,
      permission: raw.permission as WritePermission,
      status: raw.status as StageStatus,
      gateCondition: raw.gateCondition,
      evidenceRef: raw.evidenceRef,
      verificationStatus: raw.verificationStatus as EpistemicStatus,
      missingNote: raw.missingNote,
    },
  };
}

function validateDependency(raw: unknown, index: number): Result<TaskDependency> {
  if (!isRecord(raw)) {
    return { ok: false, error: `dependencies[${index}] không phải object hợp lệ.` };
  }
  if (!isNonEmptyString(raw.id) || !isString(raw.label) || !isString(raw.waitingOn)) {
    return { ok: false, error: `dependencies[${index}] thiếu trường chuỗi.` };
  }
  if (raw.status !== 'open' && raw.status !== 'resolved' && raw.status !== 'blocked') {
    return { ok: false, error: `dependencies[${index}].status không hợp lệ.` };
  }
  if (!isString(raw.verificationStatus) || !EPISTEMIC_STATUSES.has(raw.verificationStatus)) {
    return { ok: false, error: `dependencies[${index}].verificationStatus không hợp lệ.` };
  }

  return {
    ok: true,
    data: {
      id: raw.id,
      label: raw.label,
      waitingOn: raw.waitingOn,
      status: raw.status,
      verificationStatus: raw.verificationStatus as EpistemicStatus,
    },
  };
}

function validateEvidenceItem(raw: unknown, index: number): Result<EvidenceItem> {
  if (!isRecord(raw)) {
    return { ok: false, error: `evidenceItems[${index}] không phải object hợp lệ.` };
  }
  if (
    !isNonEmptyString(raw.id) ||
    !isString(raw.title) ||
    !isString(raw.detail) ||
    !isString(raw.sourceRef) ||
    !isString(raw.verifiedAt)
  ) {
    return { ok: false, error: `evidenceItems[${index}] thiếu trường chuỗi.` };
  }
  if (!isString(raw.status) || !EPISTEMIC_STATUSES.has(raw.status)) {
    return { ok: false, error: `evidenceItems[${index}].status không hợp lệ.` };
  }
  if (!isString(raw.ownerTool) || !TOOL_IDS.has(raw.ownerTool)) {
    return { ok: false, error: `evidenceItems[${index}].ownerTool không hợp lệ.` };
  }

  return {
    ok: true,
    data: {
      id: raw.id,
      title: raw.title,
      detail: raw.detail,
      status: raw.status as EpistemicStatus,
      sourceRef: raw.sourceRef,
      verifiedAt: raw.verifiedAt,
      ownerTool: raw.ownerTool as ToolId,
    },
  };
}

function validateLock(raw: unknown, index: number): Result<ResourceLock> {
  if (!isRecord(raw)) {
    return { ok: false, error: `locks[${index}] không phải object hợp lệ.` };
  }
  if (
    !isNonEmptyString(raw.id) ||
    !isString(raw.label) ||
    !isString(raw.targetPathOrProfile) ||
    !isString(raw.evidenceRef) ||
    !isString(raw.conflictNote)
  ) {
    return { ok: false, error: `locks[${index}] thiếu trường chuỗi.` };
  }
  if (!isString(raw.key) || !LOCK_KEYS.has(raw.key)) {
    return { ok: false, error: `locks[${index}].key không hợp lệ.` };
  }
  if (
    !isString(raw.holderTool) ||
    (!TOOL_IDS.has(raw.holderTool) && raw.holderTool !== 'none' && raw.holderTool !== 'unknown')
  ) {
    return { ok: false, error: `locks[${index}].holderTool không hợp lệ.` };
  }
  if (!isString(raw.writeMode) || !WRITE_PERMISSIONS.has(raw.writeMode)) {
    return { ok: false, error: `locks[${index}].writeMode không hợp lệ.` };
  }
  if (!isString(raw.verificationStatus) || !EPISTEMIC_STATUSES.has(raw.verificationStatus)) {
    return { ok: false, error: `locks[${index}].verificationStatus không hợp lệ.` };
  }

  return {
    ok: true,
    data: {
      id: raw.id,
      key: raw.key as ResourceLock['key'],
      label: raw.label,
      targetPathOrProfile: raw.targetPathOrProfile,
      holderTool: raw.holderTool as ResourceLock['holderTool'],
      writeMode: raw.writeMode as WritePermission,
      verificationStatus: raw.verificationStatus as EpistemicStatus,
      evidenceRef: raw.evidenceRef,
      conflictNote: raw.conflictNote,
    },
  };
}

function validateQuota(raw: unknown, index: number): Result<QuotaEntry> {
  if (!isRecord(raw)) {
    return { ok: false, error: `quotas[${index}] không phải object hợp lệ.` };
  }
  if (!isString(raw.tool) || !QUOTA_TOOLS.has(raw.tool)) {
    return { ok: false, error: `quotas[${index}].tool không hợp lệ.` };
  }
  if (!isString(raw.planNote) || !isString(raw.lastCheckedAt) || !isString(raw.policyNote)) {
    return { ok: false, error: `quotas[${index}] thiếu trường chuỗi.` };
  }
  if (!isString(raw.usageLevel) || !QUOTA_LEVELS.has(raw.usageLevel)) {
    return { ok: false, error: `quotas[${index}].usageLevel không hợp lệ.` };
  }
  if (!isString(raw.verificationStatus) || !EPISTEMIC_STATUSES.has(raw.verificationStatus)) {
    return { ok: false, error: `quotas[${index}].verificationStatus không hợp lệ.` };
  }

  return {
    ok: true,
    data: {
      tool: raw.tool as QuotaEntry['tool'],
      planNote: raw.planNote,
      usageLevel: raw.usageLevel as QuotaEntry['usageLevel'],
      verificationStatus: raw.verificationStatus as EpistemicStatus,
      lastCheckedAt: raw.lastCheckedAt,
      policyNote: raw.policyNote,
    },
  };
}

function validateTruthSource(raw: unknown, index: number): Result<TruthSource> {
  if (!isRecord(raw)) {
    return { ok: false, error: `truthSources[${index}] không phải object hợp lệ.` };
  }
  if (
    !isNonEmptyString(raw.id) ||
    !isString(raw.name) ||
    !isString(raw.location) ||
    !isString(raw.role) ||
    !isString(raw.writeBoundary) ||
    !isString(raw.lastVerifiedAt)
  ) {
    return { ok: false, error: `truthSources[${index}] thiếu trường chuỗi.` };
  }
  if (!isString(raw.kind) || !TRUTH_KINDS.has(raw.kind)) {
    return { ok: false, error: `truthSources[${index}].kind không hợp lệ.` };
  }
  if (!isString(raw.syncStatus) || !EPISTEMIC_STATUSES.has(raw.syncStatus)) {
    return { ok: false, error: `truthSources[${index}].syncStatus không hợp lệ.` };
  }

  return {
    ok: true,
    data: {
      id: raw.id,
      name: raw.name,
      kind: raw.kind as TruthSource['kind'],
      location: raw.location,
      role: raw.role,
      writeBoundary: raw.writeBoundary,
      syncStatus: raw.syncStatus as EpistemicStatus,
      lastVerifiedAt: raw.lastVerifiedAt,
    },
  };
}

function validateProposal(raw: unknown, label: string): Result<ProposedAction> {
  if (!isRecord(raw)) {
    return { ok: false, error: `${label} không phải object hợp lệ.` };
  }
  if (!isNonEmptyString(raw.id) || !isString(raw.title) || !isString(raw.rationale)) {
    return { ok: false, error: `${label} thiếu trường chuỗi.` };
  }
  if (
    raw.targetArea !== 'lock' &&
    raw.targetArea !== 'permission' &&
    raw.targetArea !== 'workflow' &&
    raw.targetArea !== 'quota' &&
    raw.targetArea !== 'compliance'
  ) {
    return { ok: false, error: `${label}.targetArea không hợp lệ.` };
  }
  if (raw.status !== 'pending' && raw.status !== 'approved' && raw.status !== 'rejected') {
    return { ok: false, error: `${label}.status không hợp lệ.` };
  }

  return {
    ok: true,
    data: {
      id: raw.id,
      title: raw.title,
      rationale: raw.rationale,
      targetArea: raw.targetArea,
      status: raw.status,
      decidedAt: isString(raw.decidedAt) ? raw.decidedAt : undefined,
      decisionNote: isString(raw.decisionNote) ? raw.decisionNote : undefined,
    },
  };
}

function validateImpactAssessment(raw: unknown, index: number): Result<ImpactAssessment> {
  if (!isRecord(raw)) {
    return { ok: false, error: `impactAssessments[${index}] không phải object hợp lệ.` };
  }
  if (
    !isNonEmptyString(raw.id) ||
    !isString(raw.createdAt) ||
    !isString(raw.title) ||
    !isString(raw.summary) ||
    !isString(raw.sourceRef) ||
    !isString(raw.windowsImpact)
  ) {
    return { ok: false, error: `impactAssessments[${index}] thiếu trường chuỗi.` };
  }
  if (raw.category !== 'official_cli' && raw.category !== 'quota_limit' && raw.category !== 'terms_policy') {
    return { ok: false, error: `impactAssessments[${index}].category không hợp lệ.` };
  }
  if (!isString(raw.sourceStatus) || !EPISTEMIC_STATUSES.has(raw.sourceStatus)) {
    return { ok: false, error: `impactAssessments[${index}].sourceStatus không hợp lệ.` };
  }
  if (!Array.isArray(raw.affectedTools) || !raw.affectedTools.every((t) => isString(t) && TOOL_IDS.has(t))) {
    return { ok: false, error: `impactAssessments[${index}].affectedTools không hợp lệ.` };
  }
  if (new Set(raw.affectedTools).size !== raw.affectedTools.length) {
    return { ok: false, error: `impactAssessments[${index}].affectedTools chứa công cụ trùng lặp.` };
  }
  const proposalsRes = validateArray(raw.proposals, `impactAssessments[${index}].proposals`, (item, idx) =>
    validateProposal(item, `impactAssessments[${index}].proposals[${idx}]`),
  );
  if (!proposalsRes.ok) return proposalsRes;
  const uniqueProposals = ensureUniqueIds(
    proposalsRes.data,
    `impactAssessments[${index}].proposals`,
  );
  if (!uniqueProposals.ok) return uniqueProposals;

  return {
    ok: true,
    data: {
      id: raw.id,
      createdAt: raw.createdAt,
      category: raw.category,
      title: raw.title,
      summary: raw.summary,
      affectedTools: raw.affectedTools as ToolId[],
      sourceStatus: raw.sourceStatus as EpistemicStatus,
      sourceRef: raw.sourceRef,
      windowsImpact: raw.windowsImpact,
      proposals: uniqueProposals.data,
    },
  };
}

function validateHandoverSnapshot(raw: unknown, index: number): Result<HandoverSnapshot> {
  if (!isRecord(raw)) {
    return { ok: false, error: `handovers[${index}] không phải object hợp lệ.` };
  }
  if (!isNonEmptyString(raw.id) || !isString(raw.createdAt) || !isString(raw.currentState)) {
    return { ok: false, error: `handovers[${index}] thiếu trường chuỗi.` };
  }
  if (!isString(raw.fromTool) || !TOOL_IDS.has(raw.fromTool) || !isString(raw.toTool) || !TOOL_IDS.has(raw.toTool)) {
    return { ok: false, error: `handovers[${index}] fromTool/toTool không hợp lệ.` };
  }
  if (!isString(raw.stage) || !STAGE_ID_SET.has(raw.stage)) {
    return { ok: false, error: `handovers[${index}].stage không hợp lệ.` };
  }
  if (
    !isStringArray(raw.verifiedFacts) ||
    !isStringArray(raw.approvedDecisions) ||
    !isStringArray(raw.openAssumptions) ||
    !isStringArray(raw.risks) ||
    !isStringArray(raw.unfinishedItems) ||
    !isStringArray(raw.nextSteps) ||
    !isStringArray(raw.inspectedAreas) ||
    !isStringArray(raw.unverifiedAreas)
  ) {
    return { ok: false, error: `handovers[${index}] có mảng chuỗi không hợp lệ.` };
  }

  return {
    ok: true,
    data: {
      id: raw.id,
      createdAt: raw.createdAt,
      taskCode: isString(raw.taskCode) ? raw.taskCode : '',
      taskTitle: isString(raw.taskTitle) ? raw.taskTitle : '',
      repoOrScope: isString(raw.repoOrScope) ? raw.repoOrScope : '',
      fromTool: raw.fromTool as ToolId,
      toTool: raw.toTool as ToolId,
      stage: raw.stage as LifecycleStageId,
      verifiedFacts: raw.verifiedFacts,
      approvedDecisions: raw.approvedDecisions,
      openAssumptions: raw.openAssumptions,
      missingItems: isStringArray(raw.missingItems) ? raw.missingItems : [],
      currentState: raw.currentState,
      risks: raw.risks,
      unfinishedItems: raw.unfinishedItems,
      nextSteps: raw.nextSteps,
      inspectedAreas: raw.inspectedAreas,
      unverifiedAreas: raw.unverifiedAreas,
    },
  };
}

function validateAuditEvent(raw: unknown, index: number): Result<AuditEvent> {
  if (!isRecord(raw)) {
    return { ok: false, error: `auditLog[${index}] không phải object hợp lệ.` };
  }
  if (!isNonEmptyString(raw.id) || !isString(raw.timestamp) || !isString(raw.summary) || !isString(raw.rationale)) {
    return { ok: false, error: `auditLog[${index}] thiếu trường chuỗi.` };
  }
  if (!isString(raw.kind) || !AUDIT_KINDS.has(raw.kind)) {
    return { ok: false, error: `auditLog[${index}].kind không hợp lệ.` };
  }
  if (!isString(raw.actor) || !TOOL_IDS.has(raw.actor)) {
    return { ok: false, error: `auditLog[${index}].actor không hợp lệ.` };
  }

  if (
    raw.decisionOutcome !== undefined &&
    raw.decisionOutcome !== 'approved' &&
    raw.decisionOutcome !== 'rejected'
  ) {
    return { ok: false, error: `auditLog[${index}].decisionOutcome không hợp lệ.` };
  }

  return {
    ok: true,
    data: {
      id: raw.id,
      timestamp: raw.timestamp,
      kind: raw.kind as AuditEvent['kind'],
      actor: raw.actor as ToolId,
      summary: raw.summary,
      beforeValue: isString(raw.beforeValue) ? raw.beforeValue : undefined,
      afterValue: isString(raw.afterValue) ? raw.afterValue : undefined,
      rationale: raw.rationale,
      relatedId: isString(raw.relatedId) ? raw.relatedId : undefined,
      decisionOutcome: raw.decisionOutcome,
    },
  };
}

function ensureUniqueIds<T extends { id: string }>(
  items: T[],
  fieldName: string,
): Result<T[]> {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) {
      return { ok: false, error: `Trường ${fieldName} có id bị trùng: ${item.id}.` };
    }
    seen.add(item.id);
  }
  return { ok: true, data: items };
}

function validateArray<T>(
  raw: unknown,
  fieldName: string,
  itemValidator: (item: unknown, idx: number) => Result<T>,
): Result<T[]> {
  if (!Array.isArray(raw)) {
    return { ok: false, error: `Trường ${fieldName} phải là mảng.` };
  }
  const result: T[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const validated = itemValidator(raw[i], i);
    if (!validated.ok) return validated;
    result.push(validated.data);
  }
  return { ok: true, data: result };
}

export function validateCoordinationTask(raw: unknown): Result<CoordinationTask> {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Nhiệm vụ không phải object hợp lệ.' };
  }
  if (
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.code) ||
    !isNonEmptyString(raw.title) ||
    !isString(raw.goal) ||
    !isString(raw.repoOrScope) ||
    !isString(raw.createdAt) ||
    !isString(raw.updatedAt)
  ) {
    return { ok: false, error: 'Nhiệm vụ thiếu hoặc sai kiểu các trường chuỗi cơ bản.' };
  }
  if (!isString(raw.repoStatus) || !EPISTEMIC_STATUSES.has(raw.repoStatus)) {
    return { ok: false, error: 'repoStatus không hợp lệ.' };
  }
  if (!isString(raw.currentStage) || !STAGE_ID_SET.has(raw.currentStage)) {
    return { ok: false, error: 'currentStage không hợp lệ.' };
  }

  const stages = validateArray(raw.stages, 'stages', validateStage);
  if (!stages.ok) return stages;
  const presentStageIds = new Set(stages.data.map((s) => s.id));
  if (presentStageIds.size !== stages.data.length || STAGE_IDS.some((id) => !presentStageIds.has(id))) {
    return { ok: false, error: 'stages phải chứa đủ 5 chặng duy nhất từ intake đến acceptance.' };
  }

  const dependencies = validateArray(raw.dependencies, 'dependencies', validateDependency);
  if (!dependencies.ok) return dependencies;
  const uniqueDeps = ensureUniqueIds(dependencies.data, 'dependencies');
  if (!uniqueDeps.ok) return uniqueDeps;

  const evidenceItems = validateArray(raw.evidenceItems, 'evidenceItems', validateEvidenceItem);
  if (!evidenceItems.ok) return evidenceItems;
  const uniqueEvidence = ensureUniqueIds(evidenceItems.data, 'evidenceItems');
  if (!uniqueEvidence.ok) return uniqueEvidence;

  const locks = validateArray(raw.locks, 'locks', validateLock);
  if (!locks.ok) return locks;
  const uniqueLocks = ensureUniqueIds(locks.data, 'locks');
  if (!uniqueLocks.ok) return uniqueLocks;

  const quotas = validateArray(raw.quotas, 'quotas', validateQuota);
  if (!quotas.ok) return quotas;
  const seenQuotaTools = new Set<string>();
  for (const q of quotas.data) {
    if (seenQuotaTools.has(q.tool)) {
      return { ok: false, error: `quotas chứa công cụ trùng lặp (${q.tool}).` };
    }
    seenQuotaTools.add(q.tool);
  }

  const truthSources = validateArray(raw.truthSources, 'truthSources', validateTruthSource);
  if (!truthSources.ok) return truthSources;
  const uniqueSources = ensureUniqueIds(truthSources.data, 'truthSources');
  if (!uniqueSources.ok) return uniqueSources;

  const impactAssessments = validateArray(raw.impactAssessments, 'impactAssessments', validateImpactAssessment);
  if (!impactAssessments.ok) return impactAssessments;
  const uniqueAssessments = ensureUniqueIds(impactAssessments.data, 'impactAssessments');
  if (!uniqueAssessments.ok) return uniqueAssessments;

  const handovers = validateArray(raw.handovers, 'handovers', validateHandoverSnapshot);
  if (!handovers.ok) return handovers;
  const auditLog = validateArray(raw.auditLog, 'auditLog', validateAuditEvent);
  if (!auditLog.ok) return auditLog;

  return {
    ok: true,
    data: {
      id: raw.id,
      code: raw.code,
      title: raw.title,
      goal: raw.goal,
      repoOrScope: raw.repoOrScope,
      repoStatus: raw.repoStatus as EpistemicStatus,
      currentStage: raw.currentStage as LifecycleStageId,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
      stages: stages.data,
      dependencies: uniqueDeps.data,
      evidenceItems: uniqueEvidence.data,
      locks: uniqueLocks.data,
      quotas: quotas.data,
      truthSources: uniqueSources.data,
      impactAssessments: uniqueAssessments.data,
      handovers: handovers.data,
      auditLog: auditLog.data,
    },
  };
}

export function validateAppState(raw: unknown): Result<AppState> {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Trạng thái ứng dụng không phải object hợp lệ.' };
  }
  if (raw.schemaVersion !== 1) {
    return {
      ok: false,
      error: `schemaVersion không được hỗ trợ: ${formatUnknownValue(raw.schemaVersion)}.`,
    };
  }
  if (raw.theme !== 'light' && raw.theme !== 'dark') {
    return { ok: false, error: 'theme phải là "light" hoặc "dark".' };
  }
  const revision = raw.revision === undefined ? 1 : raw.revision;
  if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 1) {
    return { ok: false, error: 'revision phải là số nguyên dương.' };
  }

  const tasks = validateArray(raw.tasks, 'tasks', validateCoordinationTask);
  if (!tasks.ok) return tasks;
  if (tasks.data.length === 0) {
    return { ok: false, error: 'Danh sách tasks không được rỗng.' };
  }
  const uniqueTasks = ensureUniqueIds(tasks.data, 'tasks');
  if (!uniqueTasks.ok) return uniqueTasks;

  if (!isNonEmptyString(raw.activeTaskId) || !tasks.data.some((t) => t.id === raw.activeTaskId)) {
    return { ok: false, error: 'activeTaskId không khớp với bất kỳ nhiệm vụ nào trong tasks.' };
  }

  const preservedAuditLog =
    raw.preservedAuditLog === undefined
      ? { ok: true as const, data: [] as AuditEvent[] }
      : validateArray(raw.preservedAuditLog, 'preservedAuditLog', validateAuditEvent);
  if (!preservedAuditLog.ok) return preservedAuditLog;

  const preservedHandovers =
    raw.preservedHandovers === undefined
      ? { ok: true as const, data: [] as HandoverSnapshot[] }
      : validateArray(raw.preservedHandovers, 'preservedHandovers', validateHandoverSnapshot);
  if (!preservedHandovers.ok) return preservedHandovers;

  return {
    ok: true,
    data: {
      schemaVersion: 1,
      revision,
      theme: raw.theme,
      activeTaskId: raw.activeTaskId,
      tasks: tasks.data,
      preservedAuditLog: preservedAuditLog.data,
      preservedHandovers: preservedHandovers.data,
    },
  };
}
