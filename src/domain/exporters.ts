import { projectTaskToHandoverFields } from './handover';
import { TOOL_LABELS } from './seed';
import type { AppState, CoordinationTask, HandoverSnapshot } from './types';

export function exportStateJson(state: AppState): string {
  return JSON.stringify(state, null, 2);
}

function formatList(items: string[], emptyLabel: string): string {
  return items.length > 0 ? items.map((item) => `- ${item}`).join('\n') : `- ${emptyLabel}`;
}

export function exportHandoverMarkdown(
  task: CoordinationTask,
  snapshot?: HandoverSnapshot,
  allTasks?: CoordinationTask[],
): string {
  if (snapshot) {
    return [
      '---',
      `id: ${snapshot.id}`,
      `task_code: ${snapshot.taskCode || task.code}`,
      `from: ${TOOL_LABELS[snapshot.fromTool]}`,
      `to: ${TOOL_LABELS[snapshot.toTool]}`,
      `repo_or_scope: ${snapshot.repoOrScope || 'THIẾU_DỮ_LIỆU'}`,
      `stage: ${snapshot.stage}`,
      `created_at: ${snapshot.createdAt}`,
      '---',
      '',
      `# Handover: ${snapshot.taskTitle || task.title}`,
      '',
      '## Dữ kiện đã xác minh (Verified Facts)',
      formatList(snapshot.verifiedFacts, 'Chưa có dữ kiện nào được xác minh kèm bằng chứng.'),
      '',
      '## Quyết định đã phê duyệt (Approved Decisions)',
      formatList(snapshot.approvedDecisions, 'Chưa có quyết định nào được phê duyệt.'),
      '',
      '## Giả định đang mở (Open Assumptions)',
      formatList(snapshot.openAssumptions, 'Không có giả định mở.'),
      '',
      '## Thông tin còn thiếu (Missing Data)',
      formatList(snapshot.missingItems, 'Không còn thông tin thiếu.'),
      '',
      '## Vùng đã kiểm tra (Inspected Areas)',
      formatList(snapshot.inspectedAreas, 'Chưa ghi nhận vùng đã kiểm tra.'),
      '',
      '## Vùng chưa kiểm chứng (Unverified Areas)',
      formatList(snapshot.unverifiedAreas, 'Không có vùng chưa kiểm chứng.'),
      '',
      '## Việc chưa hoàn thành (Unfinished Items)',
      formatList(snapshot.unfinishedItems, 'Không có việc chưa hoàn thành.'),
      '',
      '## Rủi ro & Khóa tài nguyên Windows',
      formatList(snapshot.risks, 'Chưa ghi nhận rủi ro.'),
      '',
      '## Trạng thái hiện tại & Bước tiếp theo',
      `- Trạng thái: ${snapshot.currentState}`,
      formatList(snapshot.nextSteps, 'Chưa xác định bước tiếp theo.'),
    ].join('\n');
  }

  const projected = projectTaskToHandoverFields(task, allTasks);

  return [
    '---',
    `id: ${task.code}`,
    'from: Antigravity',
    'to: ChatGPT',
    `repo_or_scope: ${task.repoOrScope || 'THIẾU_DỮ_LIỆU'}`,
    `stage: ${task.currentStage}`,
    '---',
    '',
    `# Handover: ${task.title}`,
    '',
    '## Dữ kiện đã xác minh (Verified Facts)',
    formatList(projected.verifiedFacts, 'Chưa có dữ kiện nào được xác minh kèm bằng chứng.'),
    '',
    '## Quyết định đã phê duyệt (Approved Decisions)',
    formatList(projected.approvedDecisions, 'Chưa có quyết định nào được phê duyệt.'),
    '',
    '## Giả định đang mở (Open Assumptions)',
    formatList(projected.openAssumptions, 'Không có giả định mở.'),
    '',
    '## Thông tin còn thiếu (Missing Data)',
    formatList(projected.missingItems, 'Không còn thông tin thiếu.'),
    '',
    '## Vùng đã kiểm tra (Inspected Areas)',
    formatList(projected.inspectedAreas, 'Chưa ghi nhận vùng đã kiểm tra.'),
    '',
    '## Vùng chưa kiểm chứng (Unverified Areas)',
    formatList(projected.unverifiedAreas, 'Không có vùng chưa kiểm chứng.'),
    '',
    '## Việc chưa hoàn thành (Unfinished Items)',
    formatList(projected.unfinishedItems, 'Không có việc chưa hoàn thành.'),
    '',
    '## Rủi ro & Khóa tài nguyên Windows',
    formatList(projected.risks, 'Chưa ghi nhận rủi ro.'),
    '',
    '## Trạng thái hiện tại',
    '- Xuất trực tiếp từ bảng điều phối hiện hành.',
  ].join('\n');
}
