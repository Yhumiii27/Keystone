import 'server-only';
// Tasks and approvals of the whole suite (Norma 2.4, COQUE.md § 2 bis, contract taches-v1 § 4): « My tasks » and « My approvals »
// show every task and approval of the signed-in person, wherever it comes from.
// - Keystone's own rows: its projection `published_tasks` (src/server/tasks/projection.ts), read for the viewer's person — they
//   show even when Matrix cannot be read.
// - The other tools' rows: matrix.pub_taches, filtered on the person's Clavis id (`personne_id`, and `pour_le_compte_de` for a
//   stand-in), with matrix.pub_taches_sources for the « source unavailable » banner (KEYSTONE_SUITE_TASKS=views, Matrix link
//   keystone_app → matrix.pub_taches, lecture). `simulation`: fictitious rows of the other tools dated from the business day.
// One task per (outil, tache_id) (`dedupe`): Keystone's rows that Matrix gathers too are shown once. Never throws: a view that
// cannot be read gives the banner « Matrix: source unavailable ». Phase 1: rows of other tools open in their own tool.
import { eq, or } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { cache } from 'react';
import { addDays, baseCounts, dedupe, PUB_TACHES_COLUMNS, rowProblems, type TaskRow } from '@norma/charte/ds/task-rules';
import type { Persona } from '@/config/personas';
import { TOOL_CODE } from '@/domain/published-tasks';
import { businessToday } from '@/server/clock';
import { getConfig } from '@/server/config';
import type { SuiteTasksMode } from '@/server/config/parse';
import { getDb } from '@/server/db/client';
import { persons, publishedTasks, users } from '@/server/db/schema';
import type { DB } from '@/server/db/types';
import { log } from '@/server/log';

export const SUITE_TASKS_VIEWS = { tasks: 'matrix.pub_taches', sources: 'matrix.pub_taches_sources' } as const;

export interface SuiteTasks {
  rows: TaskRow[];
  /** Tools whose publication could not be read (banner). */
  unavailable: string[];
  /** The other tools' rows are the demonstration's simulation. */
  simulated: boolean;
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : null);
const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'string' ? v.slice(0, 10) : null);

/** A row of matrix.pub_taches as the charter's components read it; null when it breaks the contract. */
export function taskRowOf(r: Record<string, unknown>): TaskRow | null {
  const row = {
    ...r,
    echeance: day(r.echeance),
    cree_le: iso(r.cree_le) ?? undefined,
    maj_le: iso(r.maj_le) ?? '',
    personne_id: r.personne_id == null ? '' : String(r.personne_id),
    pour_le_compte_de: r.pour_le_compte_de == null ? null : String(r.pour_le_compte_de),
    actions: Array.isArray(r.actions) ? r.actions : [],
    version: r.version == null ? '' : String(r.version),
  } as unknown as TaskRow;
  return rowProblems(row).length ? null : row;
}

