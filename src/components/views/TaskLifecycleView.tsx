import { useState } from 'react';
import { normalizeTarget } from '../../domain/safety';
import {
  EPISTEMIC_LABELS,
  EPISTEMIC_STATUS_ORDER,
  PERMISSION_LABELS,
  STAGE_STATUS_LABELS,
  TOOL_IDS,
  TOOL_LABELS,
  TOOL_ROLES,
} from '../../domain/seed';
import type {
  CoordinationTask,
  EpistemicStatus,
  EvidenceItem,
  LifecycleStage,
  LifecycleStageId,
  StageStatus,
  ToolId,
  WritePermission,
} from '../../domain/types';
import { EpistemicBadge } from '../common/EpistemicBadge';

interface TaskLifecycleViewProps {
  task: CoordinationTask;
  onUpdateTaskMeta: (patch: {
    title?: string;
    goal?: string;
    repoOrScope?: string;
    repoStatus?: EpistemicStatus;
    currentStage?: LifecycleStageId;
  }) => Promise<boolean>;
  onUpdateStage: (
    stageId: LifecycleStageId,
    patch: Partial<LifecycleStage>,
    reason: string,
  ) => Promise<boolean>;
  onAddEvidence: (item: Omit<EvidenceItem, 'id' | 'verifiedAt'>) => Promise<boolean>;
  onPromoteEvidence: (id: string, nextStatus: EpistemicStatus, sourceRef: string) => Promise<boolean>;
  onAddDependency: (label: string, waitingOn: string) => Promise<boolean>;
  onToggleDependency: (id: string) => Promise<boolean>;
}

interface StageDraft {
  ownerTool: ToolId;
  permission: WritePermission;
  status: StageStatus;
  verificationStatus: EpistemicStatus;
  evidenceRef: string;
  reason: string;
}

