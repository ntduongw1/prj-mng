import type {
  AppState,
  AuditEvent,
  CoordinationTask,
  EvidenceItem,
  ImportPreview,
  Result,
  TaskDependency,
  ToolId,
} from './types';
import { validateAppState, validateCoordinationTask } from './validation';

function normalizeTool(raw: string | undefined): ToolId | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  if (v.includes('chatgpt')) return 'chatgpt';
  if (v.includes('antigravity') || v.includes('gemini')) return 'antigravity';
  if (v.includes('codex')) return 'codex';
  if (v.includes('human') || v.includes('người')) return 'human';
  return undefined;
}

const EMPTY_MARKDOWN_PLACEHOLDERS: ReadonlySet<string> = new Set([
  '...',
  'chưa có dữ kiện nào được xác minh kèm bằng chứng.',
  'chưa có quyết định nào được phê duyệt.',
  'không có giả định mở.',
  'không còn thông tin thiếu.',
  'chưa ghi nhận vùng đã kiểm tra.',
  'không có vùng chưa kiểm chứng.',
  'không có việc chưa hoàn thành.',
  'chưa ghi nhận rủi ro.',
  'chưa xác định bước tiếp theo.',
]);

function extractBullets(sectionBody: string): string[] {
  return sectionBody
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+/.test(line))
    .map((line) => line.replace(/^[-*]\s+/, '').trim())
    .filter((line) => line.length > 0 && !EMPTY_MARKDOWN_PLACEHOLDERS.has(line.toLowerCase()));
}

export function parseMarkdownImport(raw: string): Result<ImportPreview> {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Nội dung Markdown đang trống.' };
  }

  const frontmatter: Record<string, string> = {};
  let body = trimmed;

  const fmMatch = trimmed.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (fmMatch) {
    for (const line of fmMatch[1].split(/\r?\n/)) {
      const colonIdx = line.indexOf(':');
      if (colonIdx > 0) {
        const key = line.slice(0, colonIdx).trim().toLowerCase();
        const val = line.slice(colonIdx + 1).trim();
        frontmatter[key] = val;
      }
    }
    body = fmMatch[2];
  }

  const sections: Record<string, string> = {};
  const headingRegex = /^##+\s+(.+)$/gm;
  const matches = [...body.matchAll(headingRegex)];
  for (let i = 0; i < matches.length; i += 1) {
    const heading = matches[i][1].trim().toLowerCase();
    const start = (matches[i].index ?? 0) + matches[i][0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? body.length) : body.length;
    const chunk = body.slice(start, end).trim();
    sections[heading] = sections[heading] ? `${sections[heading]}\n${chunk}` : chunk;
  }

  const findBulletsByKeywords = (
    keywords: string[],
    excludeKeywords: string[] = [],
  ): string[] => {
    const collected: string[] = [];
    for (const [heading, content] of Object.entries(sections)) {
      const hasExcluded = excludeKeywords.some((ex) => heading.includes(ex));
      if (hasExcluded) continue;
      if (keywords.some((kw) => heading.includes(kw))) {
        collected.push(...extractBullets(content));
      }
    }
    return collected;
  };

  const goalLines = findBulletsByKeywords(['goal', 'scope', 'mục tiêu', 'phạm vi']);
  const verifiedFacts = findBulletsByKeywords(
    ['verified', 'approved', 'đã xác minh', 'quyết định'],
    ['unverified', 'chưa kiểm chứng'],
  );
  const openAssumptions = findBulletsByKeywords([
    'assumption',
    'giả định',
    'chưa kiểm chứng',
    'unverified',
  ]);
  const risks = findBulletsByKeywords(['risk', 'rủi ro', 'cảnh báo']);
  const acceptanceCriteria = findBulletsByKeywords(['acceptance', 'nghiệm thu', 'tiêu chí']);
  const requestedActions = findBulletsByKeywords([
    'requested action',
    'next step',
    'bước tiếp',
    'yêu cầu',
  ]);

  const fromTool = normalizeTool(frontmatter.from || frontmatter.reviewer);
  const toTool = normalizeTool(frontmatter.to);
  const rawRepo = (frontmatter.repo_or_scope || frontmatter.target || '').trim();
  const repoOrScope = rawRepo.toUpperCase() === 'THIẾU_DỮ_LIỆU' ? '' : rawRepo;
  const title = frontmatter.id || 'Bản nhập trạng thái Markdown';

  const missingFields: string[] = [];
  if (!fromTool) missingFields.push('Công cụ gửi (from / reviewer)');
  if (!repoOrScope) missingFields.push('Đường dẫn repo / phạm vi (repo_or_scope)');
  if (goalLines.length === 0) missingFields.push('Mục tiêu & Phạm vi (Goal & Scope)');
  if (verifiedFacts.length === 0) missingFields.push('Dữ kiện đã xác minh (Verified Facts)');
  if (acceptanceCriteria.length === 0) missingFields.push('Tiêu chí nghiệm thu (Acceptance Criteria)');

  const warnings: string[] = [];
  if (openAssumptions.length > 0) {
    warnings.push(
      `Có ${openAssumptions.length} mục giả định / chưa kiểm chứng cần xác minh trước khi nghiệm thu.`,
    );
  }
  if (!fmMatch) {
    warnings.push(
      'Không tìm thấy frontmatter chuẩn BRIDGE.md (--- ... ---); đã bóc tách theo tiêu đề Markdown.',
    );
  }

  return {
    ok: true,
    data: {
      format: 'markdown',
      title,
      fromTool,
      toTool,
      repoOrScope: repoOrScope || undefined,
      goalLines,
      verifiedFacts,
      openAssumptions,
      risks,
      acceptanceCriteria,
      requestedActions,
      missingFields,
      warnings,
    },
  };
}