/** Fictitious rows of the other tools (simulation), dated from the business day: never a real person or project. */
export function simulatedSuiteTasks(today: string, personId: string, now = new Date()): TaskRow[] {
  const at = now.toISOString();
  const base = { personne_id: personId, pour_le_compte_de: null, resultat: null, sensible: false, decision_a_distance: false, site: null, filiale: null, cree_le: at, maj_le: at } as const;
  return [
    { ...base, outil: 'codex', tache_id: 'step:PLA-HLT-0042-B-2', nature: 'approbation', type: 'circuit_step', type_libelle: 'Étape de circuit', type_libelle_en: 'Approval step', objet_ref: 'PLA-HLT-0042', titre: 'Plan d’implantation, révision B — vérification', etat: 'a_faire', echeance: addDays(today, 1), priorite: 'normale', actions: ['ouvrir', 'approuver', 'refuser'], projet: 'HLT-026', lien: 'https://codex.example/documents/PLA-HLT-0042', version: '7' },
    { ...base, outil: 'codex', tache_id: 'review:NOT-QUA-0007', nature: 'tache', type: 'review', type_libelle: 'Revue de document', type_libelle_en: 'Document review', objet_ref: 'NOT-QUA-0007', titre: 'Revue périodique de la note de conception', etat: 'en_attente', echeance: addDays(today, 12), priorite: 'normale', actions: ['ouvrir'], projet: null, lien: 'https://codex.example/documents/NOT-QUA-0007', version: '3' },
    { ...base, outil: 'vigie', tache_id: 'eco-approbation:ECO-2026-031:pm', nature: 'approbation', type: 'eco_key', type_libelle: 'Clé d’un ordre de modification', type_libelle_en: 'Engineering change key', objet_ref: 'ECO-2026-031', titre: 'Pompe 18,5 kW à la place de 15 kW — clé chef de projet', etat: 'a_faire', echeance: addDays(today, 5), priorite: 'haute', actions: ['ouvrir', 'approuver', 'refuser'], projet: 'HLT-026', lien: 'https://vigie.example/modifications-techniques?sel=ECO-2026-031', version: '2' },
    { ...base, outil: 'vigie', tache_id: 'action:AC-260140', nature: 'tache', type: 'action', type_libelle: 'Action QSE', type_libelle_en: 'QHSE action', objet_ref: 'AC-260140', titre: 'Mettre à jour l’analyse de risques du poste de remplissage', etat: 'en_cours', echeance: addDays(today, -2), priorite: 'normale', actions: ['ouvrir'], projet: null, lien: 'https://vigie.example/actions?sel=AC-260140', version: '5' },
    { ...base, outil: 'ingenium', tache_id: 'input:NDC-031:MEC-012', nature: 'tache', type: 'input', type_libelle: 'Entrée attendue', type_libelle_en: 'Expected input', objet_ref: 'MEC-012', titre: 'Confirmer la liste des moteurs pour la mécanique', etat: 'a_faire', echeance: addDays(today, 3), priorite: 'normale', actions: ['ouvrir'], projet: 'NDC-031', lien: 'https://ingenium.example/projects/NDC-031/register', version: '1' },
    { ...base, outil: 'arche', tache_id: 'step:CPX-APM-2026-03:G2:sponsor', nature: 'approbation', type: 'circuit_step', type_libelle: 'Étape de circuit', type_libelle_en: 'Circuit step', objet_ref: 'CPX-APM-2026-03', titre: 'Passage du jalon G2 — avis du sponsor', etat: 'a_faire', echeance: addDays(today, 8), priorite: 'normale', actions: ['ouvrir', 'approuver', 'refuser'], projet: null, lien: 'https://arche.example/capex/CPX-APM-2026-03', version: '4' },
  ];
}

/** Rows of matrix.pub_taches for a person (Clavis id), and the tools whose source is unavailable. Never throws. */
export async function readSuiteTasks(db: DB, opts: { mode: SuiteTasksMode; clavisId: string | null; today: string; personId: string }): Promise<SuiteTasks> {
  if (opts.mode === 'off') return { rows: [], unavailable: [], simulated: false };
  if (opts.mode === 'simulation') return { rows: simulatedSuiteTasks(opts.today, opts.clavisId ?? opts.personId), unavailable: [], simulated: true };
  // A person Clavis does not know (never signed in through Clavis) has no row in the suite.
  if (!opts.clavisId) return { rows: [], unavailable: [], simulated: false };
  try {
    const r = await db.execute(sql`select ${sql.raw(PUB_TACHES_COLUMNS.join(', '))} from ${sql.raw(SUITE_TASKS_VIEWS.tasks)}
      where personne_id::text = ${opts.clavisId} or pour_le_compte_de::text = ${opts.clavisId}`);
    const rows = (r.rows as Record<string, unknown>[]).map(taskRowOf).filter((x): x is TaskRow => !!x);
    let unavailable: string[] = [];
    try {
      const s = await db.execute(sql`select outil from ${sql.raw(SUITE_TASKS_VIEWS.sources)} where etat <> 'ok' order by outil`);
      unavailable = (s.rows as { outil: string }[]).map((x) => x.outil).filter((o) => o !== TOOL_CODE);
    } catch {
      unavailable = [];
    }
    return { rows, unavailable, simulated: false };
  } catch (e) {
    log.warn('matrix.pub_taches not read', { component: 'matrix', error: e instanceof Error ? e.message : String(e) });
    return { rows: [], unavailable: ['matrix'], simulated: false };
  }
}

