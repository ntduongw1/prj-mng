import type {
  AppState,
  CoordinationTask,
  EpistemicStatus,
  LifecycleStage,
  QuotaEntry,
  ResourceLock,
  ToolId,
  TruthSource,
} from './types';

interface ToolRoleMeta {
  id: ToolId;
  name: string;
  primaryRole: string;
  defaultWriteMode: string;
  cliOrChannel: string;
}

export const TOOL_ROLES: ToolRoleMeta[] = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    primaryRole: 'Phân tích bài toán, tinh chỉnh spec, Review 2 độc lập, DƯƠNG OS / Notion qua AkiMCP',
    defaultWriteMode: 'Không ghi trực tiếp Git working tree (chỉ tạo handoff/review packet hoặc gọi agy -p đọc)',
    cliOrChannel: 'ChatGPT Chat + AkiMCP / RDC',
  },
  {
    id: 'antigravity',
    name: 'Antigravity (Gemini)',
    primaryRole: 'Thực thi code đa file, Kanzo MCP, CodeGraph/Proteus/Tinkercad, Google Workspace, Notion theo yêu cầu',
    defaultWriteMode: 'Single-writer Git khi được giao thực thi; gọi codex exec mặc định read-only',
    cliOrChannel: 'Antigravity IDE + C:\\Users\\ADMIN\\AppData\\Local\\agy\\bin\\agy.exe',
  },
  {
    id: 'codex',
    name: 'Codex CLI',
    primaryRole: 'Phiên CLI do người dùng mở hoặc codex exec read-only cho Review 2 / audit chéo mô hình',
    defaultWriteMode: 'Read-only sandbox mặc định khi gọi chéo CLI; chỉ ghi nếu người dùng cấp quyền riêng',
    cliOrChannel: 'C:\\Users\\ADMIN\\AppData\\Local\\Programs\\OpenAI\\Codex\\bin\\codex.exe',
  },
  {
    id: 'human',
    name: 'Người dùng (Điều phối)',
    primaryRole: 'Phê duyệt cổng chuyển chặng, cấp quyền ghi, xác nhận đề xuất thay đổi CLI/Quota/Điều khoản',
    defaultWriteMode: 'Toàn quyền quyết định & ký duyệt',
    cliOrChannel: 'Cổng phê duyệt trực tiếp trên Site',
  },
];

export const TOOL_IDS: readonly ToolId[] = ['chatgpt', 'antigravity', 'codex', 'human'];

export const EPISTEMIC_STATUS_ORDER: readonly EpistemicStatus[] = [
  'missing',
  'unverified',
  'assumption',
  'verified',
];

export const TOOL_LABELS: Record<ToolId | 'none' | 'unknown', string> = {
  chatgpt: 'ChatGPT',
  antigravity: 'Antigravity',
  codex: 'Codex',
  human: 'Người dùng',
  none: 'Không ai giữ',
  unknown: 'Chưa rõ',
};

export const EPISTEMIC_LABELS = {
  verified: 'Đã xác minh',
  assumption: 'Giả định',
  missing: 'Thiếu dữ liệu',
  unverified: 'Chưa kiểm chứng',
} as const;

export const PERMISSION_LABELS = {
  'read-only': 'Read-only (Mặc định)',
  'single-writer-git': 'Single-writer Git',
  'sandbox-write': 'Ghi vùng Sandbox',
  blocked: 'Đang khóa ghi',
} as const;

export const STAGE_STATUS_LABELS = {
  not_started: 'Chưa bắt đầu',
  in_progress: 'Đang thực hiện',
  blocked: 'Đang nghẽn',
  waiting_approval: 'Chờ phê duyệt',
  completed: 'Hoàn tất',
} as const;

let seedAuditSeq = 0;

function nowIso(): string {
  return new Date().toISOString();
}

