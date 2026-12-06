import { describe, expect, it } from 'vitest';
import { createSeedState } from '../seed';
import {
  addDependencyTransition,
  addEvidenceTransition,
  applyJsonSnapshotTransition,
  createAssessmentTransition,
  createHandoverTransition,
  decideProposalTransition,
  promoteEvidenceTransition,
  resetToSeedPreservingHistory,
  toggleDependencyTransition,
  updateLockTransition,
  updateQuotaTransition,
  updateStageTransition,
  updateTaskMetaTransition,
  updateTruthSourceTransition,
} from '../transitions';

describe('transitions & gates (Findings #1, #3, #11)', () => {
  it('blocks premature single-writer-git and acceptance completion on incomplete seed task', () => {
    const state = createSeedState();

    const elevRes = updateStageTransition(
      state,
      'execution',
      { permission: 'single-writer-git' },
      'Try elevating without verified repo',
    );
    expect(elevRes.ok).toBe(false);

    const compRes = updateStageTransition(
      state,
      'acceptance',
      { status: 'completed' },
      'Try completing acceptance prematurely',
    );
    expect(compRes.ok).toBe(false);

    const moveRes = updateTaskMetaTransition(state, { currentStage: 'acceptance' });
    expect(moveRes.ok).toBe(false);
  });

  it('downgrades verified lock to unverified when holder or mode changes without re-verification', () => {
    const state = createSeedState();
    const lockId = state.tasks[0].locks[3].id;

    const verifiedRes = updateLockTransition(
      state,
      lockId,
      {
        holderTool: 'codex',
        verificationStatus: 'verified',
        evidenceRef: 'checked codex --version',
      },
      'Verify lock',
    );
    expect(verifiedRes.ok).toBe(true);
    if (!verifiedRes.ok) return;

    const changedRes = updateLockTransition(
      verifiedRes.data,
      lockId,
      { holderTool: 'antigravity' },
      'Switch holder',
    );
    expect(changedRes.ok).toBe(true);
    if (!changedRes.ok) return;

    const updatedLock = changedRes.data.tasks[0].locks.find((l) => l.id === lockId);
    expect(updatedLock?.verificationStatus).toBe('unverified');
  });

  it('preserves auditLog and handovers across JSON import and reset (append-only)', () => {
    let state = createSeedState();
    const assessmentRes = createAssessmentTransition(state, {
      id: 'imp-0',
      createdAt: '2026-12-06T00:00:00.000Z',
      category: 'official_cli',
      title: 'CLI update check',
      summary: 'Summary',
      affectedTools: ['codex'],
      sourceStatus: 'verified',
      sourceRef: 'codex --version',
      windowsImpact: 'None',
      proposals: [
        {
          id: 'prop-0',
          title: 'Test proposal',
          rationale: 'Rationale',
          targetArea: 'workflow',
          status: 'pending',
        },
      ],
    });
    expect(assessmentRes.ok).toBe(true);
    if (!assessmentRes.ok) return;
    state = assessmentRes.data;

    const decisionRes = decideProposalTransition(state, 'imp-0', 'prop-0', 'rejected', 'Do not run');
    expect(decisionRes.ok).toBe(true);
    if (!decisionRes.ok) return;
    state = decisionRes.data;
    state = createHandoverTransition(state, {
      fromTool: 'antigravity',
      toTool: 'chatgpt',
      currentState: 'Snapshot before reset',
      nextSteps: ['Verify repo'],
    });

    const prevAuditCount = state.tasks[0].auditLog.length;
    const prevHandoverCount = state.tasks[0].handovers.length;

    const resetRes = resetToSeedPreservingHistory(state, 'Start clean cycle');
    expect(resetRes.ok).toBe(true);
    if (!resetRes.ok) return;

    expect(resetRes.data.preservedAuditLog.length).toBeGreaterThanOrEqual(prevAuditCount);
    expect(resetRes.data.preservedHandovers.length).toBe(prevHandoverCount);

    const freshSnapshot = createSeedState();
    const afterImport = applyJsonSnapshotTransition(
      resetRes.data,
      freshSnapshot,
      'Import fresh snapshot',
    );
    expect(afterImport.ok).toBe(true);
    if (!afterImport.ok) return;
    expect(afterImport.data.preservedAuditLog.length).toBeGreaterThanOrEqual(prevAuditCount);
    expect(afterImport.data.preservedHandovers.length).toBe(prevHandoverCount);
  });

  it('preserves distinct seed audit events across multiple consecutive resets', () => {
    const state1 = createSeedState();
    const reset1 = resetToSeedPreservingHistory(state1, 'First reset');
    expect(reset1.ok).toBe(true);
    if (!reset1.ok) return;

    const reset2 = resetToSeedPreservingHistory(reset1.data, 'Second reset');
    expect(reset2.ok).toBe(true);
    if (!reset2.ok) return;

    const seedEvents = reset2.data.preservedAuditLog.filter((e) =>
      e.summary.includes('Nạp bản khung tối thiểu'),
    );
    expect(seedEvents.length).toBe(2);
  });

  it('rejects JSON snapshot bypassing acceptance or single-writer-git gates', () => {
    const base = createSeedState();
    const bypassed = {
      ...base,
      tasks: [
        {
          ...base.tasks[0],
          stages: base.tasks[0].stages.map((s) => {
            if (s.id === 'execution') {
              return { ...s, permission: 'single-writer-git' as const };
            }
            if (s.id === 'acceptance') {
              return { ...s, status: 'completed' as const, verificationStatus: 'verified' as const, evidenceRef: 'fake' };
            }
            return s;
          }),
        },
      ],
    };

    const res = applyJsonSnapshotTransition(base, bypassed, 'Try bypass');
    expect(res.ok).toBe(false);
  });

  it('blocks sandbox-write on unverified repo, blocks second stage writer, and allows matching lock+stage owner', () => {
    const seed = createSeedState();
    const sandboxDenied = updateStageTransition(
      seed,
      'execution',
      { permission: 'sandbox-write' },
      'Try sandbox-write without verified repo',
    );
    expect(sandboxDenied.ok).toBe(false);

    const verifiedMeta = updateTaskMetaTransition(seed, {
      repoOrScope: 'C:\\Repo',
      repoStatus: 'verified',
    });
    expect(verifiedMeta.ok).toBe(true);
    if (!verifiedMeta.ok) return;

    const lockRes = updateLockTransition(
      verifiedMeta.data,
      'lock-git',
      {
        targetPathOrProfile: 'C:/Repo',
        holderTool: 'antigravity',
        writeMode: 'single-writer-git',
        verificationStatus: 'verified',
        evidenceRef: 'git status clean',
      },
      'Assign git lock to antigravity',
    );
    expect(lockRes.ok).toBe(true);
    if (!lockRes.ok) return;

    const sameOwnerStage = updateStageTransition(
      lockRes.data,
      'execution',
      { permission: 'single-writer-git' },
      'Grant execution write to antigravity',
    );
    expect(sameOwnerStage.ok).toBe(true);
    if (!sameOwnerStage.ok) return;

    const secondWriterStage = updateStageTransition(
      sameOwnerStage.data,
      'review2',
      { permission: 'single-writer-git' },
      'Try granting review2 write to codex',
    );
    expect(secondWriterStage.ok).toBe(false);
  });

  it('preserves audit events differing only in decisionOutcome and handovers differing only in verifiedFacts', () => {
    const base = createSeedState();
    const ts = '2026-12-06T00:00:00.000Z';
    const stateWithRecords = {
      ...base,
      tasks: [
        {
          ...base.tasks[0],
          auditLog: [
            {
              id: 'aud-dup',
              timestamp: ts,
              kind: 'decision' as const,
              actor: 'human' as const,
              summary: 'Quyết định cùng tiêu đề',
              rationale: 'Cùng lý do',
              decisionOutcome: 'approved' as const,
            },
            {
              id: 'aud-dup',
              timestamp: ts,
              kind: 'decision' as const,
              actor: 'human' as const,
              summary: 'Quyết định cùng tiêu đề',
              rationale: 'Cùng lý do',
              decisionOutcome: 'rejected' as const,
            },
          ],
          handovers: [
            {
              id: 'ho-dup',
              createdAt: ts,
              taskCode: 'TASK-001',
              taskTitle: 'T1',
              repoOrScope: 'C:\\Repo',
              fromTool: 'antigravity' as const,
              toTool: 'chatgpt' as const,
              stage: 'spec' as const,
              verifiedFacts: ['Fact A'],
              approvedDecisions: [],
              openAssumptions: [],
              missingItems: [],
              currentState: 'Same state',
              risks: [],
              unfinishedItems: [],
              nextSteps: [],
              inspectedAreas: [],
              unverifiedAreas: [],
            },
            {
              id: 'ho-dup',
              createdAt: ts,
              taskCode: 'TASK-001',
              taskTitle: 'T1',
              repoOrScope: 'C:\\Repo',
              fromTool: 'antigravity' as const,
              toTool: 'chatgpt' as const,
              stage: 'spec' as const,
              verifiedFacts: ['Fact B'],
              approvedDecisions: [],
              openAssumptions: [],
              missingItems: [],
              currentState: 'Same state',
              risks: [],
              unfinishedItems: [],
              nextSteps: [],
              inspectedAreas: [],
              unverifiedAreas: [],
            },
          ],
        },
      ],
    };

    const resetRes = resetToSeedPreservingHistory(stateWithRecords, 'Preserve distinct records');
    expect(resetRes.ok).toBe(true);
    if (!resetRes.ok) return;

    const matchingAudits = resetRes.data.preservedAuditLog.filter((a) => a.id === 'aud-dup');
    expect(matchingAudits.length).toBe(2);
    expect(resetRes.data.preservedHandovers.length).toBe(2);
  });

  it('blocks granting write permission on unverified lock, blocks changing repo onto active writer, and downgrades verified lock when UI keeps verificationStatus: verified', () => {
    const seed = createSeedState();
    const unverifiedLockGrant = updateLockTransition(
      seed,
      'lock-git',
      {
        holderTool: 'antigravity',
        targetPathOrProfile: 'C:\\RepoA',
        writeMode: 'single-writer-git',
        verificationStatus: 'missing',
      },
      'Try write without verified lock',
    );
    expect(unverifiedLockGrant.ok).toBe(false);

    const sandboxUnverifiedLock = updateLockTransition(
      seed,
      'lock-git',
      {
        holderTool: 'antigravity',
        targetPathOrProfile: 'C:\\RepoA',
        writeMode: 'sandbox-write',
        verificationStatus: 'unverified',
      },
      'Try sandbox-write without verified lock',
    );
    expect(sandboxUnverifiedLock.ok).toBe(false);

    // Downgrade verified lock when holder changes even if UI sends verificationStatus: 'verified' with same evidenceRef
    const verifiedLockRes = updateLockTransition(
      seed,
      'lock-cli',
      {
        holderTool: 'codex',
        verificationStatus: 'verified',
        evidenceRef: 'checked codex --version',
      },
      'Verify CLI lock for codex',
    );
    expect(verifiedLockRes.ok).toBe(true);
    if (!verifiedLockRes.ok) return;

    const uiLikeChange = updateLockTransition(
      verifiedLockRes.data,
      'lock-cli',
      {
        holderTool: 'antigravity',
        writeMode: 'read-only',
        targetPathOrProfile: 'codex exec / agy -p (Official unmodified binaries)',
        evidenceRef: 'checked codex --version',
        verificationStatus: 'verified',
      },
      'UI changes holder without new evidence',
    );
    expect(uiLikeChange.ok).toBe(true);
    if (!uiLikeChange.ok) return;
    const cliLock = uiLikeChange.data.tasks[0].locks.find((l) => l.id === 'lock-cli');
    expect(cliLock?.verificationStatus).toBe('unverified');

    // Changing repoOrScope onto another task's active write repo via updateTaskMetaTransition is blocked
    const taskA = {
      ...seed.tasks[0],
      id: 'task-a',
      code: 'TASK-A',
      repoOrScope: 'C:\\RepoA',
      repoStatus: 'verified' as const,
      locks: seed.tasks[0].locks.map((l) =>
        l.id === 'lock-git'
          ? {
              ...l,
              targetPathOrProfile: 'C:\\RepoA',
              holderTool: 'antigravity' as const,
              writeMode: 'single-writer-git' as const,
              verificationStatus: 'verified' as const,
              evidenceRef: 'git status clean',
            }
          : l,
      ),
      stages: seed.tasks[0].stages.map((s) =>
        s.id === 'execution' ? { ...s, ownerTool: 'antigravity' as const, permission: 'single-writer-git' as const } : s,
      ),
    };
    const taskB = {
      ...seed.tasks[0],
      id: 'task-b',
      code: 'TASK-B',
      repoOrScope: 'C:\\RepoB',
      repoStatus: 'verified' as const,
      locks: seed.tasks[0].locks.map((l) =>
        l.id === 'lock-git'
          ? {
              ...l,
              targetPathOrProfile: 'C:\\RepoB',
              holderTool: 'codex' as const,
              writeMode: 'single-writer-git' as const,
              verificationStatus: 'verified' as const,
              evidenceRef: 'git status clean',
            }
          : l,
      ),
      stages: seed.tasks[0].stages.map((s) =>
        s.id === 'execution' ? { ...s, ownerTool: 'codex' as const, permission: 'single-writer-git' as const } : s,
      ),
    };
    const twoTaskState = {
      ...seed,
      activeTaskId: 'task-a',
      tasks: [taskA, taskB],
    };
    const metaConflict = updateTaskMetaTransition(twoTaskState, {
      repoOrScope: 'C:/RepoB',
      repoStatus: 'verified',
    });
    expect(metaConflict.ok).toBe(false);
  });

  it('blocks transitions that break acceptance readiness invariants via validateTasksBusinessGates', () => {
    const seed = createSeedState();
    const ts = '2026-12-06T00:00:00.000Z';
    const baseTask = seed.tasks[0];
    const acceptedTask = {
      ...baseTask,
      repoOrScope: 'C:\\Repo',
      repoStatus: 'verified' as const,
      currentStage: 'acceptance' as const,
      stages: baseTask.stages.map((s) => ({
        ...s,
        permission: 'read-only' as const,
        status: 'completed' as const,
        verificationStatus: 'verified' as const,
        evidenceRef: 'verified-stage-ref',
      })),
      evidenceItems: [
        {
          id: 'ev-ok',
          title: 'Verified build',
          detail: 'All green',
          status: 'verified' as const,
          sourceRef: 'npm run build',
          verifiedAt: ts,
          ownerTool: 'antigravity' as const,
        },
      ],
      dependencies: [
        {
          id: 'dep-ok',
          label: 'Upstream PR',
          waitingOn: 'PR #1',
          status: 'resolved' as const,
          verificationStatus: 'verified' as const,
        },
      ],
      locks: [
        {
          id: 'l-ok',
          key: 'cross-cli-readonly' as const,
          label: 'CLI',
          targetPathOrProfile: 'codex exec',
          holderTool: 'none' as const,
          writeMode: 'read-only' as const,
          verificationStatus: 'verified' as const,
          evidenceRef: 'checked',
          conflictNote: '',
        },
      ],
      quotas: baseTask.quotas.map((q) => ({
        ...q,
        usageLevel: 'normal' as const,
        verificationStatus: 'verified' as const,
        lastCheckedAt: ts,
      })),
      truthSources: baseTask.truthSources.map((src) => ({
        ...src,
        location: src.location || 'C:\\Repo\\docs\\BRIDGE.md',
        syncStatus: 'verified' as const,
        lastVerifiedAt: ts,
      })),
      impactAssessments: [],
    };
    const acceptedState = { ...seed, tasks: [acceptedTask] };

    expect(
      addEvidenceTransition(acceptedState, {
        title: 'Unverified item',
        detail: 'Breaks readiness',
        status: 'unverified',
        sourceRef: '',
        ownerTool: 'antigravity',
      }).ok,
    ).toBe(false);

    expect(
      promoteEvidenceTransition(acceptedState, 'ev-ok', 'unverified', 'Downgrade').ok,
    ).toBe(false);

    expect(
      addDependencyTransition(acceptedState, 'New blocker', 'Other team').ok,
    ).toBe(false);

    expect(toggleDependencyTransition(acceptedState, 'dep-ok').ok).toBe(false);
    expect(toggleDependencyTransition(acceptedState, 'dep-missing').ok).toBe(false);

    expect(
      updateQuotaTransition(
        acceptedState,
        'codex',
        { verificationStatus: 'unverified' },
        'Downgrade quota',
      ).ok,
    ).toBe(false);

    expect(
      updateTruthSourceTransition(
        acceptedState,
        acceptedTask.truthSources[0].id,
        { syncStatus: 'unverified' },
        'Downgrade source',
      ).ok,
    ).toBe(false);

    expect(
      createAssessmentTransition(acceptedState, {
        id: 'imp-pending',
        createdAt: ts,
        category: 'official_cli',
        title: 'Pending assessment',
        summary: 'Has pending proposal',
        affectedTools: ['codex'],
        sourceStatus: 'verified',
        sourceRef: 'codex --version',
        windowsImpact: 'None',
        proposals: [
          {
            id: 'prop-pending',
            title: 'Pending proposal',
            rationale: 'Blocks acceptance',
            targetArea: 'workflow',
            status: 'pending',
          },
        ],
      }).ok,
    ).toBe(false);

    const validEvidenceRes = addEvidenceTransition(acceptedState, {
      title: 'Extra verified check',
      detail: 'Still ready',
      status: 'verified',
      sourceRef: 'vitest.log',
      ownerTool: 'codex',
    });
    expect(validEvidenceRes.ok).toBe(true);
  });

  it('rejects decideProposalTransition when assessmentId or proposalId is missing', () => {
    const seed = createSeedState();
    const assessmentRes = createAssessmentTransition(seed, {
      id: 'imp-real',
      createdAt: '2026-12-06T00:00:00.000Z',
      category: 'quota_limit',
      title: 'Quota check',
      summary: 'Quota notice',
      affectedTools: ['codex'],
      sourceStatus: 'verified',
      sourceRef: 'status',
      windowsImpact: 'None',
      proposals: [
        {
          id: 'prop-real',
          title: 'Real proposal',
          rationale: 'Keep read-only',
          targetArea: 'quota',
          status: 'pending',
        },
      ],
    });
    expect(assessmentRes.ok).toBe(true);
    if (!assessmentRes.ok) return;

    const missingAssessment = decideProposalTransition(
      assessmentRes.data,
      'imp-nonexistent',
      'prop-real',
      'approved',
      'Note',
    );
    expect(missingAssessment.ok).toBe(false);

    const missingProposal = decideProposalTransition(
      assessmentRes.data,
      'imp-real',
      'prop-nonexistent',
      'approved',
      'Note',
    );
    expect(missingProposal.ok).toBe(false);

    const validDecision = decideProposalTransition(
      assessmentRes.data,
      'imp-real',
      'prop-real',
      'approved',
      'Approved note',
    );
    expect(validDecision.ok).toBe(true);
    if (!validDecision.ok) return;
    const decided = validDecision.data.tasks[0].impactAssessments
      .find((a) => a.id === 'imp-real')
      ?.proposals.find((p) => p.id === 'prop-real');
    expect(decided?.status).toBe('approved');
    expect(
      validDecision.data.tasks[0].auditLog.some(
        (e) => e.kind === 'decision' && e.relatedId === 'prop-real' && e.decisionOutcome === 'approved',
      ),
    ).toBe(true);
  });

  it('blocks stage write permission without backing verified git lock and blocks dot-segment path bypass on JSON import', () => {
    const seed = createSeedState();
    const verifiedMeta = updateTaskMetaTransition(seed, {
      repoOrScope: 'C:\\Repo',
      repoStatus: 'verified',
    });
    expect(verifiedMeta.ok).toBe(true);
    if (!verifiedMeta.ok) return;

    // Seed has lock-git as missing/unknown holder: both single-writer-git and sandbox-write must be blocked
    expect(
      updateStageTransition(
        verifiedMeta.data,
        'execution',
        { permission: 'single-writer-git' },
        'Try single-writer without verified git lock',
      ).ok,
    ).toBe(false);
    expect(
      updateStageTransition(
        verifiedMeta.data,
        'execution',
        { permission: 'sandbox-write' },
        'Try sandbox-write without verified git lock',
      ).ok,
    ).toBe(false);

    // JSON snapshot with stage write permission but unverified git lock must also be rejected
    const snapshotNoGitLock = {
      ...verifiedMeta.data,
      tasks: [
        {
          ...verifiedMeta.data.tasks[0],
          stages: verifiedMeta.data.tasks[0].stages.map((s) =>
            s.id === 'execution' ? { ...s, permission: 'sandbox-write' as const } : s,
          ),
        },
      ],
    };
    expect(applyJsonSnapshotTransition(seed, snapshotNoGitLock, 'Bypass via JSON').ok).toBe(false);

    // JSON snapshot with two writers on C:/Repo and C:/Repo/../Repo must be rejected
    const snapshotDotBypass = {
      ...verifiedMeta.data,
      tasks: [
        {
          ...verifiedMeta.data.tasks[0],
          id: 't1',
          code: 'T-1',
          repoOrScope: 'C:/Repo',
          locks: verifiedMeta.data.tasks[0].locks.map((l) =>
            l.id === 'lock-git'
              ? {
                  ...l,
                  targetPathOrProfile: 'C:/Repo',
                  holderTool: 'antigravity' as const,
                  writeMode: 'single-writer-git' as const,
                  verificationStatus: 'verified' as const,
                  evidenceRef: 'git status clean',
                }
              : l,
          ),
        },
        {
          ...verifiedMeta.data.tasks[0],
          id: 't2',
          code: 'T-2',
          repoOrScope: 'C:/Repo/../Repo',
          locks: verifiedMeta.data.tasks[0].locks.map((l) =>
            l.id === 'lock-git'
              ? {
                  ...l,
                  targetPathOrProfile: 'C:/Repo/../Repo',
                  holderTool: 'codex' as const,
                  writeMode: 'single-writer-git' as const,
                  verificationStatus: 'verified' as const,
                  evidenceRef: 'git status clean',
                }
              : l,
          ),
        },
      ],
    };
    expect(applyJsonSnapshotTransition(seed, snapshotDotBypass, 'Dot bypass').ok).toBe(false);

    // Grant lock-git first, then stage write succeeds; downgrading lock-git while stage holds write fails until stage returns to read-only
    const lockRes = updateLockTransition(
      verifiedMeta.data,
      'lock-git',
      {
        targetPathOrProfile: 'C:/Repo',
        holderTool: 'antigravity',
        writeMode: 'single-writer-git',
        verificationStatus: 'verified',
        evidenceRef: 'git status clean',
      },
      'Verify git lock',
    );
    expect(lockRes.ok).toBe(true);
    if (!lockRes.ok) return;

    const stageRes = updateStageTransition(
      lockRes.data,
      'execution',
      { permission: 'single-writer-git' },
      'Grant execution write',
    );
    expect(stageRes.ok).toBe(true);
    if (!stageRes.ok) return;

    const downgradeLockWhileActive = updateLockTransition(
      stageRes.data,
      'lock-git',
      { writeMode: 'read-only', holderTool: 'none' },
      'Release lock early',
    );
    expect(downgradeLockWhileActive.ok).toBe(false);

    const releaseStage = updateStageTransition(
      stageRes.data,
      'execution',
      { permission: 'read-only' },
      'Release stage write',
    );
    expect(releaseStage.ok).toBe(true);
    if (!releaseStage.ok) return;

    const releaseLock = updateLockTransition(
      releaseStage.data,
      'lock-git',
      { writeMode: 'read-only', holderTool: 'none' },
      'Release lock after stage',
    );
    expect(releaseLock.ok).toBe(true);
  });

  it('rejects re-deciding a proposal that is already approved or rejected without appending auditLog', () => {
    const base = createSeedState();
    const created = createAssessmentTransition(base, {
      id: 'imp-1',
      createdAt: '2026-12-06T00:00:00.000Z',
      category: 'official_cli',
      title: 'Test CLI update',
      summary: 'Sandbox flag changed',
      affectedTools: ['codex'],
      sourceStatus: 'unverified',
      sourceRef: '',
      windowsImpact: 'Check flags',
      proposals: [
        {
          id: 'prop-approve',
          title: 'Proposal A',
          rationale: 'Reason A',
          targetArea: 'workflow',
          status: 'pending',
        },
        {
          id: 'prop-reject',
          title: 'Proposal B',
          rationale: 'Reason B',
          targetArea: 'lock',
          status: 'pending',
        },
      ],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const approved = decideProposalTransition(created.data, 'imp-1', 'prop-approve', 'approved', 'OK');
    expect(approved.ok).toBe(true);
    if (!approved.ok) return;

    const reDecideApproved = decideProposalTransition(
      approved.data,
      'imp-1',
      'prop-approve',
      'rejected',
      'Change mind',
    );
    expect(reDecideApproved.ok).toBe(false);
    expect(approved.data.tasks[0].impactAssessments[0].proposals[0].status).toBe('approved');

    const rejected = decideProposalTransition(approved.data, 'imp-1', 'prop-reject', 'rejected', 'No');
    expect(rejected.ok).toBe(true);
    if (!rejected.ok) return;

    const auditLenBefore = rejected.data.tasks[0].auditLog.length;
    const reDecideRejected = decideProposalTransition(
      rejected.data,
      'imp-1',
      'prop-reject',
      'approved',
      'Retry',
    );
    expect(reDecideRejected.ok).toBe(false);
    expect(rejected.data.tasks[0].auditLog.length).toBe(auditLenBefore);

    const emptyNote = decideProposalTransition(created.data, 'imp-1', 'prop-approve', 'approved', '   ');
    expect(emptyNote.ok).toBe(false);

    const duplicateAssessment = createAssessmentTransition(created.data, {
      ...created.data.tasks[0].impactAssessments[0],
    });
    expect(duplicateAssessment.ok).toBe(false);
  });

  it('blocks ImpactAssessment with verified sourceStatus and empty sourceRef (H04)', () => {
    const seed = createSeedState();
    const emptyRefRes = createAssessmentTransition(seed, {
      id: 'imp-h04-empty',
      createdAt: '2026-12-06T00:00:00.000Z',
      category: 'official_cli',
      title: 'Missing ref',
      summary: 'Verified without ref',
      affectedTools: ['codex'],
      sourceStatus: 'verified',
      sourceRef: '   ',
      windowsImpact: 'None',
      proposals: [],
    });
    expect(emptyRefRes.ok).toBe(false);

    const snapshotBad = {
      ...seed,
      tasks: [
        {
          ...seed.tasks[0],
          impactAssessments: [
            {
              id: 'imp-h04-snap',
              createdAt: '2026-12-06T00:00:00.000Z',
              category: 'quota_limit' as const,
              title: 'Snapshot verified without ref',
              summary: 'Summary',
              affectedTools: ['codex' as const],
              sourceStatus: 'verified' as const,
              sourceRef: '',
              windowsImpact: 'None',
              proposals: [],
            },
          ],
        },
      ],
    };
    expect(applyJsonSnapshotTransition(seed, snapshotBad, 'Import invalid assessment').ok).toBe(false);

    const validRefRes = createAssessmentTransition(seed, {
      id: 'imp-h04-valid',
      createdAt: '2026-12-06T00:00:00.000Z',
      category: 'official_cli',
      title: 'Valid ref',
      summary: 'Verified with ref',
      affectedTools: ['codex'],
      sourceStatus: 'verified',
      sourceRef: 'codex --version',
      windowsImpact: 'None',
      proposals: [],
    });
    expect(validRefRes.ok).toBe(true);
  });

  it('rejects JSON snapshot that reverts or flips already-decided proposals (H03)', () => {
    const seed = createSeedState();
    const created = createAssessmentTransition(seed, {
      id: 'imp-h03',
      createdAt: '2026-12-06T00:00:00.000Z',
      category: 'official_cli',
      title: 'CLI policy',
      summary: 'Summary',
      affectedTools: ['codex'],
      sourceStatus: 'verified',
      sourceRef: 'codex --version',
      windowsImpact: 'None',
      proposals: [
        {
          id: 'prop-h03',
          title: 'Keep read-only',
          rationale: 'Safety first',
          targetArea: 'permission',
          status: 'pending',
        },
      ],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const approved = decideProposalTransition(
      created.data,
      'imp-h03',
      'prop-h03',
      'approved',
      'Confirmed by owner',
    );
    expect(approved.ok).toBe(true);
    if (!approved.ok) return;

    const revertedTask = {
      ...approved.data.tasks[0],
      impactAssessments: approved.data.tasks[0].impactAssessments.map((a) =>
        a.id === 'imp-h03'
          ? {
              ...a,
              proposals: a.proposals.map((p) =>
                p.id === 'prop-h03' ? { ...p, status: 'pending' as const } : p,
              ),
            }
          : a,
      ),
    };
    const flippedTask = {
      ...approved.data.tasks[0],
      impactAssessments: approved.data.tasks[0].impactAssessments.map((a) =>
        a.id === 'imp-h03'
          ? {
              ...a,
              proposals: a.proposals.map((p) =>
                p.id === 'prop-h03' ? { ...p, status: 'rejected' as const } : p,
              ),
            }
          : a,
      ),
    };

    expect(
      applyJsonSnapshotTransition(approved.data, { ...approved.data, tasks: [revertedTask] }, 'Revert full')
        .ok,
    ).toBe(false);
    expect(
      applyJsonSnapshotTransition(approved.data, { ...approved.data, tasks: [flippedTask] }, 'Flip full')
        .ok,
    ).toBe(false);
    expect(
      applyJsonSnapshotTransition(approved.data, revertedTask, 'Revert single').ok,
    ).toBe(false);
    expect(
      applyJsonSnapshotTransition(approved.data, flippedTask, 'Flip single').ok,
    ).toBe(false);
  });

  it('rejects duplicate proposal IDs inside createAssessmentTransition (M06)', () => {
    const seed = createSeedState();
    const res = createAssessmentTransition(seed, {
      id: 'imp-dup-prop',
      createdAt: '2026-12-06T00:00:00.000Z',
      category: 'quota_limit',
      title: 'Duplicate proposal IDs',
      summary: 'Summary',
      affectedTools: ['codex'],
      sourceStatus: 'unverified',
      sourceRef: '',
      windowsImpact: 'None',
      proposals: [
        {
          id: 'prop-same',
          title: 'First',
          rationale: 'R1',
          targetArea: 'quota',
          status: 'pending',
        },
        {
          id: 'prop-same',
          title: 'Second',
          rationale: 'R2',
          targetArea: 'workflow',
          status: 'pending',
        },
      ],
    });
    expect(res.ok).toBe(false);
  });

  it('downgrades verified repoStatus to unverified when repoOrScope path changes (R03)', () => {
    const seed = createSeedState();
    const verified = updateTaskMetaTransition(seed, {
      repoOrScope: 'C:\\RepoA',
      repoStatus: 'verified',
    });
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    expect(verified.data.tasks[0].repoStatus).toBe('verified');

    const sameNormalized = updateTaskMetaTransition(verified.data, {
      repoOrScope: 'C:/RepoA/',
      repoStatus: 'verified',
    });
    expect(sameNormalized.ok).toBe(true);
    if (!sameNormalized.ok) return;
    expect(sameNormalized.data.tasks[0].repoStatus).toBe('verified');

    const changedRepo = updateTaskMetaTransition(sameNormalized.data, {
      repoOrScope: 'C:\\RepoB',
      repoStatus: 'verified',
    });
    expect(changedRepo.ok).toBe(true);
    if (!changedRepo.ok) return;
    expect(changedRepo.data.tasks[0].repoOrScope).toBe('C:\\RepoB');
    expect(changedRepo.data.tasks[0].repoStatus).toBe('unverified');
  });

  it('rejects duplicate affectedTools in createAssessmentTransition (R07)', () => {
    const seed = createSeedState();
    const res = createAssessmentTransition(seed, {
      id: 'imp-dup-tools-transition',
      createdAt: '2026-12-06T00:00:00.000Z',
      category: 'official_cli',
      title: 'Dup tools',
      summary: 'Summary',
      affectedTools: ['codex', 'codex'],
      sourceStatus: 'unverified',
      sourceRef: '',
      windowsImpact: 'None',
      proposals: [],
    });
    expect(res.ok).toBe(false);
  });
});
