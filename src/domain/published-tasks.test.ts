// Contract taches-v1 (Norma 2.4): the rows Keystone publishes from « My tasks » and « My approvals » (pure part).
import { describe, expect, it } from 'vitest';
import type { ApprovalItem } from '@/domain/approvals';
import { approvalDraft, approvalTaskId, delegatedDrafts, taskDraft, taskPublished, uniqueDrafts } from './published-tasks';

const task = { number: 'T-2314', title: 'Fatigue check', status: 'doing' as const, priority: 'high' as const, dueDate: '2026-10-02', assigneePersonId: 'p1', projectCode: 'HLT-026', projectConfidential: false, updatedAt: '2026-09-20T08:00:00.000Z' };
const item = (x: Partial<ApprovalItem>): ApprovalItem => ({ kind: 'po', id: 'PO-1082', title: 'Supplier · 9 k€', sub: '', who: '', when: '', whenIso: null, href: '/projects/HLT-026/orders?po=PO-1082', decision: { mode: 'purchase-order', projectCode: 'HLT-026', number: 'PO-1082' }, ...x });

describe('published tasks (contract taches-v1)', () => {
  it('a task: its state, moves, priority, due date and link', () => {
    expect(taskDraft(task)).toMatchObject({
      taskId: 'task:T-2314', nature: 'tache', type: 'task', state: 'en_cours', priority: 'haute', dueOn: '2026-10-02',
      actions: ['ouvrir', 'commenter', 'suspendre', 'terminer'], path: '/my/tasks/T-2314', sensitive: false,
    });
    expect(taskDraft({ ...task, status: 'review', priority: 'med' })).toMatchObject({ state: 'en_attente', priority: 'normale' });
    expect(taskDraft({ ...task, projectConfidential: true }).sensitive).toBe(true);
  });

  it('a done task stays 30 days', () => {
    expect(taskPublished({ status: 'done', updatedAt: '2026-09-01T10:00:00Z' }, '2026-09-25')).toBe(true);
    expect(taskPublished({ status: 'done', updatedAt: '2026-08-20T10:00:00Z' }, '2026-09-25')).toBe(false);
    expect(taskPublished({ status: 'todo', updatedAt: '2020-01-01T00:00:00Z' }, '2026-09-25')).toBe(true);
  });

  it('an approval: identifier with project and step, French label, decision actions', () => {
    expect(approvalTaskId(item({}), 'HLT-026')).toBe('po:PO-1082');
    expect(approvalTaskId(item({ kind: 'cr', id: 'CR-008', decision: { mode: 'change-request', projectCode: 'HLT-026', number: 'CR-008', step: 'pm' } }), 'HLT-026')).toBe('cr:HLT-026:CR-008:pm');
    const d = approvalDraft(item({}), { recipientPersonId: 'p2', projectCode: 'HLT-026', confidentialProjects: new Set(['FTU-052']) });
    expect(d).toMatchObject({ nature: 'approbation', type: 'po', typeLabelEn: 'Purchase order', projectCode: 'HLT-026', actions: ['ouvrir', 'approuver', 'refuser'], sensitive: false });
    expect(d.typeLabel).not.toBe('Purchase order');
    const doc = approvalDraft(item({ kind: 'doc', id: 'RPT-HLT-014', title: 'Secret title', decision: null, href: null }), { recipientPersonId: 'p2', projectCode: null, confidentialProjects: new Set() });
    expect(doc.title).not.toContain('Secret');
    expect(doc).toMatchObject({ actions: ['ouvrir'], path: '/my/approvals?filter=doc' });
    expect(approvalDraft(item({ decision: { mode: 'purchase-order', projectCode: 'FTU-052', number: 'PO-1' } }), { recipientPersonId: 'p2', projectCode: 'FTU-052', confidentialProjects: new Set(['FTU-052']) }).sensitive).toBe(true);
  });

  it('R-051: the approver’s approvals copied to the substitute, unless already theirs; one row per task and recipient', () => {
    const a = approvalDraft(item({}), { recipientPersonId: 'p2', projectCode: 'HLT-026', confidentialProjects: new Set() });
    const b = approvalDraft(item({ id: 'PO-2' }), { recipientPersonId: 'p2', projectCode: 'HLT-026', confidentialProjects: new Set() });
    const copied = delegatedDrafts([a, b, taskDraft(task)], 'p3', new Set(['po:PO-2']));
    expect(copied.map((r) => [r.taskId, r.recipientPersonId, r.onBehalfOfPersonId])).toEqual([['po:PO-1082', 'p3', 'p2']]);
    expect(uniqueDrafts([a, a, ...copied])).toHaveLength(2);
  });
});