function createDefaultTruthSources(blank = false): TruthSource[] {
  return [
    {
      id: 'src-bridge',
      name: 'BRIDGE.md (Bàn trung chuyển tạm)',
      kind: 'bridge',
      location: 'C:\\Users\\ADMIN\\.ai-bridge\\BRIDGE.md',
      role: 'Giao thức bàn giao tạm giữa ChatGPT, Antigravity và Codex (không lưu sự thật dài hạn)',
      writeBoundary: 'Chỉ ghi packet tạm handoffs/ & reviews/, không ghi secret/PII',
      syncStatus: 'unverified',
      lastVerifiedAt: '',
    },
    {
      id: 'src-agents',
      name: 'AGENTS.md (Quy ước cấp repo)',
      kind: 'agents',
      location: blank ? '' : 'Chưa gắn repo cụ thể (<repo>\\AGENTS.md)',
      role: 'Quy tắc & ranh giới kỹ thuật của từng repository Git',
      writeBoundary: 'Single-writer trên working tree',
      syncStatus: 'missing',
      lastVerifiedAt: '',
    },
    {
      id: 'src-handover',
      name: 'docs/HANDOVER.md',
      kind: 'handover',
      location: blank ? '' : 'Chưa gắn repo cụ thể (<repo>\\docs\\HANDOVER.md)',
      role: 'Nguồn bàn giao bền vững trong Git cho nhiệm vụ dài hoặc tạm dừng',
      writeBoundary: 'Chỉ cập nhật khi có checkpoint/handover đã kiểm tra',
      syncStatus: 'missing',
      lastVerifiedAt: '',
    },
    {
      id: 'src-notion',
      name: 'Notion (DƯƠNG OS / Dương Sandbox)',
      kind: 'notion',
      location: 'NTD · Dashboard (416f7a5d8cd981cf8782fda490d1111c) · 10 · Dữ liệu & hướng dẫn',
      role: 'Quản trị tổng thể & nhật ký Gate (không coi snapshot Notion là trạng thái runtime)',
      writeBoundary: 'Primary cấm ghi; chỉ ghi vào Dương Sandbox khi có phạm vi rõ',
      syncStatus: 'unverified',
      lastVerifiedAt: '',
    },
    {
      id: 'src-git',
      name: 'Git / Local Working Tree',
      kind: 'git',
      location: blank ? '' : 'Chưa chỉ định đường dẫn repo Git mục tiêu',
      role: 'Nguồn sự thật mã nguồn & lịch sử commit trên Windows',
      writeBoundary: 'Tối đa 1 AI writer trên 1 working tree (tách git worktree nếu song song)',
      syncStatus: 'missing',
      lastVerifiedAt: '',
    },
    {
      id: 'src-kanzo',
      name: 'Kanzo Local Board',
      kind: 'kanzo',
      location: 'http://localhost:4242 (C:\\Users\\ADMIN\\kanzo\\kanzo.db)',
      role: 'Bảng Kanban thực thi cục bộ (Todo -> Doing -> Review -> Done)',
      writeBoundary: 'Chỉ chạy local-only (không mở tunnel công khai)',
      syncStatus: 'unverified',
      lastVerifiedAt: '',
    },
  ];
}

function createDefaultLocks(blank = false): ResourceLock[] {
  return [
    {
      id: 'lock-git',
      key: 'git-working-tree',
      label: 'Git Working Tree (Single-writer)',
      targetPathOrProfile: blank ? '' : 'Chưa chỉ định đường dẫn repo Git mục tiêu',
      holderTool: 'unknown',
      writeMode: 'read-only',
      verificationStatus: 'missing',
      evidenceRef: '',
      conflictNote: 'Chưa xác minh repo đích và công cụ nào đang giữ quyền ghi working tree.',
    },
    {
      id: 'lock-chrome',
      key: 'chrome-default',
      label: 'Chrome Profile Default (Độc quyền)',
      targetPathOrProfile: 'Chrome Default (Playwright Standalone / Antigravity browser)',
      holderTool: 'unknown',
      writeMode: 'blocked',
      verificationStatus: 'unverified',
      evidenceRef: blank ? '' : 'Quy tắc từ BRIDGE.md mẫu; chưa kiểm tra tiến trình Chrome trên máy cục bộ',
      conflictNote: 'Không được chạy song song Playwright Standalone/AkiMCP và Antigravity trên cùng Chrome Default.',
    },
    {
      id: 'lock-tinkercad',
      key: 'tinkercad-profile',
      label: 'Tinkercad Chrome Profile (Độc quyền)',
      targetPathOrProfile: 'C:\\Users\\ADMIN\\.tinkercad-circuits-mcp\\profile',
      holderTool: 'unknown',
      writeMode: 'blocked',
      verificationStatus: 'unverified',
      evidenceRef: blank ? '' : 'Quy tắc từ BRIDGE.md mẫu; chưa kiểm tra tiến trình đang mở',
      conflictNote: 'Phải đóng và giải phóng client trước khi chuyển giữa Codex và Antigravity.',
    },
    {
      id: 'lock-cli',
      key: 'cross-cli-readonly',
      label: 'Cross-CLI Read-Only Mặc định',
      targetPathOrProfile: 'codex exec / agy -p (Official unmodified binaries)',
      holderTool: 'none',
      writeMode: 'read-only',
      verificationStatus: 'unverified',
      evidenceRef: blank ? '' : 'Kế thừa từ tài liệu BRIDGE.md mẫu — cần xác minh trực tiếp trên máy cục bộ',
      conflictNote: 'Chỉ chuyển sang quyền ghi khi người dùng phê duyệt rõ phạm vi.',
    },
  ];
}

