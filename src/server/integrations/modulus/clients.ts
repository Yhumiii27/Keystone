import 'server-only';
// K-4 (Modulus, owner's answer D-16 of 30 Nov 2026: Modulus is the group's CRM; docs/delivery-9/notes-k4-dk3.md): the Modulus
// clients connector reads Modulus's view modulus.pub_clients into Keystone's `clients` table, which becomes a mirror written by
// this connector only once MODULUS_SOURCE is not `off`. Run by the job `modulus-clients` (hourly), by "Read Modulus now" on the
// Contract screen's "Client" card (the director). Never writes anything in Modulus.
// Sources (MODULUS_SOURCE, src/server/config):
//   server      `select to_jsonb(v) from modulus.pub_clients v` on the shared PostgreSQL server, through Keystone's own connection
//               (role keystone_app, link keystone_app → modulus.pub_clients decided by Matrix). A failure (view missing, grant
//               missing, server down) changes nothing and is returned as a state (« Modulus unavailable »), never a page error.
//   simulation  Modulus's fictitious demo customers (./simulation.ts), applied to a DEMO database only.
//   off         (default) nothing is read: Keystone stays the source of its clients.
// The plan of a read is pure (src/domain/modulus-clients.ts planClientMirror): match by Modulus id, then code3, then name; an
// unmatched customer is added; a Keystone client Modulus does not publish is flagged, never deleted. Each change is audited
// (actor « Modulus ») in the read's transaction; the projects of a client whose name or codes changed move their updated_at
// (pub_projets.maj_le).
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { modulusClientSnapshot, planClientMirror, type MirrorChange, type MirrorClient } from '@/domain/modulus-clients';
import { systemMessage } from '@/domain/system-messages';
import { getConfig } from '@/server/config';
import type { ModulusSource } from '@/server/config/parse';
import { getDb } from '@/server/db/client';
import { writeAudit } from '@/server/db/helpers';
import { clients, projects } from '@/server/db/schema';
import { databaseSeedMode } from '@/server/db/seed/mode';
import type { DB, Tx } from '@/server/db/types';
import { log } from '@/server/log';
import { simulatedModulusClients } from './simulation';

type Row = Record<string, unknown>;

/** The view read on the shared server (schema `modulus`: Modulus's CRM, contract docs/spec/07-crm.md § 5 of Modulus). */
export const MODULUS_CLIENTS_VIEW = 'modulus.pub_clients';
/** The audit actor of the connector's writes. */
export const MODULUS_ACTOR = 'Modulus';

export const modulusSource = (): ModulusSource => getConfig().modulus.source;
/** K-4: Keystone's clients are a mirror of Modulus (MODULUS_SOURCE not `off`): no client is created or changed in Keystone. */
export const clientsFromModulus = (): boolean => modulusSource() !== 'off';
export const modulusUrl = (): string => getConfig().modulus.url;

/** Reads modulus.pub_clients on the server (each row as `to_jsonb`, so a new column at the end of the view never breaks the read). */
export async function readModulusClients(db: DB): Promise<Row[]> {
  return ((await db.execute(sql.raw(`select to_jsonb(v) as r from ${MODULUS_CLIENTS_VIEW} v`))).rows as { r: Row | string }[])
    .map((x) => (typeof x.r === 'string' ? (JSON.parse(x.r) as Row) : x.r));
}

export type ModulusClientsRefresh =
  | { state: 'off' }
  /** Simulation asked on a database that is not the demo one. */
  | { state: 'refused' }
  | { state: 'done'; source: Exclude<ModulusSource, 'off'>; read: number; created: number; updated: number; missing: number; conflicts: number; skipped: number }
  | { state: 'failed'; source: Exclude<ModulusSource, 'off'>; error: string };

/** "16 clients read · 14 added · 2 updated · 1 missing in Modulus" — the run's EN summary (job log, toast). */
export function modulusClientsSummary(r: ModulusClientsRefresh): string {
  switch (r.state) {
    case 'off': return 'Modulus clients connector off';
    case 'refused': return 'Modulus clients simulation refused on a non-demo database';
    case 'failed': return `Modulus clients read failed · ${r.error}`;
    default:
      return `${r.read} clients read · ${r.created} added · ${r.updated} updated · ${r.missing} missing in Modulus`
        + `${r.conflicts ? ` · ${r.conflicts} conflicts` : ''}${r.skipped ? ` · ${r.skipped} rows skipped` : ''}${r.source === 'simulation' ? ' (simulated)' : ''}`;
  }
}

const mirrorColumns = {
  id: clients.id, name: clients.name, code3: clients.code3, subsidiaryCode: clients.subsidiaryCode, isInternal: clients.isInternal,
  modulusId: clients.modulusId, modulusCode: clients.modulusCode, modulusStatus: clients.modulusStatus, modulusArchivedAt: clients.modulusArchivedAt,
  modulusMissingSince: clients.modulusMissingSince,
};

/** Every Keystone client as the plan reads it (locked for the read's transaction). */
async function mirrorClients(tx: Tx): Promise<MirrorClient[]> {
  return tx.select(mirrorColumns).from(clients).orderBy(asc(clients.sortOrder)).for('update');
}

const who = { actorName: MODULUS_ACTOR, actorPersonId: null, actorUserId: null } as const;

