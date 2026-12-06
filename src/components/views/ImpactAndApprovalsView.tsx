import { useState } from 'react';
import { generateImpactProposals } from '../../domain/safety';
import { TOOL_LABELS } from '../../domain/seed';
import type {
  CoordinationTask,
  EpistemicStatus,
  ImpactAssessment,
  ToolId,
} from '../../domain/types';
import { EpistemicBadge } from '../common/EpistemicBadge';

interface ImpactAndApprovalsViewProps {
  task: CoordinationTask;
  onCreateAssessment: (assessment: ImpactAssessment) => Promise<boolean>;
  onDecideProposal: (
    assessmentId: string,
    proposalId: string,
    decision: 'approved' | 'rejected',
    note: string,
  ) => Promise<boolean>;
}

const CATEGORY_LABELS: Record<ImpactAssessment['category'], string> = {
  official_cli: 'Thay đổi CLI chính thức (codex exec / agy -p)',
  quota_limit: 'Thay đổi hạn mức sử dụng (Quota)',
  terms_policy: 'Thay đổi điều khoản / Compliance',
};

export function ImpactAndApprovalsView({
  task,
  onCreateAssessment,
  onDecideProposal,
}: ImpactAndApprovalsViewProps) {
  const [category, setCategory] = useState<ImpactAssessment['category']>('official_cli');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [sourceStatus, setSourceStatus] = useState<EpistemicStatus>('unverified');
  const [sourceRef, setSourceRef] = useState('');
  const [windowsImpact, setWindowsImpact] = useState('');
  const [affectedTools, setAffectedTools] = useState<ToolId[]>(['codex', 'antigravity']);
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  function toggleTool(tool: ToolId) {
    setAffectedTools((prev) =>
      prev.includes(tool) ? prev.filter((t) => t !== tool) : [...prev, tool],
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;
    if (!title.trim() || !summary.trim()) {
      setFormError('Cần nhập tiêu đề và mô tả thay đổi cần đánh giá.');
      return;
    }
    if (sourceStatus === 'verified' && !sourceRef.trim()) {
      setFormError('Trạng thái "Đã xác minh" bắt buộc phải có nguồn tham chiếu cụ thể.');
      return;
    }
    setFormError('');
    setIsSubmitting(true);
    try {
      const proposals = generateImpactProposals({
        category,
        title: title.trim(),
        summary: summary.trim(),
        affectedTools,
        sourceStatus,
        sourceRef: sourceRef.trim(),
        windowsImpact: windowsImpact.trim(),
      });

      const assessment: ImpactAssessment = {
        id: `imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
        category,
        title: title.trim(),
        summary: summary.trim(),
        affectedTools,
        sourceStatus,
        sourceRef: sourceRef.trim(),
        windowsImpact: windowsImpact.trim() || 'Chưa ghi chi tiết tác động cục bộ trên Windows.',
        proposals,
      };

      const ok = await onCreateAssessment(assessment);
      if (!ok) return;
      setTitle('');
      setSummary('');
      setSourceRef('');
      setWindowsImpact('');
    } finally {
      setIsSubmitting(false);
    }
  }

  const pendingProposals = task.impactAssessments.flatMap((assessment) =>
    assessment.proposals
      .filter((p) => p.status === 'pending')
      .map((proposal) => ({ assessment, proposal })),
  );

  return (
    <>
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Hàng đợi quyết định chờ người dùng phê duyệt</h2>
            <div className="muted">
              Hệ thống chỉ sinh đề xuất hành động; mọi thay đổi quy trình/quyền ghi chỉ áp dụng khi bạn xác nhận
            </div>
          </div>
          <span className="badge badge-missing">Chờ duyệt: {pendingProposals.length}</span>
        </div>

        {pendingProposals.length === 0 ? (
          <div className="muted">Hiện không có đề xuất nào đang chờ phê duyệt.</div>
        ) : (
          <div className="card-grid">
            {pendingProposals.map(({ assessment, proposal }) => {
              const proposalKey = `${assessment.id}:${proposal.id}`;
              const trimmedNote = (decisionNotes[proposalKey] ?? '').trim();
              return (
                <div key={proposalKey} className="sub-card">
                  <div className="panel-header mb-0">
                    <strong>{proposal.title}</strong>
                    <span className="badge badge-unverified">Chờ xác nhận</span>
                  </div>
                  <div className="muted">
                    Thuộc đánh giá: <strong>{assessment.title}</strong> ({CATEGORY_LABELS[assessment.category]})
                  </div>
                  <div>{proposal.rationale}</div>
                  <div className="field">
                    <label>Lý do phê duyệt / từ chối (bắt buộc để lưu nhật ký)</label>
                    <input
                      className="input"
                      placeholder="Nhập lý do quyết định của bạn..."
                      value={decisionNotes[proposalKey] ?? ''}
                      onChange={(e) =>
                        setDecisionNotes((prev) => ({ ...prev, [proposalKey]: e.target.value }))
                      }
                    />
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={!trimmedNote}
                      onClick={() => {
                        void onDecideProposal(
                          assessment.id,
                          proposal.id,
                          'approved',
                          trimmedNote,
                        ).then((ok) => {
                          if (ok) {
                            setDecisionNotes((prev) => ({ ...prev, [proposalKey]: '' }));
                          }
                        });
                      }}
                    >
                      Phê duyệt
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={!trimmedNote}
                      onClick={() => {
                        void onDecideProposal(
                          assessment.id,
                          proposal.id,
                          'rejected',
                          trimmedNote,
                        ).then((ok) => {
                          if (ok) {
                            setDecisionNotes((prev) => ({ ...prev, [proposalKey]: '' }));
                          }
                        });
                      }}
                    >
                      Từ chối
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Đánh giá tác động CLI chính thức / Quota / Điều khoản (Windows)</h2>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="imp-category">Nhóm thay đổi</label>
              <select
                id="imp-category"
                className="select"
                value={category}
                onChange={(e) => setCategory(e.target.value as ImpactAssessment['category'])}
              >
                <option value="official_cli">{CATEGORY_LABELS.official_cli}</option>
                <option value="quota_limit">{CATEGORY_LABELS.quota_limit}</option>
                <option value="terms_policy">{CATEGORY_LABELS.terms_policy}</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="imp-title">Tiêu đề sự kiện / thay đổi</label>
              <input
                id="imp-title"
                className="input"
                placeholder="Ví dụ: Codex CLI cập nhật cờ sandbox mới"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="imp-source-status">Trạng thái nguồn thông tin</label>
              <select
                id="imp-source-status"
                className="select"
                value={sourceStatus}
                onChange={(e) => setSourceStatus(e.target.value as EpistemicStatus)}
              >
                <option value="verified">Đã xác minh (từ tài liệu/lệnh chính thức)</option>
                <option value="unverified">Chưa kiểm chứng</option>
                <option value="assumption">Giả định</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="imp-source-ref">Nguồn tham chiếu (URL changelog / CLI output)</label>
              <input
                id="imp-source-ref"
                className="input mono"
                placeholder="Ví dụ: codex --version hoặc link changelog"
                value={sourceRef}
                onChange={(e) => setSourceRef(e.target.value)}
              />
            </div>
          </div>

          <div className="field mt-sm">
            <label>Công cụ chịu tác động trên Windows</label>
            <div className="row-actions">
              {(['chatgpt', 'antigravity', 'codex'] as ToolId[]).map((t) => (
                <label key={t} className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={affectedTools.includes(t)}
                    onChange={() => toggleTool(t)}
                  />
                  {TOOL_LABELS[t]}
                </label>
              ))}
            </div>
          </div>

          <div className="form-grid mt-sm">
            <div className="field">
              <label htmlFor="imp-summary">Mô tả thay đổi</label>
              <textarea
                id="imp-summary"
                className="textarea"
                placeholder="Tóm tắt nội dung thay đổi CLI, hạn mức hoặc điều khoản..."
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="imp-win">Tác động dự kiến tới quy trình Windows</label>
              <textarea
                id="imp-win"
                className="textarea"
                placeholder="Ảnh hưởng tới codex exec, agy -p, Git working tree, Chrome profile hoặc quota..."
                value={windowsImpact}
                onChange={(e) => setWindowsImpact(e.target.value)}
              />
            </div>
          </div>

          {formError && <div className="error-text">{formError}</div>}

          <div className="row-actions mt-sm">
            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
              Tạo đánh giá & Sinh đề xuất Chờ xác nhận
            </button>
          </div>
        </form>
      </section>

      {task.impactAssessments.length > 0 && (
        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">Lịch sử các đợt đánh giá tác động</h2>
          </div>
          <div className="timeline">
            {task.impactAssessments.map((a) => (
              <div key={a.id} className="timeline-item">
                <div className="panel-header mb-xs">
                  <strong>{a.title}</strong>
                  <EpistemicBadge status={a.sourceStatus} />
                </div>
                <div className="muted">
                  {CATEGORY_LABELS[a.category]} · {new Date(a.createdAt).toLocaleString('vi-VN')}
                </div>
                <div className="mt-xs">{a.summary}</div>
                <div className="muted mt-xs">
                  Đề xuất: {a.proposals.filter((p) => p.status === 'approved').length} duyệt /{' '}
                  {a.proposals.filter((p) => p.status === 'rejected').length} từ chối /{' '}
                  {a.proposals.filter((p) => p.status === 'pending').length} chờ
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
