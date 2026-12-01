import 'server-only';
// Approval connector to Codex (Delivery 7, R-124 / R-106; P-7b = a, D-1b = a, P-7c = a). Codex owns the documents,
// their approval circuits and their status; Keystone records the named approvers' decisions and the start of the
// engineering deliverables' circuits in an outbox (outbox.ts) and shows them "pending sync with Codex" over the mirrored
// circuit until Codex answers.
//
// Two implementations behind one interface (the Vigie ECO connector's pattern):
// - mock (default): entries stay "pending sync with Codex"; the index is never changed;
// - http (when CODEX_API_URL is set; aligned on what Codex offers, audit of 1 Dec 2026): deposits the documents Keystone
//   generates through POST /api/documents (deposit.ts), then reads the records concerned in Codex's views (views.ts; mirror.ts
//   stays the only writer of their status and approval proof). Delivery 8 (R-033): it also reads Codex's index in those views
//   (`readCodexIndex`, "Sync now" and the hourly "codex-index" job). Approval decisions and circuit starts have no endpoint in
//   Codex: they stay pending (request in draft, docs/delivery-9/notes-codex-connector.md).
import { createHash } from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { codexIndexFingerprints, documents, persons, projects } from '@/server/db/schema';
import { CODEX_CONNECTOR_NAME, connectorEnabled } from '@/server/integrations/connector-enabled';
import type { CodexSyncStatus } from '@/server/db/codes';
import { log, logWarning } from '@/server/log';
import { readStoredFile } from '@/server/storage/files';
import { codexApiUrl, codexConnectorMode, codexDepositSettings, codexPublicUrl, type CodexConnectorMode } from './config';
import { depositToCodex, type CodexDepositMeta } from './deposit';
import { safeCodexUrl } from './links';
import {
  applyCodexDocumentStates, applyCodexIndex, isCodexIndexRecord, type CodexDocumentState, type CodexIndexRecord, type CodexIndexResult,
} from './mirror';
import { codexIndexRecordsOf, codexStateOf, keystoneIndexKeys, readCodexViews } from './views';
import { claimCodexDelivery, codexEntrySyncStatus, markCodexDelivery, openCodexEntries, undeliveredCodexEntries } from './outbox';

export type { CodexDocumentState };

export interface CodexSyncResult {
  delivered: number;
  failed: number;
  /** Entries still waiting for delivery. */
  pending: number;
  /** Records refreshed from Codex. */
  refreshed: number;
}

export interface CodexApprovalConnector {
  mode: CodexConnectorMode;
  /** After an entry was queued: tries to deliver it (http) and returns its delivery state. */
  afterRecord(entryId: string): Promise<CodexSyncStatus>;
  /** "Sync now": delivers the outbox and refreshes the records concerned. */
  sync(): Promise<CodexSyncResult>;
}

/** Mock connector (no CODEX_API_URL): the entries wait in the outbox. */
export const mockCodexConnector: CodexApprovalConnector = {
  mode: 'mock',
  async afterRecord(entryId: string) {
    return (await codexEntrySyncStatus(await getDb(), entryId)) ?? 'pending';
  },
  async sync() {
    return { delivered: 0, failed: 0, pending: (await undeliveredCodexEntries(await getDb())).length, refreshed: 0 };
  },
};

// ── HTTP: what Codex offers (audit of 1 Dec 2026) ───────────────────────────────────────────────────────
// Codex has one write endpoint for another tool, POST /api/documents (a NEW document, born a draft A.1), and publishes its
// documents' state in its views (views.ts). Keystone's earlier proposals — POST /api/documents/:number/approvals | circuit |
// deposit, GET /api/documents/state, GET /api/documents?since — were never built by Codex and are no longer called. Without an
// equivalent, a step decision and a circuit start recorded in Keystone stay in the outbox, "pending sync with Codex", until
// Codex reflects them in its views (a step signed in Codex closes them) or publishes an endpoint (request in draft,
// docs/delivery-9/notes-codex-connector.md).

