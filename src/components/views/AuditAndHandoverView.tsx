import { useState } from 'react';
import { exportHandoverMarkdown } from '../../domain/exporters';
import type { CreateHandoverInput } from '../../domain/handover';
import { TOOL_IDS, TOOL_LABELS } from '../../domain/seed';
import type {
  AuditEvent,
  CoordinationTask,
  HandoverSnapshot,
  ToolId,
} from '../../domain/types';

interface AuditAndHandoverViewProps {
  task: CoordinationTask;
  allTasks: CoordinationTask[];
  preservedAuditLog: AuditEvent[];
  preservedHandovers: HandoverSnapshot[];
  onCreateHandover: (input: CreateHandoverInput) => Promise<boolean>;
}

const AUDIT_KIND_LABELS: Record<AuditEvent['kind'], string> = {
  decision: 'Quyết định',
  config_change: 'Thay đổi cấu hình',
  handover: 'Handover / Checkpoint',
  import_applied: 'Nhập trạng thái',
  lock_update: 'Khóa tài nguyên',
  stage_update: 'Chuyển chặng',
};

export function AuditAndHandoverView({
  task,
  allTasks,
  preservedAuditLog,
  preservedHandovers,
  onCreateHandover,
}: AuditAndHandoverViewProps) {
  const [fromTool, setFromTool] = useState<ToolId>('antigravity');
  const [toTool, setToTool] = useState<ToolId>('chatgpt');
  const [currentState, setCurrentState] = useState(
    `Đang ở chặng ${task.currentStage}; còn ${
      task.evidenceItems.filter((e) => e.status === 'missing').length
    } mục thiếu dữ liệu.`,
  );
  const [nextStepsRaw, setNextStepsRaw] = useState('');
  const [filterKind, setFilterKind] = useState<'all' | AuditEvent['kind']>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function handleSaveHandover(e: React.FormEvent) {
    e.preventDefault();
    const nextSteps = nextStepsRaw
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    const ok = await onCreateHandover({
      fromTool,
      toTool,
      currentState,
      nextSteps,
    });
    if (!ok) return;
    setNextStepsRaw('');
  }

  async function handleCopyMarkdown(snapshot?: HandoverSnapshot) {
    const md = exportHandoverMarkdown(task, snapshot, allTasks);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedId(snapshot?.id ?? 'current');
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setCopiedId(null);
    }
  }

  const filteredLog = [...task.auditLog]
    .reverse()
    .filter((ev) => filterKind === 'all' || ev.kind === filterKind);

  return (
    <>
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              Tạo Checkpoint / Handover mới (Chuẩn BRIDGE.md & Handover Schema)
            </h2>
            <div className="muted">
              Chụp bất biến toàn bộ dữ kiện, quyết định đã duyệt (không gồm mục bị từ chối) và phần chưa kiểm chứng tại thời điểm lưu
            </div>
          </div>
          <button type="button" className="btn" onClick={() => void handleCopyMarkdown()}>
            {copiedId === 'current' ? 'Đã chép Markdown' : 'Chép Markdown hiện tại'}
          </button>
        </div>

        <form onSubmit={(e) => void handleSaveHandover(e)}>
          <div className="form-grid">
            <div className="field">
              <label>Bàn giao từ</label>
                <select
                  className="select"
                  value={fromTool}
                  onChange={(e) => setFromTool(e.target.value as ToolId)}
                >
                  {TOOL_IDS.map((id) => (
                    <option key={id} value={id}>
                      {TOOL_LABELS[id]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Bàn giao cho</label>
                <select
                  className="select"
                  value={toTool}
                  onChange={(e) => setToTool(e.target.value as ToolId)}
                >
                  {TOOL_IDS.map((id) => (
                    <option key={id} value={id}>
                      {TOOL_LABELS[id]}
                    </option>
                  ))}
                </select>
            </div>
            <div className="field">
              <label>Trạng thái hiện tại</label>
              <input
                className="input"
                value={currentState}
                onChange={(e) => setCurrentState(e.target.value)}
              />
            </div>
          </div>

          <div className="field mt-sm">
            <label>Bước tiếp theo đề xuất (mỗi dòng 1 bước)</label>
            <textarea
              className="textarea"
              placeholder="Ví dụ:&#10;1. Xác minh đường dẫn repo đích trên Windows&#10;2. Chạy codex exec read-only cho Review 2"
              value={nextStepsRaw}
              onChange={(e) => setNextStepsRaw(e.target.value)}
            />
          </div>

          <div className="row-actions mt-sm">
            <button type="submit" className="btn btn-primary">
              Lưu Checkpoint / Handover bất biến
            </button>
          </div>
        </form>

        {task.handovers.length > 0 && (
          <div className="mt-md">
            <h3 className="panel-title">Các lần Handover đã lưu ({task.handovers.length})</h3>
            <div className="card-grid mt-sm">
              {[...task.handovers].reverse().map((ho, idx) => (
                <div key={`${ho.id}-${idx}`} className="sub-card">
                  <div className="panel-header mb-0">
                    <strong>
                      {TOOL_LABELS[ho.fromTool]} → {TOOL_LABELS[ho.toTool]}
                    </strong>
                    <span className="muted">{new Date(ho.createdAt).toLocaleString('vi-VN')}</span>
                  </div>
                  <div>{ho.currentState}</div>
                  <div className="muted">
                    Đã xác minh: {ho.verifiedFacts.length} · Đã duyệt: {ho.approvedDecisions.length}{' '}
                    · Thiếu: {ho.missingItems.length} · Chưa kiểm chứng: {ho.unverifiedAreas.length}
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void handleCopyMarkdown(ho)}
                    >
                      {copiedId === ho.id ? 'Đã chép Markdown' : 'Chép Handover Markdown'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Nhật ký bất biến (Quyết định · Cấu hình · Handover)</h2>
            <div className="muted">
              Chỉ ghi nối tiếp (append-only), không cho phép sửa hay xóa lịch sử cũ
            </div>
          </div>
          <select
            className="select select-auto"
            value={filterKind}
            onChange={(e) => setFilterKind(e.target.value as 'all' | AuditEvent['kind'])}
          >
            <option value="all">Tất cả sự kiện ({task.auditLog.length})</option>
            <option value="decision">Quyết định</option>
            <option value="config_change">Thay đổi cấu hình</option>
            <option value="handover">Handover</option>
            <option value="lock_update">Khóa tài nguyên</option>
            <option value="stage_update">Chuyển chặng</option>
            <option value="import_applied">Nhập trạng thái</option>
          </select>
        </div>

        <div className="timeline">
          {filteredLog.map((ev, idx) => (
            <div key={`${ev.id}-${idx}`} className="timeline-item">
              <div className="panel-header mb-0">
                <strong>{ev.summary}</strong>
                <span className="badge badge-neutral">{AUDIT_KIND_LABELS[ev.kind]}</span>
              </div>
              <div className="muted">
                {new Date(ev.timestamp).toLocaleString('vi-VN')} · Thực hiện:{' '}
                {TOOL_LABELS[ev.actor]}
              </div>
              {(ev.beforeValue || ev.afterValue) && (
                <div className="mono muted mt-sm">
                  {ev.beforeValue ? `Trước: ${ev.beforeValue} → ` : ''}
                  {ev.afterValue ? `Sau: ${ev.afterValue}` : ''}
                </div>
              )}
              <div className="mt-sm">Lý do: {ev.rationale}</div>
            </div>
          ))}
        </div>
      </section>

      {(preservedAuditLog.length > 0 || preservedHandovers.length > 0) && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">
                Lịch sử đã bảo toàn qua Reset / Nhập Snapshot ({preservedAuditLog.length} sự kiện ·{' '}
                {preservedHandovers.length} handover)
              </h2>
              <div className="muted">
                Kho lưu trữ bất biến của các nhiệm vụ trước khi khôi phục khung mẫu hoặc thay thế snapshot
              </div>
            </div>
          </div>

          {preservedHandovers.length > 0 && (
            <div className="card-grid mt-sm">
              {[...preservedHandovers].reverse().map((ho, idx) => (
                <div key={`${ho.id}-${idx}`} className="sub-card">
                  <div className="panel-header mb-0">
                    <strong>
                      {ho.taskCode} · {TOOL_LABELS[ho.fromTool]} → {TOOL_LABELS[ho.toTool]}
                    </strong>
                    <span className="muted">{new Date(ho.createdAt).toLocaleString('vi-VN')}</span>
                  </div>
                  <div>{ho.currentState}</div>
                  <div className="muted">
                    Đã xác minh: {ho.verifiedFacts.length} · Đã duyệt: {ho.approvedDecisions.length}{' '}
                    · Thiếu: {ho.missingItems.length} · Chưa kiểm chứng: {ho.unverifiedAreas.length}
                  </div>
                </div>
              ))}
            </div>
          )}

          {preservedAuditLog.length > 0 && (
            <div className="timeline mt-sm">
              {[...preservedAuditLog].reverse().map((ev, idx) => (
                <div key={`${ev.id}-${idx}`} className="timeline-item">
                  <div className="panel-header mb-0">
                    <strong>{ev.summary}</strong>
                    <span className="badge badge-neutral">{AUDIT_KIND_LABELS[ev.kind]}</span>
                  </div>
                  <div className="muted">
                    {new Date(ev.timestamp).toLocaleString('vi-VN')} · Lý do: {ev.rationale}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
