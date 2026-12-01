import 'server-only';
// Codex's documents read where Codex publishes them (audit of 1 Dec 2026): the views codex.pub_documents,
// codex.pub_revisions_document and codex.pub_validations of the shared PostgreSQL server (Codex docs/api.md « Lire l'état d'un
// document », contract D10 v1), through Keystone's own connection (role keystone_app, links decided by Matrix). Codex has no
// HTTP read of its index nor of a document's state: the `GET /api/documents?since=…` and `GET /api/documents/state?numbers=…`
// the connector used to call were Keystone's proposals, never built by Codex.
//
// A view that cannot be read (missing on a PGlite database, link not granted, server down) is a state — CodexUnavailableError
// « Codex unavailable » — that the run (job, "Sync now") reports; nothing is written and no page fails.
//
// What is read (D-2 scope, A-15): the documents attached to a Keystone project (`attachment = 'project'`), and the company
// documents (`attachment = 'none'`, Keystone's "QMS") of a type Keystone's register knows. Never a research, CAPEX or personnel
// record. Each one is mapped to the index record of mirror.ts (`CodexIndexRecord`) and goes through the same rules
// (`applyCodexIndex`, `applyCodexDocumentStates`). Codex does not publish Keystone's discipline (unless `discipline` holds one of
// its codes) nor its audience (client, supplier): those fields stay Keystone's (left out of the record).
//
// Known limit (request to Codex, docs/delivery-9/notes-codex-connector.md): Codex's dates are days, not instants, so the read
// "since" the last one takes every record changed on or after that day (UTC day of the mark — never before Paris's day).
import { sql } from 'drizzle-orm';
import { docService, type DocService, type DocumentStatus } from '@/server/db/codes';
import type { DB, Tx } from '@/server/db/types';
import { codexPublicUrl } from './config';
import type { CodexDocumentState, CodexIndexRecord } from './mirror';

type Row = Record<string, unknown>;

/** The views read (schema `codex` of the shared server). */
export const CODEX_VIEWS = { documents: 'codex.pub_documents', revisions: 'codex.pub_revisions_document', validations: 'codex.pub_validations' } as const;

/** A Codex view could not be read: the source is unavailable (a state, never a page error). */
export class CodexUnavailableError extends Error {
  constructor(cause: unknown) {
    super(`Codex unavailable — ${CODEX_VIEWS.documents} could not be read (${cause instanceof Error ? cause.message : String(cause)})`.slice(0, 500));
    this.name = 'CodexUnavailableError';
  }
}

/** Codex's document status (`pub_documents.status`, `state`) as Keystone's index names it. */
export function keystoneStatusOf(status: unknown, state: unknown): DocumentStatus | null {
  if (state === 'obsolete' || state === 'archived' || status === 'obsolete' || status === 'archived') return 'obsolete';
  switch (status) {
    case 'draft': return 'draft';
    case 'in_review':
    case 'approved': return 'release_proposed';
    case 'in_force': return 'released';
    default: return null;
  }
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
/** "2026-10-02" from a date or timestamp text (null otherwise). */
const day = (v: unknown): string | null => {
  const t = text(v);
  return t && /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : null;
};
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim()) : []);

export interface CodexViewRows {
  documents: Row[];
  revisions: Row[];
  validations: Row[];
}

/** Keystone's index as the mapping needs it: the number of each record, and its Codex id when known. */
export interface KeystoneIndexKeys {
  numbers: ReadonlySet<string>;
  /** Codex id → Keystone number. */
  byCodexId: ReadonlyMap<string, string>;
}

/**
 * The Keystone number of a Codex document: the record already tied to its Codex id, else a former identifier of the document
 * (`aliases`: Keystone's numbers taken over by Codex) or its id that Keystone's index holds, else Codex's id.
 */
export function keystoneNumberOf(doc: Row, keys: KeystoneIndexKeys): string {
  const id = String(doc.id);
  const tied = keys.byCodexId.get(id);
  if (tied) return tied;
  for (const a of strings(doc.aliases)) if (keys.numbers.has(a)) return a;
  return id;
}

/** Last day a document changed in Codex (record, revisions, circuits), "YYYY-MM-DD". */
function lastChangeDay(doc: Row, revs: Row[], vals: Row[]): string {
  const days = [day(doc.modified_at), day(doc.created_at), day(doc.obsolete_at), day(doc.archived_at)];
  for (const r of revs) days.push(day(r.created_at), day(r.approved_at), day(r.in_force_at), day(r.superseded_at), day(r.last_version_date));
  for (const v of vals) days.push(day(v.created_at), day(v.done_on));
  return days.filter((d): d is string => !!d).sort().at(-1) ?? '0000-00-00';
}

/**
 * Pure mapping of the views' rows to the index records of mirror.ts. `since`: only the documents changed on or after that
 * instant's UTC day. A row the mapping cannot read (unknown status, no revision) is handed over as is, for `applyCodexIndex`
 * to skip and log as malformed.
 */