/** The Keystone side of a deposit: the record, its project and the owner's matricule. */
async function depositMeta(e: Awaited<ReturnType<typeof undeliveredCodexEntries>>[number], department: string): Promise<CodexDepositMeta> {
  const db = await getDb();
  const [d] = await db.select({ title: documents.title, typeCode: documents.typeCode, projectCode: projects.code })
    .from(documents).leftJoin(projects, eq(projects.id, documents.projectId)).where(eq(documents.id, e.documentId));
  if (!d) throw new Error('Codex deposit: the document record is missing');
  const [p] = e.actorPersonId ? await db.select({ matricule: persons.matricule }).from(persons).where(eq(persons.id, e.actorPersonId)) : [];
  if (!p?.matricule) throw new Error(`Codex deposit: ${e.actorName} has no matricule (Codex names the owner by matricule)`);
  return {
    sourceRef: `keystone:document/${e.documentNumber}/${e.revision}`, title: d.title, typeCode: d.typeCode, department, ownerMatricule: p.matricule,
    projectCode: d.projectCode, comment: `Generated by Keystone (${e.documentNumber} rev ${e.revision})`,
  };
}

/**
 * Delivers the deposits of the outbox (kind `deposit`, R-158 lot B) through POST /api/documents. A record Codex already holds
 * (codex_id set: a later revision of a document deposited before) is not deposited again — Codex creates a new document on
 * every call — and waits for Codex's endpoint for a new revision (request in draft). Approval and circuit-start entries are
 * not sent (no endpoint in Codex). Returns the numbers delivered.
 */
async function deliverOutbox(): Promise<{ delivered: number; failed: number; numbers: string[] }> {
  const db = await getDb();
  // D-7a: a connector IT disabled exchanges nothing; the entries stay pending until it is enabled again.
  if (!(await connectorEnabled(CODEX_CONNECTOR_NAME))) return { delivered: 0, failed: 0, numbers: [] };
  const base = codexApiUrl();
  const settings = codexDepositSettings();
  if (!base || !settings) return { delivered: 0, failed: 0, numbers: [] };
  let delivered = 0;
  let failed = 0;
  const numbers = new Set<string>();
  for (const e of await undeliveredCodexEntries(db)) {
    if (e.kind !== 'deposit') continue;
    const [held] = await db.select({ codexId: documents.codexId }).from(documents).where(eq(documents.id, e.documentId));
    if (held?.codexId) continue;
    if (!(await claimCodexDelivery(db, e.id))) continue; // another delivery is sending it (R-010)
    try {
      const file = e.storedFileId ? await readStoredFile(e.storedFileId) : null;
      if (!file || file.blocked) throw new Error('Codex deposit: the generated file is missing');
      const meta = await depositMeta(e, settings.department);
      const r = await depositToCodex({
        base, token: settings.token, secret: settings.secret, meta, file: { name: file.meta.name, mime: file.meta.mime, bytes: new Uint8Array(file.data) },
      });
      if (!r.ok) throw new Error(r.error);
      await db.transaction(async (tx) => {
        await markCodexDelivery(tx, e.id, { ok: true, codexRef: r.id });
        // The record is tied to Codex's document: the views' read finds it by its Codex id, the links open it in Codex.
        await tx.update(documents).set({ codexId: r.id, codexUrl: safeCodexUrl(`${codexPublicUrl()}${r.href ?? `/documents/${encodeURIComponent(r.id)}`}`) })
          .where(eq(documents.id, e.documentId));
      });
      numbers.add(e.documentNumber);
      delivered++;
    } catch (err) {
      await markCodexDelivery(db, e.id, { ok: false, error: err instanceof Error ? err.message : String(err) });
      failed++;
    }
  }
  return { delivered, failed, numbers: [...numbers] };
}

/** The state of the records `numbers` read in Codex's views (views.ts); throws CodexUnavailableError when they cannot be read. */
async function refreshFromCodex(numbers: readonly string[]): Promise<number> {
  if (!numbers.length || !(await connectorEnabled(CODEX_CONNECTOR_NAME))) return 0;
  const db = await getDb();
  const wanted = new Set(numbers);
  const records = codexIndexRecordsOf(await readCodexViews(db), await keystoneIndexKeys(db))
    .filter((r): r is CodexIndexRecord => isCodexIndexRecord(r) && wanted.has(r.number));
  return db.transaction((tx) => applyCodexDocumentStates(tx, records.map(codexStateOf)));
}

/**
 * Index read (Delivery 8, R-033; D-2 scope): Codex's documents read in its views (views.ts: a Keystone project's documents and
 * the company documents of a type Keystone knows), the records changed since the last read (the whole index without `since`;
 * Codex's dates are days: every record changed on or after the mark's day), `project` one project's ('QMS': the company's).
 * The HTTP connector only. Unknown projects and types are skipped and logged (A-15: never a phantom QMS record). `onlyNew`: the
 * re-read of records that waited for a project or type of Keystone writes only those, when not indexed yet (`applyCodexIndex`).
 * A view that cannot be read throws CodexUnavailableError (« Codex unavailable »: the run's state, nothing written).
 */
