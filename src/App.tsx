import { useEffect, useRef, useState } from 'react';
import { GapSummaryBanner } from './components/common/GapSummaryBanner';
import { AppShell, type ViewId } from './components/layout/AppShell';
import { AuditAndHandoverView } from './components/views/AuditAndHandoverView';
import { ImpactAndApprovalsView } from './components/views/ImpactAndApprovalsView';
import { LocksAndRiskView } from './components/views/LocksAndRiskView';
import { SourcesAndImportView } from './components/views/SourcesAndImportView';
import { TaskLifecycleView } from './components/views/TaskLifecycleView';
import { exportStateJson } from './domain/exporters';
import { evaluateLockSafety, evaluateTaskReadiness } from './domain/safety';
import { createSeedState } from './domain/seed';
import {
  STORAGE_KEY,
  forceOverwriteStorage,
  loadAppState,
  readRawStorage,
  saveAppState,
} from './domain/storage';
import {
  addDependencyTransition,
  addEvidenceTransition,
  applyJsonSnapshotTransition,
  applyMarkdownImportTransition,
  createAssessmentTransition,
  createBlankTaskTransition,
  createHandoverTransition,
  decideProposalTransition,
  promoteEvidenceTransition,
  resetToSeedPreservingHistory,
  selectTaskTransition,
  toggleDependencyTransition,
  toggleThemeTransition,
  updateLockTransition,
  updateQuotaTransition,
  updateStageTransition,
  updateTaskMetaTransition,
  updateTruthSourceTransition,
} from './domain/transitions';
import type { AppState, Result } from './domain/types';

function initState(): { state: AppState; corruptError: string; syncedRaw: string | null } {
  const raw = readRawStorage();
  const loaded = loadAppState();
  if (!loaded.ok) {
    return { state: createSeedState(), corruptError: loaded.error, syncedRaw: raw };
  }
  return { state: loaded.data ?? createSeedState(), corruptError: '', syncedRaw: raw };
}