export function codexIndexRecordsOf(rows: CodexViewRows, keys: KeystoneIndexKeys, opts: { since?: Date | null } = {}): (CodexIndexRecord | Row)[] {
  const sinceDay = opts.since ? opts.since.toISOString().slice(0, 10) : null;
  const revsOf = new Map<string, Row[]>();
  for (const r of rows.revisions) revsOf.set(String(r.doc_id), [...(revsOf.get(String(r.doc_id)) ?? []), r]);
  const valsOf = new Map<string, Row[]>();
  for (const v of rows.validations) valsOf.set(String(v.doc_id), [...(valsOf.get(String(v.doc_id)) ?? []), v]);
  const out: (CodexIndexRecord | Row)[] = [];
  for (const doc of rows.documents) {
    const id = String(doc.id);
    const revs = revsOf.get(id) ?? [];
    const vals = valsOf.get(id) ?? [];
    if (sinceDay && lastChangeDay(doc, revs, vals) < sinceDay) continue;
    const number = keystoneNumberOf(doc, keys);
    const status = keystoneStatusOf(doc.status, doc.state);
    const letter = status === 'released' || status === 'obsolete' ? text(doc.rev_in_force) ?? text(doc.rev_working) : text(doc.rev_working) ?? text(doc.rev_in_force);
    const rev = revs.find((r) => r.letter === letter);
    if (!status || !letter || !rev) {
      out.push({ number, id, reason: 'unreadable Codex document' });
      continue;
    }
    // The current circuit of the revision (the latest one started): one row per step, step 0 = the requester.
    const circuits = vals.filter((v) => v.revision === letter);
    const latest = circuits.map((v) => ({ id: String(v.workflow_id), at: String(v.created_at ?? '') })).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)).at(-1);
    const steps = latest ? circuits.filter((v) => String(v.workflow_id) === latest.id) : [];
    const withdrawn = status === 'released'
      ? revs.filter((r) => r.letter !== letter && day(r.superseded_at)).sort((a, b) => day(a.superseded_at)!.localeCompare(day(b.superseded_at)!)).at(-1)
      : undefined;
    const discipline = text(doc.discipline);
    const author = text(doc.author_name) ?? text(doc.owner_name) ?? 'Codex';
    const rec: CodexIndexRecord = {
      id, url: `${codexPublicUrl()}/documents/${encodeURIComponent(id)}`, number, type: String(doc.type_code ?? ''),
      project: doc.attachment === 'project' ? String(doc.project_code ?? '') : 'QMS',
      title: String(doc.title ?? ''), status, author, tags: strings(doc.keywords).slice(0, 50),
      ...(discipline && docService.isCode(discipline) ? { service: discipline as DocService } : {}),
      revision: {
        letter,
        issuedOn: (status === 'released' ? day(rev.in_force_at) ?? day(doc.issued_at) : null) ?? day(rev.created_at) ?? day(doc.created_at) ?? '',
        author: text(rev.last_version_author_name),
        workingVersions: typeof rev.working_versions === 'number' ? rev.working_versions : Number(rev.working_versions ?? 0) || 0,
      },
      approvals: steps
        .map((v) => ({ step: Number(v.idx), approver: text(v.assignee_name), signedOn: day(v.done_on), signedBy: day(v.done_on) ? text(v.assignee_name) : null }))
        .sort((a, b) => a.step - b.step),
      withdrawnRevision: withdrawn ? String(withdrawn.letter) : null,
      withdrawnOn: withdrawn ? day(withdrawn.superseded_at) : null,
    };
    out.push(rec);
  }
  return out;
}

/** The state of an index record (`applyCodexDocumentStates`). */
export const codexStateOf = (r: CodexIndexRecord): CodexDocumentState => ({
  number: r.number, revision: r.revision.letter, status: r.status,
  approvals: r.approvals.map((a) => ({ step: a.step, signedOn: a.signedOn, signedBy: a.signedBy ?? null })),
  withdrawnRevision: r.withdrawnRevision ?? null, withdrawnOn: r.withdrawnOn ?? null,
});

const jsonRows = (res: { rows: unknown[] }): Row[] =>
  (res.rows as { r: Row | string }[]).map((x) => (typeof x.r === 'string' ? (JSON.parse(x.r) as Row) : x.r));

/**
 * Reads the views on the shared server (each row as `to_jsonb`, so a column added at the end of a view never breaks the read).
 * `project`: only that project's documents ('QMS': the company documents). Throws CodexUnavailableError when a view cannot be read.
 */
export async function readCodexViews(q: DB | Tx, opts: { project?: string | null } = {}): Promise<CodexViewRows> {
  const project = opts.project ?? null;
  // The documents in scope (alias d): a Keystone project's, or the company's of a type Keystone's register knows.
  const scope = project === 'QMS'
    ? sql`d.attachment = 'none' AND d.type_code IN (SELECT code FROM document_types)`
    : project
      ? sql`d.attachment = 'project' AND d.project_code = ${project}`
      : sql`((d.attachment = 'project' AND d.project_code IS NOT NULL) OR (d.attachment = 'none' AND d.type_code IN (SELECT code FROM document_types)))`;
  try {
    const documents = jsonRows(await q.execute(sql`SELECT to_jsonb(d) AS r FROM ${sql.raw(CODEX_VIEWS.documents)} d WHERE ${scope}`));
    const revisions = jsonRows(await q.execute(
      sql`SELECT to_jsonb(r) AS r FROM ${sql.raw(CODEX_VIEWS.revisions)} r JOIN ${sql.raw(CODEX_VIEWS.documents)} d ON d.id = r.doc_id WHERE ${scope}`,
    ));
    const validations = jsonRows(await q.execute(
      sql`SELECT to_jsonb(w) AS r FROM ${sql.raw(CODEX_VIEWS.validations)} w JOIN ${sql.raw(CODEX_VIEWS.documents)} d ON d.id = w.doc_id WHERE ${scope}`,
    ));
    return { documents, revisions, validations };
  } catch (e) {
    throw new CodexUnavailableError(e);
  }
}

/** Keystone's index keys (numbers, Codex ids). */
export async function keystoneIndexKeys(q: DB | Tx): Promise<KeystoneIndexKeys> {
  const rows = (await q.execute(sql`SELECT number, codex_id FROM documents`)).rows as { number: string; codex_id: string | null }[];
  return { numbers: new Set(rows.map((r) => r.number)), byCodexId: new Map(rows.filter((r) => r.codex_id).map((r) => [r.codex_id!, r.number])) };
}
