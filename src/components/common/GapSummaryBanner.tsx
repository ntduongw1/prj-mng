import { AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import type { LockSafetyReport, TaskReadinessReport } from '../../domain/types';

interface GapSummaryBannerProps {
  readiness: TaskReadinessReport;
  lockSafety: LockSafetyReport;
  onJumpToApprovals: () => void;
}

export function GapSummaryBanner({
  readiness,
  lockSafety,
  onJumpToApprovals,
}: GapSummaryBannerProps) {
  const hasGaps =
    readiness.missingItems.length > 0 ||
    readiness.unverifiedItems.length > 0 ||
    readiness.pendingApprovalsCount > 0 ||
    lockSafety.overall !== 'verified_safe';

  if (!hasGaps) {
    return (
      <div className="banner banner-safe">
        <div className="row-actions">
          <CheckCircle2 size={16} />
          <strong>Đủ điều kiện kiểm chứng:</strong>
          <span>
            Toàn bộ khóa tài nguyên, dữ kiện và cổng phê duyệt đã được xác minh kèm bằng chứng.
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`banner ${
        lockSafety.overall === 'conflict_risk' || readiness.missingItems.length > 0
          ? 'banner-missing'
          : 'banner-warning'
      }`}
    >
      <div className="panel-header" style={{ marginBottom: 0 }}>
        <div className="row-actions">
          {lockSafety.overall === 'conflict_risk' ? (
            <ShieldAlert size={17} />
          ) : (
            <AlertTriangle size={17} />
          )}
          <strong>
            Chưa đủ bằng chứng an toàn — Không được tự suy đoán đạt chuẩn nghiệm thu
          </strong>
        </div>
        {readiness.pendingApprovalsCount > 0 && (
          <button type="button" className="btn btn-primary" onClick={onJumpToApprovals}>
            Xem {readiness.pendingApprovalsCount} đề xuất chờ phê duyệt
          </button>
        )}
      </div>

      <div className="row-actions">
        <span className="badge badge-missing">
          Thiếu dữ liệu: {readiness.missingItems.length}
        </span>
        <span className="badge badge-unverified">
          Chưa kiểm chứng / Giả định: {readiness.unverifiedItems.length}
        </span>
        <span className="badge badge-neutral">
          Chờ người dùng duyệt: {readiness.pendingApprovalsCount}
        </span>
      </div>

      {readiness.missingItems.length > 0 && (
        <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
          {readiness.missingItems.slice(0, 5).map((item, idx) => (
            <li key={`${item.area}-${idx}`}>
              <strong>[{item.area}]</strong> {item.label} — {item.detail}
            </li>
          ))}
          {readiness.missingItems.length > 5 && (
            <li>… và {readiness.missingItems.length - 5} mục thiếu dữ liệu khác.</li>
          )}
        </ul>
      )}
    </div>
  );
}
