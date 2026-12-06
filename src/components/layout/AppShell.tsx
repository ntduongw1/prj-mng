import {
  ClipboardCheck,
  Database,
  Download,
  FilePlus2,
  History,
  Lock,
  Moon,
  RotateCcw,
  ShieldAlert,
  Sliders,
  Sun,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { CoordinationTask, LockSafetyReport } from '../../domain/types';

export type ViewId = 'lifecycle' | 'locks' | 'sources' | 'impact' | 'audit';

interface AppShellProps {
  theme: 'light' | 'dark';
  activeView: ViewId;
  onSelectView: (view: ViewId) => void;
  tasks: CoordinationTask[];
  activeTaskId: string;
  onSelectTask: (taskId: string) => void;
  lockSafety: LockSafetyReport;
  missingCount: number;
  pendingApprovalsCount: number;
  onToggleTheme: () => void;
  onCreateBlankTask: () => void;
  onResetSeed: () => void;
  onExportJson: () => void;
  children: ReactNode;
}

export function AppShell({
  theme,
  activeView,
  onSelectView,
  tasks,
  activeTaskId,
  onSelectTask,
  lockSafety,
  missingCount,
  pendingApprovalsCount,
  onToggleTheme,
  onCreateBlankTask,
  onResetSeed,
  onExportJson,
  children,
}: AppShellProps) {
  const navItems: Array<{ id: ViewId; label: string; icon: ReactNode; badge?: number }> = [
    {
      id: 'lifecycle',
      label: 'Theo dõi nhiệm vụ',
      icon: <ClipboardCheck size={16} />,
      badge: missingCount > 0 ? missingCount : undefined,
    },
    {
      id: 'locks',
      label: 'Khóa tài nguyên & Quota',
      icon: <Lock size={16} />,
      badge: lockSafety.unverifiedCount + lockSafety.conflictCount || undefined,
    },
    {
      id: 'sources',
      label: 'Nguồn bền vững & Nhập',
      icon: <Database size={16} />,
    },
    {
      id: 'impact',
      label: 'Tác động & Phê duyệt',
      icon: <Sliders size={16} />,
      badge: pendingApprovalsCount > 0 ? pendingApprovalsCount : undefined,
    },
    {
      id: 'audit',
      label: 'Nhật ký & Handover',
      icon: <History size={16} />,
    },
  ];

  const safetyBadge =
    lockSafety.overall === 'verified_safe' ? (
      <span className="badge badge-verified">Khóa Windows: Đã xác minh an toàn</span>
    ) : lockSafety.overall === 'conflict_risk' ? (
      <span className="badge badge-danger">
        <ShieldAlert size={13} />
        Nguy cơ xung đột tài nguyên
      </span>
    ) : (
      <span className="badge badge-unverified">
        <ShieldAlert size={13} />
        Khóa Windows: Chưa kiểm chứng ({lockSafety.unverifiedCount})
      </span>
    );

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <ShieldAlert size={18} />
            <span>Điều phối AI Windows</span>
          </div>
          <select
            className="select task-picker"
            aria-label="Chọn nhiệm vụ phối hợp"
            value={activeTaskId}
            onChange={(e) => onSelectTask(e.target.value)}
          >
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.code} · {t.title}
              </option>
            ))}
          </select>
          {safetyBadge}
        </div>

        <div className="topbar-right">
          <button type="button" className="btn" onClick={onCreateBlankTask}>
            <FilePlus2 size={15} />
            Tạo nhiệm vụ trắng
          </button>
          <button type="button" className="btn" onClick={onExportJson}>
            <Download size={15} />
            Xuất JSON
          </button>
          <button type="button" className="btn" onClick={onResetSeed}>
            <RotateCcw size={15} />
            Khôi phục khung mẫu
          </button>
          <button
            type="button"
            className="btn"
            onClick={onToggleTheme}
            aria-label="Chuyển giao diện Sáng/Tối"
          >
            {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
            {theme === 'light' ? 'Nền tối' : 'Nền sáng'}
          </button>
        </div>
      </header>

      <div className="workspace-grid">
        <nav className="sidebar" aria-label="Chế độ xem điều phối">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${activeView === item.id ? 'active' : ''}`}
              onClick={() => onSelectView(item.id)}
            >
              <span className="nav-item-label">
                {item.icon}
                {item.label}
              </span>
              {item.badge !== undefined && (
                <span className="badge badge-missing">{item.badge}</span>
              )}
            </button>
          ))}
        </nav>

        <main className="main-content">{children}</main>
      </div>
    </div>
  );
}
