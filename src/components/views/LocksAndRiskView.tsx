import { useState } from 'react';
import {
  EPISTEMIC_LABELS,
  EPISTEMIC_STATUS_ORDER,
  PERMISSION_LABELS,
  TOOL_LABELS,
} from '../../domain/seed';
import type {
  CoordinationTask,
  EpistemicStatus,
  LockSafetyReport,
  QuotaEntry,
  ResourceLock,
  ToolId,
  WritePermission,
} from '../../domain/types';
import { EpistemicBadge } from '../common/EpistemicBadge';

interface LocksAndRiskViewProps {
  task: CoordinationTask;
  lockSafety: LockSafetyReport;
  onUpdateLock: (lockId: string, patch: Partial<ResourceLock>, reason: string) => Promise<boolean>;
  onUpdateQuota: (tool: QuotaEntry['tool'], patch: Partial<QuotaEntry>, reason: string) => Promise<boolean>;
}

interface LockDraft {
  holderTool: ResourceLock['holderTool'];
  writeMode: WritePermission;
  targetPathOrProfile: string;
  evidenceRef: string;
  verificationStatus: EpistemicStatus;
  reason: string;
}

export function LocksAndRiskView({
  task,
  lockSafety,
  onUpdateLock,
  onUpdateQuota,
}: LocksAndRiskViewProps) {
  const [lockDrafts, setLockDrafts] = useState<Record<string, LockDraft>>({});

  const [quotaNoteDraft, setQuotaNoteDraft] = useState<Record<string, string>>({});
  const [quotaLevelDraft, setQuotaLevelDraft] = useState<
    Record<string, QuotaEntry['usageLevel']>
  >({});

  function updateDraft(lockId: string, patch: Partial<LockDraft>) {
    const baseLock = task.locks.find((l) => l.id === lockId);
    setLockDrafts((prev) => {
      const current: LockDraft = prev[lockId] ?? {
        holderTool: baseLock?.holderTool ?? 'unknown',
        writeMode: baseLock?.writeMode ?? 'read-only',
        targetPathOrProfile: baseLock?.targetPathOrProfile ?? '',
        evidenceRef: baseLock?.evidenceRef ?? '',
        verificationStatus: baseLock?.verificationStatus ?? 'missing',
        reason: '',
      };
      const next = { ...current, ...patch };
      const identityChanged =
        (patch.holderTool !== undefined && patch.holderTool !== current.holderTool) ||
        (patch.writeMode !== undefined && patch.writeMode !== current.writeMode) ||
        (patch.targetPathOrProfile !== undefined &&
          patch.targetPathOrProfile.trim() !== current.targetPathOrProfile.trim());
      if (
        identityChanged &&
        current.verificationStatus === 'verified' &&
        patch.verificationStatus === undefined
      ) {
        next.verificationStatus = 'unverified';
      }
      return { ...prev, [lockId]: next };
    });
  }

  async function handleSaveLock(lockId: string, draft: LockDraft) {
    const ok = await onUpdateLock(
      lockId,
      {
        holderTool: draft.holderTool,
        writeMode: draft.writeMode,
        targetPathOrProfile: draft.targetPathOrProfile.trim(),
        evidenceRef: draft.evidenceRef.trim(),
        verificationStatus: draft.verificationStatus,
      },
      draft.reason.trim(),
    );
    if (!ok) return;
    setLockDrafts((prev) => {
      const next = { ...prev };
      delete next[lockId];
      return next;
    });
  }

  async function handleConfirmQuota(
    tool: QuotaEntry['tool'],
    level: QuotaEntry['usageLevel'],
    note: string,
  ) {
    const ok = await onUpdateQuota(
      tool,
      {
        usageLevel: level,
        verificationStatus: 'verified',
        policyNote: note,
        lastCheckedAt: new Date().toISOString(),
      },
      `Xác nhận kiểm tra quota ${tool} (${level})`,
    );
    if (!ok) return;
    setQuotaLevelDraft((prev) => {
      const next = { ...prev };
      delete next[tool];
      return next;
    });
    setQuotaNoteDraft((prev) => {
      const next = { ...prev };
      delete next[tool];
      return next;
    });
  }

  return (
    <>
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Khóa tài nguyên & Rủi ro dùng chung trên Windows</h2>
            <div className="muted">
              Kiểm tra trên toàn bộ nhiệm vụ: Single-writer Git theo từng đường dẫn · Độc quyền Chrome Default & Tinkercad · Đổi holder tự hạ về Chưa kiểm chứng
            </div>
          </div>
          <span
            className={`badge ${
              lockSafety.overall === 'verified_safe'
                ? 'badge-verified'
                : lockSafety.overall === 'conflict_risk'
                  ? 'badge-danger'
                  : 'badge-unverified'
            }`}
          >
            {lockSafety.overall === 'verified_safe'
              ? 'Đã xác minh an toàn'
              : lockSafety.overall === 'conflict_risk'
                ? 'Nguy cơ xung đột'
                : 'Chưa kiểm chứng — Không tự suy đoán an toàn'}
          </span>
        </div>

        {lockSafety.reasons.length > 0 && (
          <ul className="list-compact mt-sm">
            {lockSafety.reasons.map((reason, idx) => (
              <li key={idx}>{reason}</li>
            ))}
          </ul>
        )}

        <div className="card-grid mt-md">
          {task.locks.map((lock) => {
            const draft = lockDrafts[lock.id] ?? {
              holderTool: lock.holderTool,
              writeMode: lock.writeMode,
              targetPathOrProfile: lock.targetPathOrProfile,
              evidenceRef: lock.evidenceRef,
              verificationStatus: lock.verificationStatus,
              reason: '',
            };
            return (
              <div key={lock.id} className="sub-card">
                <div className="panel-header mb-0">
                  <strong>{lock.label}</strong>
                  <EpistemicBadge status={lock.verificationStatus} />
                </div>

                <div className="muted">{lock.conflictNote}</div>

                <div className="field">
                  <label>Đường dẫn / Profile mục tiêu</label>
                  <input
                    className="input mono"
                    value={draft.targetPathOrProfile}
                    onChange={(e) =>
                      updateDraft(lock.id, { targetPathOrProfile: e.target.value })
                    }
                  />
                </div>

                <div className="form-grid">
                  <div className="field">
                    <label>Công cụ đang giữ</label>
                    <select
                      className="select"
                      value={draft.holderTool}
                      onChange={(e) =>
                        updateDraft(lock.id, {
                          holderTool: e.target.value as ResourceLock['holderTool'],
                        })
                      }
                    >
                      <option value="unknown">{TOOL_LABELS.unknown}</option>
                      <option value="none">{TOOL_LABELS.none}</option>
                      <option value="chatgpt">{TOOL_LABELS.chatgpt}</option>
                      <option value="antigravity">{TOOL_LABELS.antigravity}</option>
                      <option value="codex">{TOOL_LABELS.codex}</option>
                      <option value="human">{TOOL_LABELS.human}</option>
                    </select>
                  </div>

                  <div className="field">
                    <label>Chế độ quyền ghi</label>
                    <select
                      className="select"
                      value={draft.writeMode}
                      onChange={(e) =>
                        updateDraft(lock.id, {
                          writeMode: e.target.value as WritePermission,
                        })
                      }
                    >
                      <option value="read-only">{PERMISSION_LABELS['read-only']}</option>
                      <option value="single-writer-git">
                        {PERMISSION_LABELS['single-writer-git']}
                      </option>
                      <option value="sandbox-write">{PERMISSION_LABELS['sandbox-write']}</option>
                      <option value="blocked">{PERMISSION_LABELS.blocked}</option>
                    </select>
                  </div>
                </div>

                <div className="field">
                  <label>Trạng thái xác minh</label>
                  <select
                    className="select"
                    value={draft.verificationStatus}
                    onChange={(e) =>
                      updateDraft(lock.id, {
                        verificationStatus: e.target.value as EpistemicStatus,
                      })
                    }
                  >
                    {EPISTEMIC_STATUS_ORDER.map((status) => (
                      <option key={status} value={status}>
                        {EPISTEMIC_LABELS[status]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label>Bằng chứng kiểm tra thực tế</label>
                  <input
                    className="input"
                    placeholder="Ví dụ: Đã kiểm tra Get-Process chrome, không chạy song song"
                    value={draft.evidenceRef}
                    onChange={(e) => updateDraft(lock.id, { evidenceRef: e.target.value })}
                  />
                </div>

                <div className="field">
                  <label>Lý do cập nhật (bắt buộc)</label>
                  <input
                    className="input"
                    placeholder="Ghi lý do thay đổi khóa..."
                    value={draft.reason}
                    onChange={(e) => updateDraft(lock.id, { reason: e.target.value })}
                  />
                </div>

                <div className="row-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!draft.reason.trim()}
                    onClick={() => void handleSaveLock(lock.id, draft)}
                  >
                    Lưu thay đổi khóa
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Kiểm soát Hạn mức (Quota) theo công cụ</h2>
          <span className="muted">
            Không chạy thử nghiệm tốn quota/credit khi chưa được người dùng cho phép
          </span>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Công cụ</th>
                <th>Mức sử dụng</th>
                <th>Xác minh</th>
                <th>Ghi chú chính sách & thực tế</th>
                <th>Cập nhật</th>
              </tr>
            </thead>
            <tbody>
              {task.quotas.map((q) => {
                const level = quotaLevelDraft[q.tool] ?? q.usageLevel;
                const note = quotaNoteDraft[q.tool] ?? q.policyNote;
                return (
                  <tr key={q.tool}>
                    <td>
                      <strong>{TOOL_LABELS[q.tool as ToolId]}</strong>
                      <div className="muted">{q.planNote}</div>
                    </td>
                    <td>
                      <select
                        className="select"
                        value={level}
                        onChange={(e) =>
                          setQuotaLevelDraft((prev) => ({
                            ...prev,
                            [q.tool]: e.target.value as QuotaEntry['usageLevel'],
                          }))
                        }
                      >
                        <option value="unknown">Chưa rõ</option>
                        <option value="normal">Bình thường</option>
                        <option value="warning">Cảnh báo sắp chạm ngưỡng</option>
                        <option value="critical">Cạn / Bị giới hạn</option>
                      </select>
                    </td>
                    <td>
                      <EpistemicBadge status={q.verificationStatus} />
                    </td>
                    <td>
                      <input
                        className="input"
                        value={note}
                        onChange={(e) =>
                          setQuotaNoteDraft((prev) => ({ ...prev, [q.tool]: e.target.value }))
                        }
                      />
                    </td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn"
                          disabled={level === 'unknown'}
                          onClick={() => void handleConfirmQuota(q.tool, level, note)}
                        >
                          Xác nhận
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