export function App() {
  const [bundle, setAppBundle] = useState(initState);
  const { state, corruptError } = bundle;
  const bundleRef = useRef(bundle);
  const transitionQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const [storageError, setStorageError] = useState('');
  const [actionError, setActionError] = useState('');
  const [activeView, setActiveView] = useState<ViewId>('lifecycle');
  const [viewEpoch, setViewEpoch] = useState(0);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetReason, setResetReason] = useState('');

  function commitBundle(next: {
    state: AppState;
    corruptError: string;
    syncedRaw: string | null;
  }) {
    bundleRef.current = next;
    setAppBundle(next);
  }

  function enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = transitionQueueRef.current.then(fn, fn);
    transitionQueueRef.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  useEffect(() => {
    document.documentElement.dataset.theme = state.theme;
  }, [state.theme]);

  useEffect(() => {
    function handleStorageEvent(e: StorageEvent) {
      const { state: currentState, syncedRaw: currentRaw } = bundleRef.current;
      if (e.key === null) {
        if (currentRaw !== null) {
          setStorageError(
            'Dữ liệu localStorage đã bị xóa từ tab khác. Nhấn "Tải lại từ tab mới nhất" hoặc lưu lại cẩn thận.',
          );
        }
        return;
      }
      if (e.key !== STORAGE_KEY) return;
      if (e.newValue === null && currentRaw !== null) {
        setStorageError(
          'Dữ liệu trạng thái đã bị xóa từ tab khác. Nhấn "Tải lại từ tab mới nhất" để đồng bộ.',
        );
        return;
      }
      const reloaded = loadAppState();
      if (!reloaded.ok) {
        setStorageError(reloaded.error);
        return;
      }
      if (
        reloaded.data &&
        (reloaded.data.revision > currentState.revision || e.newValue !== currentRaw)
      ) {
        setStorageError(
          `Tab khác vừa cập nhật trạng thái lên revision ${reloaded.data.revision} (tab này đang ở ${currentState.revision}). Nhấn "Tải lại từ tab mới nhất" để đồng bộ.`,
        );
      }
    }
    window.addEventListener('storage', handleStorageEvent);
    return () => window.removeEventListener('storage', handleStorageEvent);
  }, []);

  function applyTransition(
    runTransition: (currentState: AppState) => Result<AppState>,
    options?: { remountViews?: boolean; expectedTaskId?: string },
  ): Promise<boolean> {
    return enqueue(async () => {
      const {
        state: currentState,
        corruptError: currentCorrupt,
        syncedRaw: currentRaw,
      } = bundleRef.current;
      if (options?.expectedTaskId && currentState.activeTaskId !== options.expectedTaskId) {
        setActionError(
          'Nhiệm vụ đang chọn đã thay đổi; thao tác cũ đã bị hủy để tránh ghi nhầm nhiệm vụ.',
        );
        return false;
      }
      const res = runTransition(currentState);
      if (!res.ok) {
        setActionError(res.error);
        return false;
      }
      setActionError('');
      if (currentCorrupt) {
        setStorageError(
          'Đang có dữ liệu hỏng trong localStorage; thay đổi tạm thời chỉ giữ trên RAM cho tới khi bạn xử lý khôi phục.',
        );
        commitBundle({
          state: res.data,
          corruptError: currentCorrupt,
          syncedRaw: currentRaw,
        });
        if (options?.remountViews) setViewEpoch((n) => n + 1);
        return true;
      }

      const saved = await saveAppState(res.data, currentState.revision, currentRaw);
      if (!saved.ok) {
        setStorageError(saved.error);
        return false;
      }
      setStorageError('');
      commitBundle({ state: res.data, corruptError: '', syncedRaw: saved.data });
      if (options?.remountViews) setViewEpoch((n) => n + 1);
      return true;
    });
  }

  function applyDirectTransition(
    runTransition: (currentState: AppState) => AppState,
    options?: { remountViews?: boolean; expectedTaskId?: string },
  ): Promise<boolean> {
    return applyTransition(
      (currentState) => ({ ok: true, data: runTransition(currentState) }),
      options,
    );
  }

  function handleReloadFromStorage() {
    void enqueue(async () => {
      const raw = readRawStorage();
      const loaded = loadAppState();
      if (!loaded.ok) {
        const prev = bundleRef.current;
        commitBundle({
          ...prev,
          corruptError: loaded.error,
          syncedRaw: raw,
        });
        setStorageError(loaded.error);
        return;
      }
      commitBundle({
        state: loaded.data ?? createSeedState(),
        corruptError: '',
        syncedRaw: loaded.data ? raw : null,
      });
      setViewEpoch((n) => n + 1);
      setStorageError('');
      setActionError('');
    });
  }

  function handleDownloadCorruptBackup() {
    const raw = readRawStorage() ?? '';
    const blob = new Blob([raw], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ai-coord-hub-corrupt-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleConfirmOverwriteCorrupt() {
    return enqueue(async () => {
      const fresh = createSeedState();
      const res = await forceOverwriteStorage(fresh, bundleRef.current.syncedRaw);
      if (!res.ok) {
        setStorageError(res.error);
        return;
      }
      commitBundle({ state: fresh, corruptError: '', syncedRaw: res.data });
      setViewEpoch((n) => n + 1);
      setStorageError('');
      setActionError('');
    });
  }

  const activeTask =
    state.tasks.find((t) => t.id === state.activeTaskId) ?? state.tasks[0];

  const lockSafety = evaluateLockSafety(activeTask.locks, state.tasks);
  const readiness = evaluateTaskReadiness(activeTask, state.tasks);

  function handleExportJson() {
    const content = exportStateJson(state);
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ai-coord-hub-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleConfirmReset() {
    const ok = await applyTransition((s) => resetToSeedPreservingHistory(s, resetReason), {
      remountViews: true,
    });
    if (!ok) return;
    setShowResetConfirm(false);
    setResetReason('');
    setActiveView('lifecycle');
  }

  return (
    <AppShell
      theme={state.theme}
      activeView={activeView}
      onSelectView={setActiveView}
      tasks={state.tasks}
      activeTaskId={activeTask.id}
      onSelectTask={(taskId) => applyTransition((s) => selectTaskTransition(s, taskId))}
      lockSafety={lockSafety}
      missingCount={readiness.missingItems.length}
      pendingApprovalsCount={readiness.pendingApprovalsCount}
      onToggleTheme={() => applyDirectTransition((s) => toggleThemeTransition(s))}
      onCreateBlankTask={() => {
        void applyDirectTransition((s) => createBlankTaskTransition(s)).then((ok) => {
          if (ok) setActiveView('lifecycle');
        });
      }}
      onResetSeed={() => setShowResetConfirm((v) => !v)}
      onExportJson={handleExportJson}
    >
      {corruptError && (
        <div className="banner banner-missing">
          <strong>Cảnh báo dữ liệu localStorage bị hỏng (đã chặn ghi đè tự động):</strong>{' '}
          {corruptError}
          <div className="row-actions">
            <button type="button" className="btn" onClick={handleDownloadCorruptBackup}>
              Tải bản sao dữ liệu hỏng
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={handleConfirmOverwriteCorrupt}
            >
              Xác nhận xóa dữ liệu hỏng & ghi lại khung mẫu
            </button>
          </div>
        </div>
      )}

      {storageError && (
        <div className="banner banner-missing">
          <strong>Lỗi đồng bộ / lưu trữ:</strong> {storageError}
          <div className="row-actions">
            <button type="button" className="btn btn-primary" onClick={handleReloadFromStorage}>
              Tải lại từ tab mới nhất
            </button>
          </div>
        </div>
      )}

      {actionError && (
        <div className="banner banner-missing">
          <strong>Cổng kiểm tra từ chối thao tác:</strong> {actionError}
        </div>
      )}

      {showResetConfirm && (
        <div className="panel">
          <div className="panel-header mb-0">
            <strong>
              Xác nhận khôi phục khung mẫu (Lịch sử quyết định & handover cũ vẫn được bảo toàn)
            </strong>
          </div>
          <div className="field mt-sm">
            <label htmlFor="reset-reason-input">Lý do khôi phục khung mẫu (bắt buộc)</label>
            <input
              id="reset-reason-input"
              className="input"
              placeholder="Ví dụ: Bắt đầu chu kỳ thử nghiệm mới"
              value={resetReason}
              onChange={(e) => setResetReason(e.target.value)}
            />
          </div>
          <div className="row-actions mt-sm">
            <button
              type="button"
              className="btn btn-primary"
              disabled={!resetReason.trim()}
              onClick={handleConfirmReset}
            >
              Xác nhận khôi phục
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setShowResetConfirm(false);
                setResetReason('');
              }}
            >
              Hủy
            </button>
          </div>
        </div>
      )}

      <GapSummaryBanner
        readiness={readiness}
        lockSafety={lockSafety}
        onJumpToApprovals={() => setActiveView('impact')}
      />

      {activeView === 'lifecycle' && (
        <TaskLifecycleView
          key={`${activeTask.id}-${viewEpoch}`}
          task={activeTask}
          onUpdateTaskMeta={(patch) =>
            applyTransition((s) => updateTaskMetaTransition(s, patch), {
              expectedTaskId: activeTask.id,
            })
          }
          onUpdateStage={(stageId, patch, reason) =>
            applyTransition((s) => updateStageTransition(s, stageId, patch, reason), {
              expectedTaskId: activeTask.id,
            })
          }
          onAddEvidence={(item) =>
            applyTransition((s) => addEvidenceTransition(s, item), {
              expectedTaskId: activeTask.id,
            })
          }
          onPromoteEvidence={(id, nextStatus, sourceRef) =>
            applyTransition((s) => promoteEvidenceTransition(s, id, nextStatus, sourceRef), {
              expectedTaskId: activeTask.id,
            })
          }
          onAddDependency={(label, waitingOn) =>
            applyTransition((s) => addDependencyTransition(s, label, waitingOn), {
              expectedTaskId: activeTask.id,
            })
          }
          onToggleDependency={(id) =>
            applyTransition((s) => toggleDependencyTransition(s, id), {
              expectedTaskId: activeTask.id,
            })
          }
        />
      )}

      {activeView === 'locks' && (
        <LocksAndRiskView
          key={`${activeTask.id}-${viewEpoch}`}
          task={activeTask}
          lockSafety={lockSafety}
          onUpdateLock={(lockId, patch, reason) =>
            applyTransition((s) => updateLockTransition(s, lockId, patch, reason), {
              expectedTaskId: activeTask.id,
            })
          }
          onUpdateQuota={(tool, patch, reason) =>
            applyTransition((s) => updateQuotaTransition(s, tool, patch, reason), {
              expectedTaskId: activeTask.id,
            })
          }
        />
      )}

      {activeView === 'sources' && (
        <SourcesAndImportView
          key={`${activeTask.id}-${viewEpoch}`}
          task={activeTask}
          onUpdateTruthSource={(id, patch, reason) =>
            applyTransition((s) => updateTruthSourceTransition(s, id, patch, reason), {
              expectedTaskId: activeTask.id,
            })
          }
          onApplyMarkdownImport={(preview, approvalNote) =>
            applyTransition((s) => applyMarkdownImportTransition(s, preview, approvalNote), {
              remountViews: true,
              expectedTaskId: activeTask.id,
            })
          }
          onApplyJsonSnapshot={(rawSnapshot, note) =>
            applyTransition((s) => applyJsonSnapshotTransition(s, rawSnapshot, note), {
              remountViews: true,
              expectedTaskId: activeTask.id,
            })
          }
        />
      )}

      {activeView === 'impact' && (
        <ImpactAndApprovalsView
          key={`${activeTask.id}-${viewEpoch}`}
          task={activeTask}
          onCreateAssessment={(assessment) =>
            applyTransition((s) => createAssessmentTransition(s, assessment), {
              expectedTaskId: activeTask.id,
            })
          }
          onDecideProposal={(assessmentId, proposalId, decision, note) =>
            applyTransition(
              (s) => decideProposalTransition(s, assessmentId, proposalId, decision, note),
              { expectedTaskId: activeTask.id },
            )
          }
        />
      )}

      {activeView === 'audit' && (
        <AuditAndHandoverView
          key={`${activeTask.id}-${viewEpoch}`}
          task={activeTask}
          allTasks={state.tasks}
          preservedAuditLog={state.preservedAuditLog}
          preservedHandovers={state.preservedHandovers}
          onCreateHandover={(input) =>
            applyDirectTransition((s) => createHandoverTransition(s, input), {
              expectedTaskId: activeTask.id,
            })
          }
        />
      )}
    </AppShell>
  );
}
export default App;
