// Audit of 1 Dec 2026: the Codex connector calls only what Codex offers — POST /api/documents for a document Keystone generated
// (Codex docs/api.md, CX-03), and its views for the state of the documents (views.ts). The demo's three shipping documents
// (L9-X3) wait in the outbox; with CODEX_API_URL, a proof and a department they are deposited, signed, once each.
import { createHmac } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { getDb, setDb } from '@/server/db/client';
import { openDatabase } from '@/server/db/open';
import { codexDocumentOutbox, documents } from '@/server/db/schema';
import { resetCodexViews } from '@/test/codex-views';
import { redeliverCodexOutbox } from './connector';
import { codexSignature, depositMetaOf } from './deposit';
import { insertCodexEntry } from './outbox';

const TOKEN = 't'.repeat(40);
const SECRET = 's'.repeat(40);

type Sent = { url: string; headers: Record<string, string>; body: Uint8Array };

const stubCodex = (answer: (n: number) => Response) => {
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    sent.push({ url: String(url), headers: init.headers as Record<string, string>, body: init.body as Uint8Array });
    return answer(sent.length);
  }));
  return sent;
};

beforeAll(async () => {
  const db = await openDatabase();
  setDb(db);
  await resetCodexViews(db);
  await db.execute(sql`UPDATE persons SET matricule = 'EMP-0901' WHERE full_name = 'Camille Verdier'`);
}, 60_000);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('deposit (POST /api/documents)', () => {
  it('meta: the record, its project, the owner by matricule and the file’s SHA-256', () => {
    expect(depositMetaOf({ sourceRef: 'keystone:document/SHP-HLT-040/A', title: 'CMR', typeCode: 'SHP', department: 'PRJ', ownerMatricule: 'EMP-0901', projectCode: 'HLT-026' }, 'ab'))
      .toEqual({ sourceRef: 'keystone:document/SHP-HLT-040/A', title: 'CMR', typeCode: 'SHP', department: 'PRJ', ownerMatricule: 'EMP-0901', attachment: 'project', projectCode: 'HLT-026', sha256: 'ab' });
    expect(codexSignature('k', 10, new TextEncoder().encode('x'))).toBe(`v1=${createHmac('sha256', 'k').update('10.x').digest('hex')}`);
  });

  it('without a proof or a department nothing is sent; approvals and circuit starts are never sent (no endpoint in Codex)', async () => {
    vi.stubEnv('CODEX_API_URL', 'http://codex.test');
    const sent = stubCodex(() => Response.json({}, { status: 500 }));
    expect(await redeliverCodexOutbox()).toMatchObject({ mode: 'http', delivered: 0, failed: 0, pending: 3 });
    vi.stubEnv('CODEX_DOCUMENTS_TOKEN', TOKEN);
    expect(await redeliverCodexOutbox()).toMatchObject({ delivered: 0, pending: 3 });
    const db = await getDb();
    const [d] = await db.select().from(documents).where(eq(documents.number, 'PID-HLT-026'));
    await insertCodexEntry(db, {
      documentId: d.id, documentNumber: d.number, revision: d.currentRevision, kind: 'approval', stepPosition: 1, decision: 'approved', actorName: 'Marie Lefebvre',
      actorPersonId: null, actorRole: 'director', recordedAt: new Date(),
    });
    vi.stubEnv('CODEX_DEPARTMENT', 'prj');
    vi.stubEnv('CODEX_DOCUMENTS_SECRET', SECRET);
    // Codex answers 201 to the first deposit, then refuses the second, then replays the third.
    const out = stubCodex((n) => n === 2
      ? Response.json({ error: 'validation', issues: [{ field: 'typeCode', message: 'unknown type' }] }, { status: 400 })
      : Response.json({ id: `SHP-PRJ-000${n}`, href: `/documents/SHP-PRJ-000${n}`, ...(n === 3 ? { replayed: true } : { revision: 'A' }) }, { status: n === 3 ? 200 : 201 }));
    expect(sent).toEqual([]);
    expect(await redeliverCodexOutbox()).toEqual({ mode: 'http', delivered: 2, failed: 1, pending: 2 });
    expect(out.map((x) => x.url)).toEqual(Array(3).fill('http://codex.test/api/documents'));
    const first = out[0];
    expect(first.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(first.headers['x-codex-signature']).toBe(codexSignature(SECRET, Number(first.headers['x-codex-timestamp']), first.body));
    const text = new TextDecoder().decode(first.body);
    expect(text).toContain('"sourceRef":"keystone:document/SHP-HLT-040/A"');
    expect(text).toContain('"ownerMatricule":"EMP-0901","attachment":"project","projectCode":"HLT-026"');
    expect(text).toContain('"department":"PRJ"');
    // The record is tied to Codex's document; the refusal is kept on its entry.
    const rows = await db.select({ number: documents.number, codexId: documents.codexId, codexUrl: documents.codexUrl }).from(documents).where(eq(documents.typeCode, 'SHP'));
    expect(rows.sort((a, b) => a.number.localeCompare(b.number))).toEqual([
      { number: 'SHP-HLT-040', codexId: 'SHP-PRJ-0001', codexUrl: 'http://localhost:3100/documents/SHP-PRJ-0001' },
      { number: 'SHP-HLT-041', codexId: null, codexUrl: null },
      { number: 'SHP-HLT-042', codexId: 'SHP-PRJ-0003', codexUrl: 'http://localhost:3100/documents/SHP-PRJ-0003' },
    ]);
    const failed = await db.select().from(codexDocumentOutbox).where(eq(codexDocumentOutbox.documentNumber, 'SHP-HLT-041'));
    expect([failed[0].syncStatus, failed[0].lastError]).toEqual(['failed', 'Codex POST /api/documents → 400: typeCode: unknown type']);
    // The approval entry stays pending; nothing else goes to Codex but the retried deposit.
    const again = stubCodex(() => Response.json({ id: 'SHP-PRJ-0002', href: '/documents/SHP-PRJ-0002' }, { status: 201 }));
    expect(await redeliverCodexOutbox()).toEqual({ mode: 'http', delivered: 1, failed: 0, pending: 1 });
    expect(again).toHaveLength(1);
  });
});