function createDefaultQuotas(): QuotaEntry[] {
  return [
    {
      tool: 'chatgpt',
      planNote: 'Theo BRIDGE.md: ChatGPT Chat dùng cho framing, spec, Review 2',
      usageLevel: 'unknown',
      verificationStatus: 'unverified',
      lastCheckedAt: '',
      policyNote: 'Chưa có số liệu hạn mức phiên hiện tại.',
    },
    {
      tool: 'antigravity',
      planNote: 'Theo agent.B3: hỏi trước khi chạy thử nghiệm tốn quota/credit lớn',
      usageLevel: 'unknown',
      verificationStatus: 'unverified',
      lastCheckedAt: '',
      policyNote: 'Chưa có số liệu hạn mức phiên hiện tại.',
    },
    {
      tool: 'codex',
      planNote: 'Codex CLI — gọi chéo mặc định read-only',
      usageLevel: 'unknown',
      verificationStatus: 'unverified',
      lastCheckedAt: '',
      policyNote: 'Chưa kiểm tra hạn mức gói hiện tại trên máy.',
    },
  ];
}

function createStages(blank = false): LifecycleStage[] {
  return [
    {
      id: 'intake',
      label: '1. Tiếp nhận',
      ownerTool: 'chatgpt',
      permission: 'read-only',
      status: blank ? 'not_started' : 'in_progress',
      gateCondition: 'Chốt phạm vi, repo đích và mục tiêu rõ ràng',
      evidenceRef: blank ? '' : 'Khung khởi tạo theo BRIDGE.md mẫu (chưa kiểm chứng runtime)',
      verificationStatus: blank ? 'missing' : 'unverified',
      missingNote: 'Thiếu đường dẫn repo đích và tiêu chí nghiệm thu cụ thể của nhiệm vụ.',
    },
    {
      id: 'spec',
      label: '2. Lập spec',
      ownerTool: 'chatgpt',
      permission: 'read-only',
      status: 'not_started',
      gateCondition: 'Có Handoff Packet hoặc spec được người dùng duyệt',
      evidenceRef: '',
      verificationStatus: 'missing',
      missingNote: 'Chưa có file handoffs/YYYY-MM-DD-<topic>.md hoặc spec đã duyệt.',
    },
    {
      id: 'execution',
      label: '3. Thực thi',
      ownerTool: 'antigravity',
      permission: 'read-only',
      status: 'not_started',
      gateCondition: 'Cấp Single-writer Git + hoàn thành thay đổi & test nội bộ',
      evidenceRef: '',
      verificationStatus: 'missing',
      missingNote: 'Chưa cấp quyền Single-writer Git và chưa có bằng chứng build/test.',
    },
    {
      id: 'review2',
      label: '4. Review 2',
      ownerTool: 'codex',
      permission: 'read-only',
      status: 'not_started',
      gateCondition: 'Đánh giá chéo độc lập (codex exec read-only hoặc ChatGPT) đạt GO',
      evidenceRef: '',
      verificationStatus: 'missing',
      missingNote: 'Chưa có Review Packet (verdict GO/REVISE/NO-GO).',
    },
    {
      id: 'acceptance',
      label: '5. Nghiệm thu',
      ownerTool: 'human',
      permission: 'read-only',
      status: 'not_started',
      gateCondition: 'Không còn dữ liệu thiếu/chưa kiểm chứng; người dùng ký duyệt & lưu Handover',
      evidenceRef: '',
      verificationStatus: 'missing',
      missingNote: 'Chưa đủ điều kiện nghiệm thu.',
    },
  ];
}

export function createBlankTask(title = 'Nhiệm vụ phối hợp mới'): CoordinationTask {
  const ts = nowIso();
  const shortId = Math.random().toString(36).slice(2, 6).toUpperCase();
  return {
    id: `task-${Date.now()}-${shortId}`,
    code: `TASK-${shortId}`,
    title,
    goal: '',
    repoOrScope: '',
    repoStatus: 'missing',
    currentStage: 'intake',
    createdAt: ts,
    updatedAt: ts,
    stages: createStages(true),
    dependencies: [],
    evidenceItems: [],
    locks: createDefaultLocks(true),
    quotas: createDefaultQuotas(),
    truthSources: createDefaultTruthSources(true),
    impactAssessments: [],
    handovers: [],
    auditLog: [
      {
        id: `audit-${Date.now()}-${shortId}`,
        timestamp: ts,
        kind: 'config_change',
        actor: 'human',
        summary: `Khởi tạo nhiệm vụ trắng "${title}"`,
        rationale: 'Mọi khóa tài nguyên, quota và bằng chứng đều bắt đầu ở trạng thái Thiếu dữ liệu / Chưa kiểm chứng.',
      },
    ],
  };
}