/** Applies one change in `tx` (row, projects' updated_at, audit). */
async function applyChange(tx: Tx, ch: MirrorChange, at: Date, sortOrder: () => Promise<number>): Promise<void> {
  if (ch.kind === 'create') {
    const v = ch.values;
    const [{ id }] = await tx.insert(clients).values({ ...v, sortOrder: await sortOrder(), modulusSyncedAt: at, createdAt: at, updatedAt: at }).returning({ id: clients.id });
    await writeAudit(tx, {
      ...who, objectRef: v.name, area: 'Contract', entityType: 'client', entityId: id, occurredAt: at,
      message: systemMessage('client.modulusAdded', { client: v.name, code: v.modulusCode }), after: { ...v, modulusArchivedAt: v.modulusArchivedAt?.toISOString() ?? null },
    });
    return;
  }
  if (ch.kind === 'missing') {
    await tx.update(clients).set({ modulusMissingSince: at }).where(eq(clients.id, ch.clientId));
    await writeAudit(tx, {
      ...who, objectRef: ch.name, area: 'Contract', entityType: 'client', entityId: ch.clientId, occurredAt: at,
      message: systemMessage('client.modulusMissing', { client: ch.name }), after: { modulusMissingSince: at.toISOString() },
    });
    return;
  }
  const v = ch.values;
  await tx.update(clients).set({ ...v, modulusSyncedAt: at, modulusMissingSince: null, ...(ch.fields.length ? { updatedAt: at } : {}) }).where(eq(clients.id, ch.clientId));
  if (!ch.fields.length) return;
  // pub_projets.maj_le = projects.updated_at: the readers' incremental read sees the client's new name or codes.
  if (ch.identity) await tx.update(projects).set({ updatedAt: at }).where(eq(projects.clientId, ch.clientId));
  const after = Object.fromEntries(ch.fields.map((f) => [f, f === 'modulusMissingSince' ? null : f === 'modulusArchivedAt' ? (v.modulusArchivedAt?.toISOString() ?? null) : v[f]]));
  await writeAudit(tx, {
    ...who, objectRef: v.name, area: 'Contract', entityType: 'client', entityId: ch.clientId, occurredAt: at,
    message: systemMessage('client.modulusUpdated', { client: v.name, code: v.modulusCode }), before: { name: ch.name }, after,
  });
}

/**
 * Reads modulus.pub_clients and applies it to the mirror in one transaction. `opts.source` overrides MODULUS_SOURCE (tests);
 * `opts.db` the database; `opts.rows` the simulated rows (tests). Never throws: a failure is returned and logged, nothing changed.
 */
export async function refreshModulusClients(opts: { source?: ModulusSource; db?: DB; rows?: Row[] } = {}): Promise<ModulusClientsRefresh> {
  const source = opts.source ?? modulusSource();
  if (source === 'off') return { state: 'off' };
  const db = opts.db ?? (await getDb());
  if (source === 'simulation' && (await databaseSeedMode(db)) !== 'demo') return { state: 'refused' };
  try {
    const raw = opts.rows ?? (source === 'server' ? await readModulusClients(db) : simulatedModulusClients());
    const snap = modulusClientSnapshot(raw);
    const at = new Date();
    const counts = await db.transaction(async (tx) => {
      const plan = planClientMirror(await mirrorClients(tx), snap.clients);
      let max: number | null = null;
      const sortOrder = async () => {
        max ??= (await tx.select({ max: sql<number>`coalesce(max(${clients.sortOrder}), 0)::int` }).from(clients))[0].max;
        return ++max;
      };
      for (const ch of plan.changes) await applyChange(tx, ch, at, sortOrder);
      return {
        created: plan.changes.filter((c) => c.kind === 'create').length,
        updated: plan.changes.filter((c) => c.kind === 'update' && c.fields.length).length,
        missing: plan.changes.filter((c) => c.kind === 'missing').length,
        conflicts: plan.conflicts.length,
        conflictCodes: plan.conflicts.map((c) => `${c.code} (${c.reason})`),
      };
    });
    if (snap.skipped || counts.conflicts)
      log.warn('Modulus clients skipped', { component: 'modulus', skipped: snap.skipped, conflicts: counts.conflictCodes.join(', ') });
    return { state: 'done', source, read: snap.clients.length, created: counts.created, updated: counts.updated, missing: counts.missing, conflicts: counts.conflicts, skipped: snap.skipped };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    log.warn('Modulus clients not read', { component: 'modulus', source, error });
    return { state: 'failed', source, error: error.slice(0, 500) };
  }
}

/** The Modulus link of some clients (by Keystone id): code and archiving, for the screens' deep links. */
export async function modulusLinksOf(ids: readonly string[], q?: DB | Tx): Promise<Map<string, { code: string | null; archived: boolean; missing: boolean }>> {
  if (!ids.length) return new Map();
  const db = q ?? (await getDb());
  const rows = await db
    .select({ id: clients.id, code: clients.modulusCode, archivedAt: clients.modulusArchivedAt, missing: clients.modulusMissingSince })
    .from(clients).where(inArray(clients.id, [...ids]));
  return new Map(rows.map((r) => [r.id, { code: r.code, archived: !!r.archivedAt, missing: !!r.missing }]));
}
