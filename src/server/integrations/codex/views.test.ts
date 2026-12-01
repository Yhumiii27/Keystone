// Audit of 1 Dec 2026: Codex's views (codex.pub_documents, pub_revisions_document, pub_validations) mapped to Keystone's index
// records — pure rules of views.ts.
import { describe, expect, it } from 'vitest';
import { codexIndexRecordsOf, codexStateOf, keystoneNumberOf, keystoneStatusOf } from './views';
import type { CodexIndexRecord } from './mirror';

const keys = { numbers: new Set(['PID-HLT-026', 'RPT-HLT-001']), byCodexId: new Map([['SHP-PRJ-0001', 'SHP-HLT-040']]) };

const docRow = (o: Record<string, unknown> = {}) => ({
  id: 'PID-HLT-026-0001', aliases: ['PID-HLT-026'], title: 'P&ID', attachment: 'project', project_code: 'HLT-026', type_code: 'PID', discipline: 'process',
  owner_name: 'P. Noguès', author_name: null, keywords: ['A1'], state: 'active', status: 'in_force', rev_in_force: 'C', rev_working: 'D',
  issued_at: '2026-01-10', created_at: '2025-11-02', modified_at: '2026-10-01', ...o,
});

describe('Codex views → Keystone index', () => {
  it('status: draft, in review / approved = release proposed, in force = released, obsolete or archived = obsolete', () => {
    expect([
      keystoneStatusOf('draft', 'active'), keystoneStatusOf('in_review', 'active'), keystoneStatusOf('approved', 'active'), keystoneStatusOf('in_force', 'active'),
      keystoneStatusOf('obsolete', 'obsolete'), keystoneStatusOf('archived', 'archived'), keystoneStatusOf('weird', 'active'),
    ]).toEqual(['draft', 'release_proposed', 'release_proposed', 'released', 'obsolete', 'obsolete', null]);
  });

  it('number: the record tied to the Codex id, else an alias Keystone holds, else Codex’s id', () => {
    expect(keystoneNumberOf({ id: 'SHP-PRJ-0001', aliases: [] }, keys)).toBe('SHP-HLT-040');
    expect(keystoneNumberOf({ id: 'PID-HLT-026-0001', aliases: ['OLD-1', 'PID-HLT-026'] }, keys)).toBe('PID-HLT-026');
    expect(keystoneNumberOf({ id: 'RPT-HLT-0099', aliases: ['OLD-2'] }, keys)).toBe('RPT-HLT-0099');
  });

  it('a released record: its revision in force, the latest circuit of that revision, the revision it superseded', () => {
    const [rec] = codexIndexRecordsOf({
      documents: [docRow()],
      revisions: [
        { doc_id: 'PID-HLT-026-0001', letter: 'B', created_at: '2025-12-01', superseded_at: '2026-01-10', working_versions: 2 },
        { doc_id: 'PID-HLT-026-0001', letter: 'C', created_at: '2026-01-02', in_force_at: '2026-01-10', working_versions: 3, last_version_author_name: 'P. Noguès' },
        { doc_id: 'PID-HLT-026-0001', letter: 'D', created_at: '2026-10-01', working_versions: 1 },
      ],
      validations: [
        { workflow_id: 'W1', doc_id: 'PID-HLT-026-0001', revision: 'C', created_at: '2026-01-03', idx: 0, assignee_name: 'P. Noguès', done_on: '2026-01-03' },
        { workflow_id: 'W2', doc_id: 'PID-HLT-026-0001', revision: 'C', created_at: '2026-01-05', idx: 1, assignee_name: 'G. Comte', done_on: '2026-01-09' },
        { workflow_id: 'W2', doc_id: 'PID-HLT-026-0001', revision: 'C', created_at: '2026-01-05', idx: 0, assignee_name: 'P. Noguès', done_on: '2026-01-05' },
        { workflow_id: 'W3', doc_id: 'PID-HLT-026-0001', revision: 'D', created_at: '2026-10-01', idx: 0, assignee_name: 'P. Noguès', done_on: null },
      ],
    }, keys) as CodexIndexRecord[];
    expect(rec).toMatchObject({
      id: 'PID-HLT-026-0001', number: 'PID-HLT-026', type: 'PID', project: 'HLT-026', status: 'released', service: 'process', author: 'P. Noguès', tags: ['A1'],
      revision: { letter: 'C', issuedOn: '2026-01-10', author: 'P. Noguès', workingVersions: 3 }, withdrawnRevision: 'B', withdrawnOn: '2026-01-10',
      approvals: [{ step: 0, signedOn: '2026-01-05' }, { step: 1, approver: 'G. Comte', signedOn: '2026-01-09', signedBy: 'G. Comte' }],
    });
    expect(rec.confidentiality).toBeUndefined();
    expect(codexStateOf(rec)).toMatchObject({ number: 'PID-HLT-026', revision: 'C', status: 'released', withdrawnRevision: 'B' });
  });

  it('a company document is QMS; a document with no readable revision is handed over for applyCodexIndex to drop; `since` keeps the days on or after the mark', () => {
    const rows = {
      documents: [
        docRow({ id: 'PRO-QUA-0002', aliases: [], attachment: 'none', project_code: null, type_code: 'PRO', status: 'draft', rev_in_force: null, rev_working: 'A', modified_at: '2026-10-02' }),
        docRow({ id: 'BAD-1', aliases: [], status: 'draft', rev_in_force: null, rev_working: 'A' }),
      ],
      revisions: [{ doc_id: 'PRO-QUA-0002', letter: 'A', created_at: '2026-09-30', working_versions: 1 }],
      validations: [],
    };
    const all = codexIndexRecordsOf(rows, keys);
    expect(all.map((r) => [r.number, (r as CodexIndexRecord).project ?? (r as { reason: string }).reason])).toEqual([['PRO-QUA-0002', 'QMS'], ['BAD-1', 'unreadable Codex document']]);
    expect(codexIndexRecordsOf(rows, keys, { since: new Date('2026-10-02T23:30:00Z') }).map((r) => r.number)).toEqual(['PRO-QUA-0002']);
    expect(codexIndexRecordsOf(rows, keys, { since: new Date('2026-10-03T00:10:00Z') })).toEqual([]);
  });
});
