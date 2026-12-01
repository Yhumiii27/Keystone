// Tests only: a stand-in for Codex's views on a PGlite database (schema `codex`, tables shaped like codex.pub_documents,
// pub_revisions_document and pub_validations — the columns views.ts reads, Codex's contract D10 v1), filled from index records
// written the way Keystone reads them (mirror.ts `CodexIndexRecord`).
import { sql } from 'drizzle-orm';
import type { DB } from '@/server/db/types';
import type { CodexIndexRecord } from '@/server/integrations/codex/mirror';

export interface FakeCodexDocument {
  rec: CodexIndexRecord;
  /** Day the document last changed in Codex ("2026-10-02"). */
  changed?: string;
  /** Codex's attachment, default: `project` for a project's record, `none` for a QMS one. */
  attachment?: 'project' | 'none' | 'research' | 'capex';
}

/** Creates (again) the stand-in schema, empty. */
export async function resetCodexViews(db: DB): Promise<void> {
  for (const statement of `DROP SCHEMA IF EXISTS codex CASCADE;
CREATE SCHEMA codex;
CREATE TABLE codex.pub_documents (id text PRIMARY KEY, aliases jsonb NOT NULL DEFAULT '[]', title text, origin text, attachment text, project_code text,
  type_code text, discipline text, owner_name text, author_name text, conf text, keywords jsonb NOT NULL DEFAULT '[]', state text, status text,
  rev_in_force text, rev_working text, issued_at text, created_at text, modified_at text, obsolete_at text, archived_at text);
CREATE TABLE codex.pub_revisions_document (revision_id serial, doc_id text, letter text, status text, created_at text, approved_at text, in_force_at text,
  superseded_at text, working_versions integer, last_version_date text, last_version_author_name text);
CREATE TABLE codex.pub_validations (workflow_id text, doc_id text, revision text, created_at text, outcome text, idx integer, assignee_name text, done_on text)`.split(';'))
    await db.execute(sql.raw(statement));
}

/** Drops the stand-in: the views cannot be read (« Codex unavailable »). */
export async function dropCodexViews(db: DB): Promise<void> {
  await db.execute(sql.raw('DROP SCHEMA IF EXISTS codex CASCADE'));
}

const codexStatus = (s: CodexIndexRecord['status']) => ({ draft: 'draft', frozen: 'draft', release_proposed: 'in_review', released: 'in_force', obsolete: 'in_force' })[s];

/** Writes the documents into the stand-in (a document already there is replaced). */
export async function putCodexDocuments(db: DB, docs: readonly FakeCodexDocument[]): Promise<void> {
  for (const { rec, changed, attachment } of docs) {
    const day = changed ?? rec.revision.issuedOn;
    const released = rec.status === 'released' || rec.status === 'obsolete';
    const att = attachment ?? (rec.project === 'QMS' ? 'none' : 'project');
    await db.execute(sql`DELETE FROM codex.pub_documents WHERE id = ${rec.id}`);
    await db.execute(sql`DELETE FROM codex.pub_revisions_document WHERE doc_id = ${rec.id}`);
    await db.execute(sql`DELETE FROM codex.pub_validations WHERE doc_id = ${rec.id}`);
    await db.execute(sql`INSERT INTO codex.pub_documents (id, aliases, title, attachment, project_code, type_code, discipline, owner_name, author_name, keywords, state,
      status, rev_in_force, rev_working, issued_at, created_at, modified_at)
      VALUES (${rec.id}, ${JSON.stringify(rec.number === rec.id ? [] : [rec.number])}::jsonb, ${rec.title}, ${att}, ${att === 'project' ? rec.project : null}, ${rec.type},
        ${rec.service ?? null}, ${rec.author}, ${rec.author}, ${JSON.stringify(rec.tags ?? [])}::jsonb, ${rec.status === 'obsolete' ? 'obsolete' : 'active'},
        ${codexStatus(rec.status)}, ${released ? rec.revision.letter : null}, ${released ? null : rec.revision.letter}, ${released ? rec.revision.issuedOn : null},
        ${rec.revision.issuedOn}, ${day})`);
    await db.execute(sql`INSERT INTO codex.pub_revisions_document (doc_id, letter, status, created_at, in_force_at, working_versions, last_version_author_name)
      VALUES (${rec.id}, ${rec.revision.letter}, ${codexStatus(rec.status)}, ${rec.revision.issuedOn}, ${released ? rec.revision.issuedOn : null},
        ${rec.revision.workingVersions ?? 1}, ${rec.revision.author ?? null})`);
    if (rec.withdrawnRevision)
      await db.execute(sql`INSERT INTO codex.pub_revisions_document (doc_id, letter, status, created_at, superseded_at, working_versions)
        VALUES (${rec.id}, ${rec.withdrawnRevision}, 'superseded', ${rec.withdrawnOn ?? day}, ${rec.withdrawnOn ?? day}, 1)`);
    for (const a of rec.approvals)
      await db.execute(sql`INSERT INTO codex.pub_validations (workflow_id, doc_id, revision, created_at, idx, assignee_name, done_on)
        VALUES (${`W-${rec.id}`}, ${rec.id}, ${rec.revision.letter}, ${rec.revision.issuedOn}, ${a.step}, ${a.approver ?? (a.step === 0 ? rec.author : null)}, ${a.signedOn})`);
  }
}