export function parseJsonImport(raw: string): Result<ImportPreview> {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Nội dung JSON đang trống.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      ok: false,
      error: `JSON không hợp lệ: ${err instanceof Error ? err.message : 'lỗi cú pháp'}`,
    };
  }

  try {
    const appRes = validateAppState(parsed);
    let task: CoordinationTask | undefined;
    let validatedPayload: AppState | CoordinationTask | undefined;

    if (appRes.ok) {
      task =
        appRes.data.tasks.find((t) => t.id === appRes.data.activeTaskId) ??
        appRes.data.tasks[0];
      validatedPayload = appRes.data;
    } else {
      const taskRes = validateCoordinationTask(parsed);
      if (!taskRes.ok) {
        return {
          ok: false,
          error: `JSON không khớp schema hợp lệ (${appRes.error} | ${taskRes.error}).`,
        };
      }
      task = taskRes.data;
      validatedPayload = taskRes.data;
    }

    const missingFields: string[] = [];
    if (!task.repoOrScope.trim()) missingFields.push('Đường dẫn repo / phạm vi đích');
    if (!task.goal.trim()) missingFields.push('Mục tiêu nhiệm vụ');
    if (task.evidenceItems.filter((e) => e.status === 'verified').length === 0) {
      missingFields.push('Dữ kiện đã xác minh');
    }

    return {
      ok: true,
      data: {
        format: 'json',
        title: task.title || task.code || 'Snapshot JSON',
        repoOrScope: task.repoOrScope || undefined,
        goalLines: task.goal ? [task.goal] : [],
        verifiedFacts: task.evidenceItems
          .filter((e) => e.status === 'verified')
          .map((e) => e.title),
        openAssumptions: task.evidenceItems
          .filter((e) => e.status !== 'verified')
          .map((e) => `[${e.status}] ${e.title}`),
        risks: task.locks
          .filter((l) => l.verificationStatus !== 'verified')
          .map((l) => `${l.label}: ${l.conflictNote}`),
        acceptanceCriteria: task.stages.map((s) => `${s.label}: ${s.gateCondition}`),
        requestedActions: [],
        missingFields,
        warnings: [
          'Xác nhận áp dụng sẽ cập nhật trạng thái làm việc và bảo toàn toàn bộ lịch sử audit/handover cũ theo cơ chế append-only.',
        ],
        rawSnapshot: validatedPayload,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: `Không thể phân tích snapshot JSON: ${
        err instanceof Error ? err.message : 'lỗi không xác định'
      }`,
    };
  }
}

export function applyImportPreview(
  task: CoordinationTask,
  preview: ImportPreview,
  approvalNote: string,
): CoordinationTask {
  const ts = new Date().toISOString();
  const nextEvidence: EvidenceItem[] = [...task.evidenceItems];
  const nextDependencies: TaskDependency[] = [...task.dependencies];

  const pushUniqueEvidence = (title: string, status: EvidenceItem['status'], detail: string, ownerTool: ToolId) => {
    if (nextEvidence.some((e) => e.title === title)) return;
    nextEvidence.push({
      id: `ev-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      detail,
      status,
      sourceRef: `Import: ${preview.title} (cần kiểm chứng lại trên máy cục bộ)`,
      verifiedAt: '',
      ownerTool,
    });
  };

  for (const fact of preview.verifiedFacts) {
    pushUniqueEvidence(
      fact,
      'unverified',
      `Nhập từ ${preview.title} (${preview.format.toUpperCase()})`,
      preview.fromTool ?? 'human',
    );
  }

  for (const assumption of preview.openAssumptions) {
    pushUniqueEvidence(
      assumption,
      'assumption',
      `Giả định nhập từ ${preview.title}`,
      preview.fromTool ?? 'chatgpt',
    );
  }

  for (const risk of preview.risks) {
    pushUniqueEvidence(
      `[Rủi ro] ${risk}`,
      'unverified',
      `Rủi ro nhập từ ${preview.title}`,
      preview.fromTool ?? 'human',
    );
  }

  for (const criterion of preview.acceptanceCriteria) {
    pushUniqueEvidence(
      `[Tiêu chí nghiệm thu] ${criterion}`,
      'unverified',
      `Tiêu chí nghiệm thu nhập từ ${preview.title}`,
      preview.fromTool ?? 'human',
    );
  }

  for (const action of preview.requestedActions) {
    if (!nextDependencies.some((d) => d.label === action)) {
      nextDependencies.push({
        id: `dep-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: action,
        waitingOn: `Yêu cầu từ ${preview.title}`,
        status: 'open',
        verificationStatus: 'unverified',
      });
    }
  }

  const auditEntry: AuditEvent = {
    id: `audit-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: ts,
    kind: 'import_applied',
    actor: 'human',
    summary: `Áp dụng bản nhập ${preview.format.toUpperCase()}: "${preview.title}"`,
    afterValue: `Trích xuất ${preview.verifiedFacts.length} dữ kiện, ${preview.openAssumptions.length} giả định, ${preview.risks.length} rủi ro, ${preview.acceptanceCriteria.length} tiêu chí, ${preview.requestedActions.length} yêu cầu (${preview.missingFields.length} trường còn thiếu)`,
    rationale: approvalNote.trim() || 'Người dùng xác nhận áp dụng từ bản xem trước.',
  };

  return {
    ...task,
    goal: preview.goalLines.length > 0 ? preview.goalLines.join(' ') : task.goal,
    repoOrScope: preview.repoOrScope ? preview.repoOrScope : task.repoOrScope,
    repoStatus: preview.repoOrScope ? 'unverified' : task.repoStatus,
    updatedAt: ts,
    evidenceItems: nextEvidence,
    dependencies: nextDependencies,
    auditLog: [...task.auditLog, auditEntry],
  };
}
