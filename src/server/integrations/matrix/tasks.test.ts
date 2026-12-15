// Norma 2.4 (COQUE.md § 2 bis, contract taches-v1 § 4): « My tasks » / « My approvals » read Keystone's own projection and
// matrix.pub_taches for the signed-in person only; an unreadable view is the banner « Matrix: source unavailable », never an
// error, and Keystone's own rows still show. On a migrated, seeded PGlite (demo data set), with a stand-in matrix.pub_taches.
import { eq, sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { baseCounts, rowProblems } from '@norma/charte/ds/task-rules';
import { PERSONA_BY_ROLE } from '@/config/personas';
import { setDb } from '@/server/db/client';
import { openDatabase } from '@/server/db/open';
import { users } from '@/server/db/schema';
import type { DB } from '@/server/db/types';
import { rebuildPublishedTasks } from '@/server/tasks/projection';
import { mergeTasks, readSuiteTasks, simulatedSuiteTasks, suiteTasksOf, taskRowOf } from './tasks';

let db: DB;
const PM_OID = '00000000-0000-4000-8000-000000000101';
const OTHER_OID = '00000000-0000-4000-8000-000000000202';
const pm = PERSONA_BY_ROLE.pm;

beforeAll(async () => {
  db = await openDatabase();
  setDb(db);
  await db.update(users).set({ entraObjectId: PM_OID }).where(eq(users.personaRole, 'pm'));
  await rebuildPublishedTasks(new Date(), db);
}, 60_000);

const matrixRow = (over: Record<string, string | null>) => ({
  outil: 'codex', tache_id: 'step:X-1', nature: 'approbation', type: 'circuit_step', type_libelle: 'Étape de circuit', titre: 'Plan — vérification',
  personne_id: PM_OID, pour_le_compte_de: null, etat: 'a_faire', echeance: '2026-09-30', priorite: 'normale', lien: 'https://codex.example/d/X-1',
  version: '1', maj_le: '2026-09-20T08:00:00Z', ...over,
});

async function createMatrixViews(rows: ReturnType<typeof matrixRow>[], sources: { outil: string; etat: string }[]) {
  await db.execute(sql.raw('create schema if not exists matrix'));
  await db.execute(sql.raw(`create table matrix.pub_taches (outil text, tache_id text, nature text, type text, type_libelle text, type_libelle_en text,
    objet_ref text, titre text, personne_id uuid, pour_le_compte_de uuid, etat text, resultat text, echeance date, priorite text, actions text[],
    decision_a_distance boolean, sensible boolean, projet text, site text, filiale text, lien text, version text, cree_le timestamptz, maj_le timestamptz)`));
  await db.execute(sql.raw('create table matrix.pub_taches_sources (outil text, etat text)'));
  for (const r of rows)
    await db.execute(sql`insert into matrix.pub_taches (outil, tache_id, nature, type, type_libelle, titre, personne_id, pour_le_compte_de, etat, echeance,
      priorite, actions, decision_a_distance, sensible, lien, version, maj_le)
      values (${r.outil}, ${r.tache_id}, ${r.nature}, ${r.type}, ${r.type_libelle}, ${r.titre}, ${r.personne_id}::uuid, ${r.pour_le_compte_de}::uuid, ${r.etat},
      ${r.echeance}::date, ${r.priorite}, array['ouvrir']::text[], false, false, ${r.lien}, ${r.version}, ${r.maj_le}::timestamptz)`);
  for (const s of sources) await db.execute(sql`insert into matrix.pub_taches_sources values (${s.outil}, ${s.etat})`);
}

describe('tasks of the whole suite (matrix.pub_taches)', () => {
  it('off: Keystone’s own rows only, each one valid for the charter', async () => {
    const r = await suiteTasksOf(pm, { mode: 'off', db });
    expect(r.unavailable).toEqual([]);
    expect(r.simulated).toBe(false);
    expect(r.rows.length).toBeGreaterThan(0);
    expect(r.rows.every((x) => x.outil === 'keystone' && rowProblems(x).length === 0)).toBe(true);
  });

  it('views unreadable: the banner « Matrix », never an error, and Keystone’s own rows still shown', async () => {
    const own = (await suiteTasksOf(pm, { mode: 'off', db })).rows;
    const r = await suiteTasksOf(pm, { mode: 'views', db });
    expect(r.unavailable).toEqual(['matrix']);
    expect(r.rows).toEqual(own);
  });

  it('views: the person’s rows only (personne_id or pour_le_compte_de), one per task, sources in the banner', async () => {
    await createMatrixViews(
      [
        matrixRow({}),
        matrixRow({ tache_id: 'step:X-2', personne_id: OTHER_OID, pour_le_compte_de: PM_OID }),
        matrixRow({ tache_id: 'step:X-3', personne_id: OTHER_OID }),
        matrixRow({ outil: 'vigie', tache_id: 'action:AC-1', nature: 'tache', type: 'action', type_libelle: 'Action QSE', titre: '' }),
      ],
      [{ outil: 'codex', etat: 'ok' }, { outil: 'vigie', etat: 'indisponible' }, { outil: 'keystone', etat: 'indisponible' }],
    );
    const s = await readSuiteTasks(db, { mode: 'views', clavisId: PM_OID, personId: 'x', today: '2026-09-25' });
    // X-3 is another person's; AC-1 breaks the contract (empty title) and is left out.
    expect(s.rows.map((x) => x.tache_id).sort()).toEqual(['step:X-1', 'step:X-2']);
    // Keystone's own source is never in its own banner (its rows are read from its projection).
    expect(s.unavailable).toEqual(['vigie']);
    const r = await suiteTasksOf(pm, { mode: 'views', db });
    expect(r.rows.filter((x) => x.outil === 'codex').length).toBe(2);
    expect(r.rows.some((x) => x.outil === 'keystone')).toBe(true);
  });

  it('a person Clavis does not know has no row of the suite', async () => {
    const s = await readSuiteTasks(db, { mode: 'views', clavisId: null, personId: 'x', today: '2026-09-25' });
    expect(s).toEqual({ rows: [], unavailable: [], simulated: false });
  });

  it('a task seen in Keystone and in Matrix is shown once, the most recently updated kept', () => {
    const own = taskRowOf({ ...matrixRow({ outil: 'keystone', tache_id: 'task:T-1', maj_le: '2026-09-21T00:00:00Z' }), actions: ['ouvrir'], decision_a_distance: false, sensible: false })!;
    const old = { ...own, maj_le: '2026-09-19T00:00:00.000Z', titre: 'old' };
    const merged = mergeTasks([own], { rows: [old], unavailable: [], simulated: false });
    expect(merged.rows).toHaveLength(1);
    expect(merged.rows[0].titre).toBe(own.titre);
  });

  it('simulation: fictitious rows of the other tools only, valid for the charter, counted by baseCounts', () => {
    const rows = simulatedSuiteTasks('2026-09-25', PM_OID);
    expect(rows.every((r) => r.outil !== 'keystone' && rowProblems(r).length === 0)).toBe(true);
    expect(baseCounts(rows)).toEqual({ tasks: 3, approvals: 3 });
  });
});
