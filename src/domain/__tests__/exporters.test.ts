import { describe, expect, it } from 'vitest';
import { exportHandoverMarkdown } from '../exporters';
import { buildHandoverSnapshot } from '../handover';
import { createSeedState } from '../seed';
import { createAssessmentTransition, decideProposalTransition } from '../transitions';

describe('exportHandoverMarkdown & snapshot fidelity (Finding #10)', () => {
  it('exports faithful snapshot independent of later task edits and excludes rejected decisions', () => {
    let state = createSeedState();
    const assessmentRes = createAssessmentTransition(state, {
      id: 'imp-1',
      createdAt: '2026-12-06T00:00:00.000Z',
      category: 'official_cli',
      title: 'Test assessment',
      summary: 'Assessment summary',
      affectedTools: ['codex'],
      sourceStatus: 'verified',
      sourceRef: 'codex --version',
      windowsImpact: 'No conflict',
      proposals: [
        {
          id: 'prop-rej',
          title: 'Đề xuất prop-rej',
          rationale: 'Reject test',
          targetArea: 'permission',
          status: 'pending',
        },
        {
          id: 'prop-ok',
          title: 'Đề xuất prop-ok',
          rationale: 'Approve test',
          targetArea: 'workflow',
          status: 'pending',
        },
      ],
    });
    expect(assessmentRes.ok).toBe(true);
    if (!assessmentRes.ok) return;
    state = assessmentRes.data;

    const rejRes = decideProposalTransition(state, 'imp-1', 'prop-rej', 'rejected', 'Rejected reason');
    expect(rejRes.ok).toBe(true);
    if (!rejRes.ok) return;
    state = rejRes.data;

    const okRes = decideProposalTransition(state, 'imp-1', 'prop-ok', 'approved', 'Approved reason');
    expect(okRes.ok).toBe(true);
    if (!okRes.ok) return;
    state = okRes.data;

    const task = state.tasks[0];
    const snapshot = buildHandoverSnapshot(
      { ...task, repoOrScope: 'C:\\OriginalRepo', currentStage: 'spec' },
      {
        fromTool: 'antigravity',
        toTool: 'chatgpt',
        currentState: 'Snapshot state',
        nextSteps: ['Step 1'],
      },
    );

    const mutatedTask = { ...task, repoOrScope: 'C:\\ChangedLater', currentStage: 'acceptance' as const };
    const md = exportHandoverMarkdown(mutatedTask, snapshot);

    expect(md).toContain('repo_or_scope: C:\\OriginalRepo');
    expect(md).toContain('stage: spec');
    expect(md).toContain('## Việc chưa hoàn thành (Unfinished Items)');
    expect(md).toContain('## Vùng đã kiểm tra (Inspected Areas)');
    expect(md).toContain('prop-ok');
    expect(md).not.toContain('prop-rej');
  });

  it('excludes legacy decision audits missing decisionOutcome from approvedDecisions', () => {
    const state = createSeedState();
    const taskWithLegacyAudit = {
      ...state.tasks[0],
      auditLog: [
        ...state.tasks[0].auditLog,
        {
          id: 'legacy-decision-1',
          timestamp: '2026-12-06T00:00:00.000Z',
          kind: 'decision' as const,
          actor: 'human' as const,
          summary: 'TỪ CHỐI đề xuất write',
          rationale: 'Legacy record without decisionOutcome',
        },
      ],
    };

    const snapshot = buildHandoverSnapshot(taskWithLegacyAudit, {
      fromTool: 'antigravity',
      toTool: 'chatgpt',
      currentState: 'Legacy check',
      nextSteps: ['Continue'],
    });
    expect(snapshot.approvedDecisions.some((d) => d.includes('TỪ CHỐI đề xuất write'))).toBe(false);
  });

  it('includes unverified quotas/sources from readiness in handover unverifiedAreas', () => {
    const base = createSeedState().tasks[0];
    const taskWithOnlyUnverifiedQuota = {
      ...base,
      repoOrScope: 'C:\\Repo',
      repoStatus: 'verified' as const,
      stages: base.stages.map((s) => ({
        ...s,
        status: 'completed' as const,
        verificationStatus: 'verified' as const,
        evidenceRef: 'ok',
      })),
      dependencies: [],
      evidenceItems: [
        {
          id: 'ev-ok',
          title: 'Verified fact',
          detail: 'detail',
          status: 'verified' as const,
          sourceRef: 'src',
          verifiedAt: '2026-12-06T00:00:00.000Z',
          ownerTool: 'human' as const,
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
      truthSources: [
        {
          id: 's-ok',
          name: 'Git',
          kind: 'git' as const,
          location: 'C:\\Repo',
          role: 'repo',
          writeBoundary: 'single-writer',
          syncStatus: 'verified' as const,
          lastVerifiedAt: '2026-12-06T00:00:00.000Z',
        },
      ],
      quotas: [
        {
          tool: 'codex' as const,
          planNote: 'Codex CLI',
          usageLevel: 'unknown' as const,
          verificationStatus: 'unverified' as const,
          lastCheckedAt: '',
          policyNote: 'Chưa kiểm tra quota',
        },
      ],
    };

    const snapshot = buildHandoverSnapshot(taskWithOnlyUnverifiedQuota, {
      fromTool: 'antigravity',
      toTool: 'chatgpt',
      currentState: 'Quota still unverified',
      nextSteps: ['Check quota'],
    });
    expect(snapshot.unverifiedAreas.some((u) => u.includes('Quota codex'))).toBe(true);

    const md = exportHandoverMarkdown(taskWithOnlyUnverifiedQuota, snapshot);
    expect(md).not.toContain('Không có vùng chưa kiểm chứng.');
    expect(md).toContain('Quota codex');
  });

  it('includes cross-task lock conflict in direct exportHandoverMarkdown when allTasks is provided', () => {
    const base = createSeedState().tasks[0];
    const ts = '2026-12-06T00:00:00.000Z';
    const makeReadyTask = (id: string, code: string, chromeHolder: 'antigravity' | 'chatgpt') => ({
      ...base,
      id,
      code,
      repoOrScope: `C:\\Repo-${code}`,
      repoStatus: 'verified' as const,
      stages: base.stages.map((s) => ({
        ...s,
        permission: 'read-only' as const,
        status: 'completed' as const,
        verificationStatus: 'verified' as const,
        evidenceRef: 'ok',
      })),
      dependencies: [],
      evidenceItems: [
        {
          id: `ev-${code}`,
          title: 'Verified fact',
          detail: 'detail',
          status: 'verified' as const,
          sourceRef: 'src',
          verifiedAt: ts,
          ownerTool: 'human' as const,
        },
      ],
      locks: [
        {
          id: `chrome-${code}`,
          key: 'chrome-default' as const,
          label: 'Chrome Default',
          targetPathOrProfile: 'Chrome Default',
          holderTool: chromeHolder,
          writeMode: 'blocked' as const,
          verificationStatus: 'verified' as const,
          evidenceRef: 'checked',
          conflictNote: '',
        },
      ],
      quotas: base.quotas.map((q) => ({
        ...q,
        usageLevel: 'normal' as const,
        verificationStatus: 'verified' as const,
        lastCheckedAt: ts,
      })),
      truthSources: base.truthSources.map((src) => ({
        ...src,
        location: src.location || `C:\\Repo-${code}\\docs\\BRIDGE.md`,
        syncStatus: 'verified' as const,
        lastVerifiedAt: ts,
      })),
    });

    const taskA = makeReadyTask('tA', 'TASK-A', 'antigravity');
    const taskB = makeReadyTask('tB', 'TASK-B', 'chatgpt');

    const md = exportHandoverMarkdown(taskA, undefined, [taskA, taskB]);
    expect(md).not.toContain('Không còn thông tin thiếu.');
    expect(md).toContain('Khóa tài nguyên');
    expect(md).toContain('Chrome Default');
  });
});