export function createSeedState(): AppState {
  const ts = nowIso();
  const seedTask: CoordinationTask = {
    id: 'task-framework-001',
    code: 'TASK-001',
    title: 'Khung theo dõi nhiệm vụ phối hợp chuẩn BRIDGE.md',
    goal: 'Theo dõi một nhiệm vụ phối hợp ChatGPT → Antigravity → Codex từ Tiếp nhận đến Nghiệm thu, tách bạch dữ kiện đã xác minh với phần thiếu dữ liệu.',
    repoOrScope: '',
    repoStatus: 'missing',
    currentStage: 'intake',
    createdAt: ts,
    updatedAt: ts,
    stages: createStages(false),
    dependencies: [
      {
        id: 'dep-1',
        label: 'Xác định repo đích & nhánh làm việc (hoặc git worktree riêng)',
        waitingOn: 'Người dùng cung cấp đường dẫn repo Windows',
        status: 'open',
        verificationStatus: 'missing',
      },
      {
        id: 'dep-2',
        label: 'Kiểm tra xung đột Chrome Default / Tinkercad profile trước khi chạy tác vụ trình duyệt',
        waitingOn: 'Xác nhận không có phiên AI khác đang mở profile',
        status: 'open',
        verificationStatus: 'unverified',
      },
    ],
    evidenceItems: [
      {
        id: 'ev-1',
        title: 'Phân vai mặc định ChatGPT / Antigravity / Codex',
        detail: 'Kế thừa từ tài liệu BRIDGE.md mẫu — cần xác minh trực tiếp trên máy cục bộ trước khi nghiệm thu.',
        status: 'unverified',
        sourceRef: 'C:\\Users\\ADMIN\\.ai-bridge\\BRIDGE.md (§2, chưa đọc runtime)',
        verifiedAt: '',
        ownerTool: 'human',
      },
      {
        id: 'ev-2',
        title: 'Khóa an toàn cross-CLI & single-writer',
        detail: 'Kế thừa từ tài liệu BRIDGE.md mẫu — chỉ dùng CLI chính thức, mặc định read-only; cần xác minh trên máy cục bộ.',
        status: 'unverified',
        sourceRef: 'C:\\Users\\ADMIN\\.ai-bridge\\BRIDGE.md (§3, chưa đọc runtime)',
        verifiedAt: '',
        ownerTool: 'human',
      },
      {
        id: 'ev-3',
        title: 'Ước lượng phạm vi công việc phù hợp quy trình đa bước',
        detail: 'Giả định nhiệm vụ cần ≥ 3 bước hoặc Review 2 độc lập nên đi qua đầy đủ 5 chặng thay vì làm 1 lượt.',
        status: 'assumption',
        sourceRef: 'Suy luận từ khung MVP',
        verifiedAt: '',
        ownerTool: 'chatgpt',
      },
      {
        id: 'ev-4',
        title: 'Đường dẫn repo đích, commit gốc & tiêu chí test',
        detail: 'Chưa có đường dẫn repo cụ thể trên Windows, hash commit gốc và lệnh kiểm thử cần đạt.',
        status: 'missing',
        sourceRef: '',
        verifiedAt: '',
        ownerTool: 'human',
      },
      {
        id: 'ev-5',
        title: 'Trạng thái quota thực tế & tiến trình Chrome/Codex đang chạy',
        detail: 'Chưa kiểm chứng trực tiếp hạn mức còn lại của 3 công cụ và xem profile Chrome Default có đang bị giữ bởi phiên khác không.',
        status: 'unverified',
        sourceRef: '',
        verifiedAt: '',
        ownerTool: 'antigravity',
      },
    ],
    locks: createDefaultLocks(false),
    quotas: createDefaultQuotas(),
    truthSources: createDefaultTruthSources(false),
    impactAssessments: [],
    handovers: [],
    auditLog: [
      {
        id: `audit-seed-${Date.now()}-${++seedAuditSeq}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: ts,
        kind: 'config_change',
        actor: 'human',
        summary: 'Nạp bản khung tối thiểu (mọi ràng buộc mẫu đều ở trạng thái Chưa kiểm chứng / Thiếu dữ liệu cho tới khi xác minh thực tế)',
        afterValue: 'Chặng hiện tại: 1. Tiếp nhận · Read-only mặc định',
        rationale: 'Khởi tạo nhiệm vụ khung mà không tự gắn nhãn Đã xác minh cho dữ liệu chưa kiểm chứng runtime.',
      },
    ],
  };

  return {
    schemaVersion: 1,
    revision: 1,
    theme: 'light',
    activeTaskId: seedTask.id,
    tasks: [seedTask],
    preservedAuditLog: [],
    preservedHandovers: [],
  };
}