/** Null when IT disabled the connector (D-7a): nothing is read. */
export async function readCodexIndex(
  opts: { since?: Date | null; project?: string | null; onlyNew?: ReadonlySet<string> } = {}, at = new Date(),
): Promise<CodexIndexResult | null> {
  if (codexConnectorMode() !== 'http') throw new Error('The Codex index is read from Codex only when CODEX_API_URL is set');
  if (!(await connectorEnabled(CODEX_CONNECTOR_NAME))) return null;
  const db = await getDb();
  const read = codexIndexRecordsOf(await readCodexViews(db, { project: opts.project }), await keystoneIndexKeys(db), { since: opts.since })
    .map((rec) => ({ rec, number: String(rec.number), fingerprint: createHash('sha256').update(JSON.stringify(rec)).digest('hex') }));
  const r = await db.transaction(async (tx) => {
    // A record read unchanged since the last read is not applied again (Codex's dates are days: see codexIndexFingerprints);
    // the re-read of the records waiting for Keystone data (`onlyNew`) applies them whatever was read before.
    const seen = read.length && !opts.onlyNew
      ? new Map((await tx.select().from(codexIndexFingerprints).where(inArray(codexIndexFingerprints.number, read.map((x) => x.number)))).map((x) => [x.number, x.fingerprint]))
      : new Map<string, string>();
    const result = await applyCodexIndex(tx, read.filter((x) => seen.get(x.number) !== x.fingerprint).map((x) => x.rec), at, { onlyNew: opts.onlyNew });
    // The re-read keeps the mark of the records it was asked for only (the others were not applied).
    const rows = [...new Map(read.filter((x) => !opts.onlyNew || opts.onlyNew.has(x.number)).map((x) => [x.number, { number: x.number, fingerprint: x.fingerprint, readAt: at }])).values()];
    for (let i = 0; i < rows.length; i += 500)
      await tx.insert(codexIndexFingerprints).values(rows.slice(i, i + 500)).onConflictDoUpdate({
        target: codexIndexFingerprints.number, set: { fingerprint: sql`excluded.fingerprint`, readAt: sql`excluded.read_at` },
      });
    return result;
  });
  if (r.skipped.length)
    log.warn('Codex index: records skipped', { component: 'codex', skipped: r.skipped.length, sample: r.skipped.slice(0, 10).map((x) => `${x.number}: ${x.reason}`).join(' · ') });
  return r;
}

/** Numbers of the records with open entries (delivered and not reflected yet included). */
async function numbersAwaitingCodex(): Promise<string[]> {
  return [...new Set((await openCodexEntries(await getDb())).map((e) => e.documentNumber))];
}

/** HTTP connector: delivers at once, then reads Codex's answer back (a failure leaves the entry to the next sync). */
export const httpCodexConnector: CodexApprovalConnector = {
  mode: 'http',
  async afterRecord(entryId: string) {
    const d = await deliverOutbox().catch(() => ({ delivered: 0, failed: 0, numbers: [] as string[] }));
    await refreshFromCodex(d.numbers).catch((e) => logWarning('Codex refresh (the decision stays pending)', e, { component: 'codex' }));
    return (await codexEntrySyncStatus(await getDb(), entryId)) ?? 'pending';
  },
  async sync() {
    const d = await deliverOutbox();
    const refreshed = await refreshFromCodex(await numbersAwaitingCodex()).catch(() => 0);
    return { delivered: d.delivered, failed: d.failed, pending: (await undeliveredCodexEntries(await getDb())).length, refreshed };
  },
};

/** The connector in use (http when CODEX_API_URL is set, else the mock). */
export function getCodexConnector(): CodexApprovalConnector {
  return codexConnectorMode() === 'http' ? httpCodexConnector : mockCodexConnector;
}

/**
 * Outbox redelivery of the worker (R-006, job "codex-outbox"): with Codex's API configured, the deposits not yet sent are
 * delivered again and Codex's views read back; the mock sends nothing and reports what waits.
 */
export async function redeliverCodexOutbox(): Promise<{ mode: 'mock' | 'http'; delivered: number; failed: number; pending: number }> {
  if (codexConnectorMode() === 'http') {
    const d = await httpCodexConnector.sync();
    return { mode: 'http', delivered: d.delivered, failed: d.failed, pending: d.pending };
  }
  return { mode: 'mock', delivered: 0, failed: 0, pending: (await undeliveredCodexEntries(await getDb())).length };
}