/** Keystone's own rows for a person (persons.id), from its projection: the same columns as keystone.pub_taches. */
export async function readOwnTasks(db: DB, personId: string): Promise<TaskRow[]> {
  const rows = await db.select().from(publishedTasks).where(eq(publishedTasks.recipientPersonId, personId));
  return rows
    .map((t) =>
      taskRowOf({
        outil: TOOL_CODE, tache_id: t.taskId, nature: t.nature, type: t.type, type_libelle: t.typeLabel, type_libelle_en: t.typeLabelEn,
        objet_ref: t.objectRef, titre: t.title, personne_id: t.personId ?? t.recipientPersonId, pour_le_compte_de: t.onBehalfOf, etat: t.state,
        resultat: null, echeance: t.dueOn, priorite: t.priority, actions: t.actions, decision_a_distance: false, sensible: t.sensitive,
        projet: t.projectCode, site: null, filiale: null, lien: t.link, version: t.version, cree_le: t.createdAt, maj_le: t.updatedAt,
      }),
    )
    .filter((x): x is TaskRow => !!x);
}

/** The viewer's persons.id and Clavis id (users.entra_object_id); a demo persona is found by name, as « My approvals » does. */
async function viewerIds(db: DB, viewer: Persona): Promise<{ personId: string | null; clavisId: string | null }> {
  const [person] = await db
    .select({ id: persons.id })
    .from(persons)
    .where(viewer.personId ? eq(persons.id, viewer.personId) : or(eq(persons.fullName, viewer.name), eq(persons.shortName, viewer.short)));
  if (!person) return { personId: null, clavisId: null };
  const [account] = await db.select({ oid: users.entraObjectId }).from(users).where(eq(users.personId, person.id));
  return { personId: person.id, clavisId: account?.oid ? account.oid.toLowerCase() : null };
}

/** Pure merge: Keystone's own rows and the suite's, one per (outil, tache_id). */
export function mergeTasks(own: readonly TaskRow[], suite: SuiteTasks): SuiteTasks {
  return { ...suite, rows: dedupe([...own, ...suite.rows]) };
}

/**
 * Every task and approval of the viewer in the whole suite (memoised per request): the sidebar's badges, « My tasks » and
 * « My approvals » read the same rows. Never throws: a failed read of Keystone's own projection is logged and left out.
 */
export const suiteTasksOf = cache(async (viewer: Persona, opts: { mode?: SuiteTasksMode; db?: DB } = {}): Promise<SuiteTasks & { today: string }> => {
  const db = opts.db ?? (await getDb());
  const mode = opts.mode ?? getConfig().suiteTasks.mode;
  const today = await businessToday(db);
  try {
    const ids = await viewerIds(db, viewer);
    if (!ids.personId) return { rows: [], unavailable: [], simulated: false, today };
    const [own, suite] = await Promise.all([readOwnTasks(db, ids.personId), readSuiteTasks(db, { mode, clavisId: ids.clavisId, personId: ids.personId, today })]);
    return { ...mergeTasks(own, suite), today };
  } catch (e) {
    log.warn('suite tasks not read', { component: 'matrix', error: e instanceof Error ? e.message : String(e) });
    return { rows: [], unavailable: [], simulated: false, today };
  }
});

/** Badges of the common block (`baseCounts` of the charter): open tasks and approvals of the viewer in the whole suite. */
export async function baseNavCounts(viewer: Persona): Promise<{ tasks: number; approvals: number }> {
  return baseCounts((await suiteTasksOf(viewer)).rows);
}
