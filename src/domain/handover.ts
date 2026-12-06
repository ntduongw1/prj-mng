import { evaluateTaskReadiness } from './safety';
import type { CoordinationTask, HandoverSnapshot, ToolId } from './types';

export interface CreateHandoverInput {
  fromTool: ToolId;
  toTool: ToolId;
  currentState: string;
  nextSteps: string[];
}

export function collectApprovedDecisionLines(task: CoordinationTask): string[] {
  const approvedProposals = task.impactAssessments.flatMap((assessment) =>
    assessment.proposals
      .filter((p) => p.status === 'approved')
      .map(
        (p) =>
          `[Đề xuất đã duyệt] ${p.title} (${p.decisionNote || p.rationale})`,
      ),
  );

  const approvedAuditDecisions = task.auditLog
    .filter((a) => a.kind === 'decision' && a.decisionOutcome === 'approved')
    .map((a) => `${a.summary} (${a.rationale})`);

  return Array.from(new Set([...approvedProposals, ...approvedAuditDecisions]));
}

export function projectTaskToHandoverFields(
  task: CoordinationTask,
  allTasks?: CoordinationTask[],
) {
  const readiness = evaluateTaskReadiness(task, allTasks);

  const verifiedFacts = task.evidenceItems
    .filter((item) => item.status === 'verified')
    .map((item) => `${item.title} (${item.sourceRef || 'không rõ nguồn'})`);

  const openAssumptions = task.evidenceItems
    .filter((item) => item.status === 'assumption')
    .map((item) => `${item.title}: ${item.detail}`);

  const missingItems = readiness.missingItems.map(
    (m) => `[${m.area}] ${m.label}: ${m.detail}`,
  );

  const unverifiedAreas = Array.from(
    new Set([
      ...readiness.unverifiedItems.map((u) => `[${u.area}] ${u.label}: ${u.detail}`),
      ...task.locks
        .filter((l) => l.verificationStatus !== 'verified')
        .map((l) => `[${l.verificationStatus}] ${l.label}`),
    ]),
  );

  const approvedDecisions = collectApprovedDecisionLines(task);
  const risks = task.locks.map((l) => `${l.label}: ${l.conflictNote}`);
  const unfinishedItems = task.stages
    .filter((s) => s.status !== 'completed')
    .map((s) => `${s.label} (${s.missingNote})`);
  const inspectedAreas = task.truthSources
    .filter((s) => s.syncStatus === 'verified')
    .map((s) => `${s.name}: ${s.location}`);

  return {
    verifiedFacts,
    approvedDecisions,
    openAssumptions,
    missingItems,
    risks,
    unfinishedItems,
    inspectedAreas,
    unverifiedAreas,
  };
}

export function buildHandoverSnapshot(
  task: CoordinationTask,
  input: CreateHandoverInput,
  allTasks?: CoordinationTask[],
): HandoverSnapshot {
  const projected = projectTaskToHandoverFields(task, allTasks);

  return {
    id: `ho-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    taskCode: task.code,
    taskTitle: task.title,
    repoOrScope: task.repoOrScope,
    fromTool: input.fromTool,
    toTool: input.toTool,
    stage: task.currentStage,
    ...projected,
    currentState: input.currentState.trim() || 'Chưa ghi trạng thái tóm tắt.',
    nextSteps: input.nextSteps,
  };
}