export function TaskLifecycleView({
  task,
  onUpdateTaskMeta,
  onUpdateStage,
  onAddEvidence,
  onPromoteEvidence,
  onAddDependency,
  onToggleDependency,
}: TaskLifecycleViewProps) {
  const [repoInput, setRepoInput] = useState(task.repoOrScope);
  const [goalInput, setGoalInput] = useState(task.goal);
  const [repoVerifyStatus, setRepoVerifyStatus] = useState<EpistemicStatus>(task.repoStatus);

  const [stageDrafts, setStageDrafts] = useState<Record<string, StageDraft>>({});

  const [evTitle, setEvTitle] = useState('');
  const [evDetail, setEvDetail] = useState('');
  const [evStatus, setEvStatus] = useState<EpistemicStatus>('unverified');
  const [evSource, setEvSource] = useState('');
  const [evOwner, setEvOwner] = useState<ToolId>('antigravity');
  const [evError, setEvError] = useState('');

  const [depLabel, setDepLabel] = useState('');
  const [depWait, setDepWait] = useState('');
  const [promoteDraft, setPromoteDraft] = useState<Record<string, string>>({});

  const groupedEvidence: Record<EpistemicStatus, EvidenceItem[]> = {
    verified: task.evidenceItems.filter((e) => e.status === 'verified'),
    assumption: task.evidenceItems.filter((e) => e.status === 'assumption'),
    missing: task.evidenceItems.filter((e) => e.status === 'missing'),
    unverified: task.evidenceItems.filter((e) => e.status === 'unverified'),
  };

  async function handleSaveMeta() {
    const trimmedRepo = repoInput.trim();
    const trimmedGoal = goalInput.trim();
    const repoChanged = normalizeTarget(trimmedRepo) !== normalizeTarget(task.repoOrScope);
    const nextStatus: EpistemicStatus =
      !trimmedRepo && repoVerifyStatus !== 'verified' ? 'missing' : repoVerifyStatus;
    const ok = await onUpdateTaskMeta({
      repoOrScope: trimmedRepo,
      goal: trimmedGoal,
      repoStatus: nextStatus,
    });
    if (!ok) return;
    setRepoInput(trimmedRepo);
    setGoalInput(trimmedGoal);
    setRepoVerifyStatus(
      !trimmedRepo
        ? 'missing'
        : task.repoStatus === 'verified' && repoChanged
          ? 'unverified'
          : nextStatus,
    );
  }

  function updateStageDraft(stageId: LifecycleStageId, patch: Partial<StageDraft>) {
    const baseStage = task.stages.find((s) => s.id === stageId);
    setStageDrafts((prev) => {
      const current: StageDraft = prev[stageId] ?? {
        ownerTool: baseStage?.ownerTool ?? 'antigravity',
        permission: baseStage?.permission ?? 'read-only',
        status: baseStage?.status ?? 'not_started',
        verificationStatus: baseStage?.verificationStatus ?? 'missing',
        evidenceRef: baseStage?.evidenceRef ?? '',
        reason: '',
      };
      return {
        ...prev,
        [stageId]: { ...current, ...patch },
      };
    });
  }

  async function handleApplyStage(stage: LifecycleStage, draft: StageDraft) {
    const ok = await onUpdateStage(
      stage.id,
      {
        ownerTool: draft.ownerTool,
        permission: draft.permission,
        status: draft.status,
        verificationStatus: draft.verificationStatus,
        evidenceRef: draft.evidenceRef.trim(),
      },
      draft.reason.trim(),
    );
    if (!ok) return;
    setStageDrafts((prev) => {
      const next = { ...prev };
      delete next[stage.id];
      return next;
    });
  }

  async function handleCreateEvidence(e: React.FormEvent) {
    e.preventDefault();
    if (!evTitle.trim()) {
      setEvError('Cần nhập tiêu đề dữ kiện.');
      return;
    }
    if (evStatus === 'verified' && !evSource.trim()) {
      setEvError('Trạng thái "Đã xác minh" bắt buộc phải có nguồn/bằng chứng cụ thể.');
      return;
    }
    setEvError('');
    const ok = await onAddEvidence({
      title: evTitle.trim(),
      detail: evDetail.trim() || 'Chưa bổ sung chi tiết.',
      status: evStatus,
      sourceRef: evSource.trim(),
      ownerTool: evOwner,
    });
    if (!ok) return;
    setEvTitle('');
    setEvDetail('');
    setEvSource('');
  }

  async function handleCreateDependency(e: React.FormEvent) {
    e.preventDefault();
    if (!depLabel.trim()) return;
    const ok = await onAddDependency(depLabel.trim(), depWait.trim() || 'Chưa rõ đối tượng chờ');
    if (!ok) return;
    setDepLabel('');
    setDepWait('');
  }

  return (
    <>
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              {task.code} · {task.title}
            </h2>
            <div className="muted">
              Cập nhật gần nhất: {new Date(task.updatedAt).toLocaleString('vi-VN')}
            </div>
          </div>
          <EpistemicBadge status={task.repoStatus} />
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="repo-scope-input">Đường dẫn repo / phạm vi đích trên Windows</label>
            <input
              id="repo-scope-input"
              className="input mono"
              placeholder="Ví dụ: C:\Users\ADMIN\Projects\MechaPilot"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="repo-status-select">Mức xác minh phạm vi</label>
            <select
              id="repo-status-select"
              className="select"
              value={repoVerifyStatus}
              onChange={(e) => setRepoVerifyStatus(e.target.value as EpistemicStatus)}
            >
              {EPISTEMIC_STATUS_ORDER.map((status) => (
                <option key={status} value={status}>
                  {EPISTEMIC_LABELS[status]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="task-goal-input">Mục tiêu nhiệm vụ</label>
            <input
              id="task-goal-input"
              className="input"
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
            />
          </div>
        </div>
        <div className="row-actions mt-sm">
          <button type="button" className="btn btn-primary" onClick={() => void handleSaveMeta()}>
            Lưu thông tin nhiệm vụ
          </button>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Chuỗi 5 chặng phối hợp (Tiếp nhận → Nghiệm thu)</h2>
          <span className="muted">
            Chỉnh bản nháp rồi bấm Áp dụng kèm lý do; cổng sẽ chặn nếu chưa đủ điều kiện
          </span>
        </div>

        <div className="stepper">
          {task.stages.map((stage) => {
            const isCurrent = task.currentStage === stage.id;
            const draft = stageDrafts[stage.id] ?? {
              ownerTool: stage.ownerTool,
              permission: stage.permission,
              status: stage.status,
              verificationStatus: stage.verificationStatus,
              evidenceRef: stage.evidenceRef,
              reason: '',
            };
            return (
              <div key={stage.id} className={`stage-card ${isCurrent ? 'active' : ''}`}>
                <div className="panel-header mb-0">
                  <strong>{stage.label}</strong>
                  <EpistemicBadge status={stage.verificationStatus} />
                </div>

                <div className="muted">{stage.gateCondition}</div>

                <div className="field">
                  <label>Công cụ phụ trách</label>
                  <select
                    className="select"
                    value={draft.ownerTool}
                    onChange={(e) =>
                      updateStageDraft(stage.id, { ownerTool: e.target.value as ToolId })
                    }
                  >
                    {TOOL_IDS.map((id) => (
                      <option key={id} value={id}>
                        {TOOL_LABELS[id]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label>Quyền ghi</label>
                  <select
                    className="select"
                    value={draft.permission}
                    onChange={(e) =>
                      updateStageDraft(stage.id, {
                        permission: e.target.value as WritePermission,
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

                <div className="field">
                  <label>Trạng thái chặng</label>
                  <select
                    className="select"
                    value={draft.status}
                    onChange={(e) =>
                      updateStageDraft(stage.id, { status: e.target.value as StageStatus })
                    }
                  >
                    <option value="not_started">{STAGE_STATUS_LABELS.not_started}</option>
                    <option value="in_progress">{STAGE_STATUS_LABELS.in_progress}</option>
                    <option value="waiting_approval">{STAGE_STATUS_LABELS.waiting_approval}</option>
                    <option value="blocked">{STAGE_STATUS_LABELS.blocked}</option>
                    <option value="completed">{STAGE_STATUS_LABELS.completed}</option>
                  </select>
                </div>

                <div className="field">
                  <label>Xác minh cổng</label>
                  <select
                    className="select"
                    value={draft.verificationStatus}
                    onChange={(e) =>
                      updateStageDraft(stage.id, {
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
                  <label>Bằng chứng qua cổng</label>
                  <input
                    className="input mono"
                    placeholder="Commit, test log, hoặc file review..."
                    value={draft.evidenceRef}
                    onChange={(e) =>
                      updateStageDraft(stage.id, { evidenceRef: e.target.value })
                    }
                  />
                </div>

                <div className="field">
                  <label>Lý do thay đổi (bắt buộc)</label>
                  <input
                    className="input"
                    placeholder="Ghi lý do áp dụng..."
                    value={draft.reason}
                    onChange={(e) => updateStageDraft(stage.id, { reason: e.target.value })}
                  />
                </div>

                {stage.verificationStatus !== 'verified' && (
                  <div className="error-text">Thiếu: {stage.missingNote}</div>
                )}

                <div className="row-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!draft.reason.trim()}
                    onClick={() => void handleApplyStage(stage, draft)}
                  >
                    Áp dụng thay đổi chặng
                  </button>
                  {!isCurrent && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void onUpdateTaskMeta({ currentStage: stage.id })}
                    >
                      Đặt làm chặng hiện tại
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">
            Phân tách Nhận thức: Dữ kiện · Giả định · Thiếu · Chưa kiểm chứng
          </h2>
        </div>

        <div className="epistemic-columns">
          {(['verified', 'assumption', 'missing', 'unverified'] as EpistemicStatus[]).map(
            (statusKey) => (
              <div key={statusKey} className="sub-card">
                <div className="panel-header mb-0">
                  <EpistemicBadge status={statusKey} />
                  <span className="muted">{groupedEvidence[statusKey].length} mục</span>
                </div>
                {groupedEvidence[statusKey].length === 0 && (
                  <div className="muted">Chưa có mục nào trong nhóm này.</div>
                )}
                {groupedEvidence[statusKey].map((item) => (
                  <div key={item.id} className="evidence-card">
                    <strong>{item.title}</strong>
                    <div className="muted mt-sm">{item.detail}</div>
                    <div className="muted mono mt-sm">
                      Phụ trách: {TOOL_LABELS[item.ownerTool]}
                      {item.sourceRef ? ` · Nguồn: ${item.sourceRef}` : ' · Nguồn: CHƯA CÓ'}
                    </div>
                    {statusKey !== 'verified' && (
                      <div className="row-actions mt-sm">
                        <input
                          className="input mono"
                          placeholder="Nhập nguồn/bằng chứng để xác minh..."
                          value={promoteDraft[item.id] ?? ''}
                          onChange={(e) =>
                            setPromoteDraft((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          className="btn"
                          disabled={!(promoteDraft[item.id] ?? '').trim()}
                          onClick={() => {
                            void onPromoteEvidence(
                              item.id,
                              'verified',
                              promoteDraft[item.id].trim(),
                            ).then((ok) => {
                              if (ok) {
                                setPromoteDraft((prev) => ({ ...prev, [item.id]: '' }));
                              }
                            });
                          }}
                        >
                          Xác minh
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ),
          )}
        </div>

        <form onSubmit={(e) => void handleCreateEvidence(e)} className="mt-md">
          <div className="form-grid">
            <div className="field">
              <label htmlFor="ev-title">Thêm mục dữ kiện / giả định / điểm thiếu</label>
              <input
                id="ev-title"
                className="input"
                placeholder="Ví dụ: Kết quả chạy npx vitest run"
                value={evTitle}
                onChange={(e) => setEvTitle(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ev-status">Phân loại nhận thức</label>
              <select
                id="ev-status"
                className="select"
                value={evStatus}
                onChange={(e) => setEvStatus(e.target.value as EpistemicStatus)}
              >
                <option value="verified">Đã xác minh (cần bằng chứng)</option>
                <option value="assumption">Giả định</option>
                <option value="missing">Thiếu dữ liệu</option>
                <option value="unverified">Chưa kiểm chứng</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="ev-owner">Công cụ liên quan</label>
              <select
                id="ev-owner"
                className="select"
                value={evOwner}
                onChange={(e) => setEvOwner(e.target.value as ToolId)}
              >
                {TOOL_IDS.map((id) => (
                  <option key={id} value={id}>
                    {TOOL_LABELS[id]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ev-source">Nguồn / Bằng chứng (path, commit, lệnh)</label>
              <input
                id="ev-source"
                className="input mono"
                placeholder="Bắt buộc nếu chọn Đã xác minh"
                value={evSource}
                onChange={(e) => setEvSource(e.target.value)}
              />
            </div>
          </div>
          <div className="field mt-sm">
            <label htmlFor="ev-detail">Chi tiết bổ sung</label>
            <input
              id="ev-detail"
              className="input"
              value={evDetail}
              onChange={(e) => setEvDetail(e.target.value)}
            />
          </div>
          {evError && <div className="error-text">{evError}</div>}
          <div className="row-actions mt-sm">
            <button type="submit" className="btn btn-primary">
              Thêm vào bảng nhận thức
            </button>
          </div>
        </form>
      </section>

      <div className="card-grid">
        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">Phụ thuộc (waits_on)</h2>
          </div>
          {task.dependencies.length === 0 ? (
            <div className="muted">Chưa khai báo phụ thuộc nào.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Hạng mục</th>
                    <th>Đang chờ</th>
                    <th>Trạng thái</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {task.dependencies.map((dep) => (
                    <tr key={dep.id}>
                      <td>{dep.label}</td>
                      <td>{dep.waitingOn}</td>
                      <td>
                        <div className="row-actions">
                          <span
                            className={`badge ${
                              dep.status === 'resolved' ? 'badge-neutral' : 'badge-missing'
                            }`}
                          >
                            {dep.status === 'resolved' ? 'Đã gỡ' : 'Đang chờ'}
                          </span>
                          <EpistemicBadge status={dep.verificationStatus} />
                        </div>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => void onToggleDependency(dep.id)}
                        >
                          {dep.status === 'resolved' ? 'Mở lại' : 'Đánh dấu đã gỡ'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <form onSubmit={(e) => void handleCreateDependency(e)} className="form-grid mt-sm">
            <input
              className="input"
              placeholder="Tên phụ thuộc mới..."
              value={depLabel}
              onChange={(e) => setDepLabel(e.target.value)}
            />
            <input
              className="input"
              placeholder="Đang chờ công cụ / dữ kiện nào..."
              value={depWait}
              onChange={(e) => setDepWait(e.target.value)}
            />
            <button type="submit" className="btn">
              Thêm phụ thuộc
            </button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">Vai trò chuẩn trên Windows (BRIDGE.md)</h2>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Công cụ</th>
                  <th>Vai trò chính</th>
                  <th>Ranh giới ghi</th>
                </tr>
              </thead>
              <tbody>
                {TOOL_ROLES.map((role) => (
                  <tr key={role.id}>
                    <td>
                      <strong>{role.name}</strong>
                      <div className="muted mono">{role.cliOrChannel}</div>
                    </td>
                    <td>{role.primaryRole}</td>
                    <td>{role.defaultWriteMode}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}
