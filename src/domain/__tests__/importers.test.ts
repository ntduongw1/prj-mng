import { describe, expect, it } from 'vitest';
import { exportHandoverMarkdown } from '../exporters';
import { applyImportPreview, parseJsonImport, parseMarkdownImport } from '../importers';
import { createBlankTask, createSeedState } from '../seed';

describe('parseMarkdownImport & applyImportPreview (Findings #2, #8)', () => {
  it('does not classify Unverified Areas as verifiedFacts and preserves risks/criteria/actions', () => {
    const sample = `---
id: 2026-12-06-demo
from: ChatGPT
to: Antigravity
repo_or_scope: C:\\Repo\\Demo
---

## Goal & Scope
- Xây dựng module đồng bộ

## Unverified Areas
- Chưa kiểm chứng Chrome Default

## Risks
- Do not deploy before Review 2

## Acceptance Criteria
- Verdict phải là GO

## Requested Action
- Chạy vitest trước khi bàn giao
`;

    const res = parseMarkdownImport(sample);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.verifiedFacts).toEqual([]);
    expect(res.data.openAssumptions).toContain('Chưa kiểm chứng Chrome Default');
    expect(res.data.risks).toContain('Do not deploy before Review 2');
    expect(res.data.acceptanceCriteria).toContain('Verdict phải là GO');
    expect(res.data.requestedActions).toContain('Chạy vitest trước khi bàn giao');

    const seed = createSeedState();
    const applied = applyImportPreview(seed.tasks[0], res.data, 'Approved import');
    expect(applied.evidenceItems.some((e) => e.title.includes('Do not deploy'))).toBe(true);
    expect(applied.evidenceItems.some((e) => e.title.includes('Verdict phải là GO'))).toBe(true);
    expect(applied.dependencies.some((d) => d.label.includes('Chạy vitest'))).toBe(true);
  });

  it('returns error Result for empty markdown, invalid JSON, and non-primitive schemaVersion', () => {
    expect(parseMarkdownImport('   ').ok).toBe(false);
    expect(parseJsonImport('{bad json').ok).toBe(false);
    expect(parseJsonImport('{"tasks":[null]}').ok).toBe(false);
    expect(parseJsonImport('{"schemaVersion":{"toString":null}}').ok).toBe(false);
  });

  it('strips exporter placeholder strings and THIẾU_DỮ_LIỆU on Markdown round-trip (R10)', () => {
    const blank = createBlankTask('Blank Roundtrip');
    const md = exportHandoverMarkdown(blank);
    const parsed = parseMarkdownImport(md);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.data.repoOrScope).toBeUndefined();
    expect(parsed.data.verifiedFacts).toEqual([]);
    expect(parsed.data.openAssumptions).not.toContain('Không có giả định mở.');
    expect(parsed.data.openAssumptions).not.toContain('Không có vùng chưa kiểm chứng.');
    expect(parsed.data.risks).not.toContain('Chưa ghi nhận rủi ro.');
    expect(parsed.data.requestedActions).toEqual([]);
    expect(parsed.data.missingFields).toContain('Đường dẫn repo / phạm vi (repo_or_scope)');
    expect(parsed.data.missingFields).toContain('Dữ kiện đã xác minh (Verified Facts)');
  });
});
