// Documents Server Functions changed by Delivery 8 (R-033, R-127; D-2 = a, A-15 = a), for every persona, against an in-memory
// database: downloads give the Codex hand-off (a link to the record for the internal team, none for the client; nothing
// written), "Sync now" stays the director's, and with Codex connected the deposit hand-off is refused with an "Open Codex"
// link. Malformed input and unknown records are refused. Session and project context are mocked as in actions.test.ts.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const viewer = { name: 'Marie Lefebvre', short: 'M. Lefebvre', role: 'director', isMine: true };
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/session', async () => {
  const { makeT } = await import('@/i18n/translate');
  return { getI18n: async () => ({ lang: 'en', t: makeT('en') }) };
});
vi.mock('@/server/project-context', () => {
  return {
    getProjectContext: async (code: string) => ({
      project: { code },
      viewer: { name: viewer.name, short: viewer.short, role: viewer.role, organisation: null },
      canEdit: () => true,
      outside: false,
      isMine: viewer.isMine,
      access: { member: viewer.isMine },
    }),
  };
});

import { revalidatePath } from 'next/cache';
import { PERSONAS } from '@/config/personas';
import { getDb, setDb } from '@/server/db/client';
import { openDatabase } from '@/server/db/open';
import { getDocumentRecord, listVaultDocuments } from '@/server/dal/documents';
import { listAudit } from '@/server/dal/notifications';
import { dropCodexViews, resetCodexViews } from '@/test/codex-views';
import { depositInCodexAction, logDownloadAction, syncCodexAction } from './actions';
import { DOWNLOAD_IN_CODEX } from './i18n';

const as = (p: (typeof PERSONAS)[number], isMine = true) => Object.assign(viewer, { name: p.name, short: p.short, role: p.role, isMine });

beforeAll(async () => {
  setDb(await openDatabase());
}, 60_000);
beforeEach(() => vi.mocked(revalidatePath).mockClear());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('downloads: the Codex hand-off (D-2 = a, R-127)', () => {
  it.each(PERSONAS.map((p) => [p.role, p] as const))('%s', async (_role, p) => {
    as(p);
    const audit = (await listAudit({ projectCode: 'HLT-026' })).length;
    const shared = await logDownloadAction('HLT-026', 'PID-HLT-026', 'PDF');
    const internal = await logDownloadAction('HLT-026', 'LST-INS-026', 'Native');
    expect(shared).toEqual({ ok: true, toast: DOWNLOAD_IN_CODEX, link: { href: 'http://localhost:3100/documents/PID-HLT-026', label: 'Open Codex' } });
    expect(internal).toMatchObject({ ok: true, link: { href: expect.stringContaining('/documents/LST-INS-026'), label: 'Open Codex' } });
    // Nothing is written: no download log, no audit row, no revalidation.
    expect((await listAudit({ projectCode: 'HLT-026' })).length).toBe(audit);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('malformed input and unknown records are refused', async () => {
    as(PERSONAS[0]);
    expect(await logDownloadAction(42 as never, 'PID-HLT-026')).toEqual({ error: 'Invalid request' });
    expect(await logDownloadAction('', 'PID-HLT-026')).toEqual({ error: 'Invalid request' });
    expect(await logDownloadAction('NOPE-000', 'PID-HLT-026')).toEqual({ error: 'Unknown project' });
    expect(await logDownloadAction('HLT-026', 'PID-HLT-026', 'zip' as never)).toEqual({ error: 'Invalid request' });
    expect(await logDownloadAction('HLT-026', null as never)).toEqual({ error: 'Unknown document' });
    expect(await logDownloadAction('HLT-026', 'PID-HLT-999')).toEqual({ error: 'Unknown document' });
  });
});

describe('"Sync now" with Codex connected (R-033): the director only; the toast says what really happened', () => {
  it.each(PERSONAS.map((p) => [p.role, p] as const))('%s', async (_role, p) => {
    as(p);
    vi.stubEnv('CODEX_API_URL', 'http://codex.test');
    const fetch = vi.fn(async () => Response.json([]));
    vi.stubGlobal('fetch', fetch);
    await resetCodexViews(await getDb());
    const r = await syncCodexAction('HLT-026');
    if (p.role === 'director') {
      // Codex's documents are read in its views (audit of 1 Dec 2026). L9-X3: the demo's three shipping-document deposits wait
      // (no deposit credentials nor department configured here): nothing goes over HTTP.
      expect(r).toEqual({ ok: true, toast: expect.stringMatching(/^Codex sync · index up to date · \d+ records · 0 sent · 3 pending · 0 refreshed$/) });
      expect(fetch).not.toHaveBeenCalled();
    } else {
      expect(r).toEqual({ error: 'Only the portfolio director synchronises the Codex index' });
      expect(fetch).not.toHaveBeenCalled();
    }
  });

  it('Codex unreachable: refused toast, never "index up to date"', async () => {
    as(PERSONAS[0]);
    vi.stubEnv('CODEX_API_URL', 'http://codex.test');
    await dropCodexViews(await getDb());
    expect(await syncCodexAction('HLT-026')).toEqual({ error: 'Codex sync · index not read · 0 sent · 3 pending · 0 refreshed' });
    expect(await syncCodexAction(undefined as never)).toEqual({ error: 'Invalid request' });
  });
});

describe('deposit hand-off with Codex connected (A-15, R-033): refused with an "Open Codex" link, nothing created', () => {
  it.each(PERSONAS.map((p) => [p.role, p] as const))('%s', async (_role, p) => {
    as(p);
    vi.stubEnv('CODEX_API_URL', 'http://codex.test');
    const before = (await listVaultDocuments()).length;
    const r = await depositInCodexAction({ project: 'HLT-026', type: 'CER', title: 'Mill certificate' });
    const rev = await depositInCodexAction({ project: 'HLT-026', revisionOf: 'GA-HLT-026' });
    expect(r).toEqual({ error: 'Codex is connected — deposit the document in Codex', link: { href: 'http://localhost:3100/?project=HLT-026', label: 'Open Codex' } });
    expect(rev).toEqual({ error: 'Codex is connected — deposit the document in Codex', link: { href: 'http://localhost:3100/documents/GA-HLT-026', label: 'Open Codex' } });
    expect((await listVaultDocuments()).length).toBe(before);
    expect((await getDocumentRecord('GA-HLT-026'))!.status).not.toBe('draft');
  });

  it('malformed deposits are refused before the connector rule; without CODEX_API_URL the mock hand-off is unchanged', async () => {
    as(PERSONAS[0]);
    vi.stubEnv('CODEX_API_URL', 'http://codex.test');
    expect(await depositInCodexAction(null)).toMatchObject({ error: expect.any(String) });
    expect(await depositInCodexAction({ project: 'HLT-026', type: 'NOPE', title: 'x' })).toMatchObject({ error: expect.any(String) });
    vi.unstubAllEnvs();
    expect(await depositInCodexAction({ project: 'HLT-026', type: 'CER', title: 'Mill certificate' })).toMatchObject({ ok: true, created: true });
  });
});
