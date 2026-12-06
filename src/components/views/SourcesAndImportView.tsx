import { useRef, useState } from 'react';
import { parseJsonImport, parseMarkdownImport } from '../../domain/importers';
import { TOOL_LABELS } from '../../domain/seed';
import type {
  CoordinationTask,
  ImportPreview,
  TruthSource,
} from '../../domain/types';
import { EpistemicBadge } from '../common/EpistemicBadge';

interface SourcesAndImportViewProps {
  task: CoordinationTask;
  onUpdateTruthSource: (id: string, patch: Partial<TruthSource>, reason: string) => Promise<boolean>;
  onApplyMarkdownImport: (preview: ImportPreview, approvalNote: string) => Promise<boolean>;
  onApplyJsonSnapshot: (
    rawSnapshot: NonNullable<ImportPreview['rawSnapshot']>,
    note: string,
  ) => Promise<boolean>;
}

export function SourcesAndImportView({
  task,
  onUpdateTruthSource,
  onApplyMarkdownImport,
  onApplyJsonSnapshot,
}: SourcesAndImportViewProps) {
  const [format, setFormat] = useState<'markdown' | 'json'>('markdown');
  const [rawText, setRawText] = useState('');
  const [parseError, setParseError] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [approvalNote, setApprovalNote] = useState('');
  const [locationDraft, setLocationDraft] = useState<Record<string, string>>({});
  const fileReadSeqRef = useRef(0);

  function handleFormatChange(nextFormat: 'markdown' | 'json') {
    fileReadSeqRef.current += 1;
    setFormat(nextFormat);
    setPreview(null);
    setParseError('');
  }

  function handleRawTextChange(nextText: string) {
    fileReadSeqRef.current += 1;
    setRawText(nextText);
    if (preview) setPreview(null);
    if (parseError) setParseError('');
  }

  function handleParse() {
    setParseError('');
    const result =
      format === 'markdown' ? parseMarkdownImport(rawText) : parseJsonImport(rawText);
    if (!result.ok) {
      setPreview(null);
      setParseError(result.error);
      return;
    }
    setPreview(result.data);
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const seq = ++fileReadSeqRef.current;
    setPreview(null);
    setParseError('');
    const reader = new FileReader();
    reader.onload = () => {
      if (seq !== fileReadSeqRef.current) return;
      const content = typeof reader.result === 'string' ? reader.result : '';
      setPreview(null);
      setParseError('');
      setRawText(content);
      setFormat(file.name.endsWith('.json') ? 'json' : 'markdown');
    };
    reader.onerror = () => {
      if (seq !== fileReadSeqRef.current) return;
      setPreview(null);
      setParseError(`Không thể đọc tệp "${file.name}". Vui lòng kiểm tra lại tệp hoặc thử lại.`);
    };
    reader.readAsText(file, 'utf-8');
  }

  async function handleVerifyTruthSource(src: TruthSource, candidateLocation: string) {
    const ok = await onUpdateTruthSource(
      src.id,
      {
        location: candidateLocation,
        syncStatus: 'verified',
        lastVerifiedAt: new Date().toISOString(),
      },
      `Xác minh nguồn ${src.name} (${candidateLocation})`,
    );
    if (!ok) return;
    setLocationDraft((prev) => {
      const next = { ...prev };
      delete next[src.id];
      return next;
    });
  }

  async function handleCommitImport() {
    if (!preview) return;
    const ok =
      preview.format === 'json' && preview.rawSnapshot
        ? await onApplyJsonSnapshot(
            preview.rawSnapshot,
            approvalNote.trim() || 'Người dùng xác nhận nạp snapshot JSON',
          )
        : await onApplyMarkdownImport(preview, approvalNote);
    if (!ok) return;
    setPreview(null);
    setRawText('');
    setApprovalNote('');
  }

  return (
    <>
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Nguồn trạng thái bền vững & Ranh giới ghi</h2>
            <div className="muted">
              BRIDGE.md chỉ là bàn trung chuyển tạm; sự thật dài hạn nằm trong Git repo và Notion Dương Sandbox
            </div>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nguồn</th>
                <th className="col-location">Đường dẫn / ID</th>
                <th>Ranh giới ghi</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {task.truthSources.map((src) => {
                const candidateLocation = (locationDraft[src.id] ?? src.location).trim();
                return (
                  <tr key={src.id}>
                    <td>
                      <strong>{src.name}</strong>
                      <div className="muted">{src.role}</div>
                    </td>
                    <td className="col-location">
                      <input
                        className="input mono"
                        value={locationDraft[src.id] ?? src.location}
                        onChange={(e) =>
                          setLocationDraft((prev) => ({ ...prev, [src.id]: e.target.value }))
                        }
                      />
                    </td>
                    <td>{src.writeBoundary}</td>
                    <td>
                      <EpistemicBadge status={src.syncStatus} />
                    </td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn"
                          disabled={!candidateLocation}
                          onClick={() => void handleVerifyTruthSource(src, candidateLocation)}
                        >
                          Xác minh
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

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              Nhập trạng thái hiện tại (Markdown Packet / HANDOVER.md / JSON)
            </h2>
            <div className="muted">
              Bóc tách vào bản nháp xem trước, bôi rõ các trường còn thiếu, chỉ áp dụng khi người dùng xác nhận (sửa đầu vào sẽ tự hủy bản xem trước cũ)
            </div>
          </div>
        </div>

        <div className="row-actions mb-0">
          <select
            className="select select-auto"
            value={format}
            onChange={(e) => handleFormatChange(e.target.value as 'markdown' | 'json')}
          >
            <option value="markdown">Markdown (Handoff / Review Packet / HANDOVER.md)</option>
            <option value="json">JSON Snapshot (xuất từ Site)</option>
          </select>

          <input type="file" accept=".md,.txt,.json" onChange={handleFileUpload} />
        </div>

        <textarea
          className="textarea mono mt-sm"
          placeholder="Dán nội dung BRIDGE.md handoff packet, docs/HANDOVER.md hoặc JSON snapshot vào đây..."
          value={rawText}
          onChange={(e) => handleRawTextChange(e.target.value)}
        />

        {parseError && <div className="error-text">{parseError}</div>}

        <div className="row-actions mt-sm">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!rawText.trim()}
            onClick={handleParse}
          >
            Phân tích & Xem trước
          </button>
          {preview && (
            <button type="button" className="btn" onClick={() => setPreview(null)}>
              Hủy bản nháp
            </button>
          )}
        </div>

        {preview && (
          <div className="sub-card mt-md">
            <div className="panel-header mb-0">
              <strong>
                Bản xem trước (Chưa ghi vào trạng thái chính): {preview.title}
              </strong>
              <span className="badge badge-unverified">
                Còn thiếu: {preview.missingFields.length} trường
              </span>
            </div>

            {preview.warnings.map((w, i) => (
              <div key={i} className="muted">
                • {w}
              </div>
            ))}

            {preview.missingFields.length > 0 && (
              <div className="banner banner-missing">
                <strong>Các trường còn thiếu trong bản nhập:</strong>
                <ul className="list-compact">
                  {preview.missingFields.map((field) => (
                    <li key={field}>{field}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="form-grid">
              <div>
                <strong>Thông tin chung:</strong>
                <div className="muted">
                  Từ: {preview.fromTool ? TOOL_LABELS[preview.fromTool] : 'THIẾU'} · Đến:{' '}
                  {preview.toTool ? TOOL_LABELS[preview.toTool] : 'Chưa rõ'}
                </div>
                <div className="muted mono">
                  Phạm vi: {preview.repoOrScope || 'THIẾU DỮ LIỆU'}
                </div>
              </div>
              <div>
                <strong>Trích xuất được:</strong>
                <div className="muted">
                  Mục tiêu: {preview.goalLines.length} · Dữ kiện: {preview.verifiedFacts.length} ·
                  Giả định: {preview.openAssumptions.length} · Rủi ro: {preview.risks.length} ·
                  Tiêu chí: {preview.acceptanceCriteria.length} · Yêu cầu:{' '}
                  {preview.requestedActions.length}
                </div>
              </div>
            </div>

            <div className="field">
              <label htmlFor="import-approval-note">Ghi chú xác nhận áp dụng</label>
              <input
                id="import-approval-note"
                className="input"
                placeholder="Ví dụ: Đã đối chiếu với handoffs/2026-12-06-feature.md"
                value={approvalNote}
                onChange={(e) => setApprovalNote(e.target.value)}
              />
            </div>

            <div className="row-actions">
              <button type="button" className="btn btn-primary" onClick={handleCommitImport}>
                Xác nhận áp dụng vào nhiệm vụ
              </button>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
