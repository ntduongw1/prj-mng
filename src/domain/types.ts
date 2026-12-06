export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export type ToolId = 'chatgpt' | 'antigravity' | 'codex' | 'human';

export type EpistemicStatus = 'verified' | 'assumption' | 'missing' | 'unverified';

export type LifecycleStageId = 'intake' | 'spec' | 'execution' | 'review2' | 'acceptance';

export type StageStatus =
  | 'not_started'
  | 'in_progress'
  | 'blocked'
  | 'waiting_approval'
  | 'completed';

export type WritePermission = 'read-only' | 'single-writer-git' | 'sandbox-write' | 'blocked';

export interface EvidenceItem {
  id: string;
  title: string;
  detail: string;
  status: EpistemicStatus;
  sourceRef: string;
  verifiedAt: string;
  ownerTool: ToolId;
}

export interface LifecycleStage {
  id: LifecycleStageId;
  label: string;
  ownerTool: ToolId;
  permission: WritePermission;
  status: StageStatus;
  gateCondition: string;
  evidenceRef: string;
  verificationStatus: EpistemicStatus;
  missingNote: string;
}

export interface TaskDependency {
  id: string;
  label: string;
  waitingOn: string;
  status: 'open' | 'resolved' | 'blocked';
  verificationStatus: EpistemicStatus;
}

export interface ResourceLock {
  id: string;
  key: 'git-working-tree' | 'chrome-default' | 'tinkercad-profile' | 'cross-cli-readonly';
  label: string;
  targetPathOrProfile: string;
  holderTool: ToolId | 'none' | 'unknown';
  writeMode: WritePermission;
  verificationStatus: EpistemicStatus;
  evidenceRef: string;
  conflictNote: string;
}

export interface QuotaEntry {
  tool: Exclude<ToolId, 'human'>;
  planNote: string;
  usageLevel: 'normal' | 'warning' | 'critical' | 'unknown';
  verificationStatus: EpistemicStatus;
  lastCheckedAt: string;
  policyNote: string;
}

export interface TruthSource {
  id: string;
  name: string;
  kind: 'bridge' | 'agents' | 'handover' | 'notion' | 'git' | 'kanzo';
  location: string;
  role: string;
  writeBoundary: string;
  syncStatus: EpistemicStatus;
  lastVerifiedAt: string;
}

export interface ProposedAction {
  id: string;
  title: string;
  rationale: string;
  targetArea: 'lock' | 'permission' | 'workflow' | 'quota' | 'compliance';
  status: 'pending' | 'approved' | 'rejected';
  decidedAt?: string;
  decisionNote?: string;
}

export interface ImpactAssessment {
  id: string;
  createdAt: string;
  category: 'official_cli' | 'quota_limit' | 'terms_policy';
  title: string;
  summary: string;
  affectedTools: ToolId[];
  sourceStatus: EpistemicStatus;
  sourceRef: string;
  windowsImpact: string;
  proposals: ProposedAction[];
}

export interface HandoverSnapshot {
  id: string;
  createdAt: string;
  taskCode: string;
  taskTitle: string;
  repoOrScope: string;
  fromTool: ToolId;
  toTool: ToolId;
  stage: LifecycleStageId;
  verifiedFacts: string[];
  approvedDecisions: string[];
  openAssumptions: string[];
  missingItems: string[];
  currentState: string;
  risks: string[];
  unfinishedItems: string[];
  nextSteps: string[];
  inspectedAreas: string[];
  unverifiedAreas: string[];
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  kind:
    | 'decision'
    | 'config_change'
    | 'handover'
    | 'import_applied'
    | 'lock_update'
    | 'stage_update';
  actor: ToolId;
  summary: string;
  beforeValue?: string;
  afterValue?: string;
  rationale: string;
  relatedId?: string;
  decisionOutcome?: 'approved' | 'rejected';
}

export interface CoordinationTask {
  id: string;
  code: string;
  title: string;
  goal: string;
  repoOrScope: string;
  repoStatus: EpistemicStatus;
  currentStage: LifecycleStageId;
  createdAt: string;
  updatedAt: string;
  stages: LifecycleStage[];
  dependencies: TaskDependency[];
  evidenceItems: EvidenceItem[];
  locks: ResourceLock[];
  quotas: QuotaEntry[];
  truthSources: TruthSource[];
  impactAssessments: ImpactAssessment[];
  handovers: HandoverSnapshot[];
  auditLog: AuditEvent[];
}

export interface AppState {
  schemaVersion: 1;
  revision: number;
  theme: 'light' | 'dark';
  activeTaskId: string;
  tasks: CoordinationTask[];
  preservedAuditLog: AuditEvent[];
  preservedHandovers: HandoverSnapshot[];
}

export interface GapItem {
  area: string;
  label: string;
  status: 'missing' | 'unverified';
  detail: string;
}

export interface LockSafetyReport {
  overall: 'verified_safe' | 'unverified' | 'conflict_risk';
  reasons: string[];
  unverifiedCount: number;
  conflictCount: number;
}

export interface TaskReadinessReport {
  readyForAcceptance: boolean;
  missingItems: GapItem[];
  unverifiedItems: GapItem[];
  pendingApprovalsCount: number;
}

export interface ImportPreview {
  format: 'markdown' | 'json';
  title: string;
  fromTool?: ToolId;
  toTool?: ToolId;
  repoOrScope?: string;
  goalLines: string[];
  verifiedFacts: string[];
  openAssumptions: string[];
  risks: string[];
  acceptanceCriteria: string[];
  requestedActions: string[];
  missingFields: string[];
  warnings: string[];
  rawSnapshot?: AppState | CoordinationTask;
}
