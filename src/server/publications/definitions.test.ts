// ING-29 (owner, 27 Nov 2026): the reference queries Matrix applies as keystone.pub_projets (+ confidentialite) and
// keystone.pub_equipes_projets, run on a migrated, seeded PGlite (demo data set: FTU-052 is the confidential R&D project).
import { sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { setDb } from '@/server/db/client';
import { openDatabase } from '@/server/db/open';
import { SHARE_VIEW_COLUMNS } from '@/server/db/share-contracts';
import type { DB } from '@/server/db/types';
import {
  PROJECT_SHARE_SOURCES, PUB_EQUIPES_PROJETS_COLUMNS, PUB_PROJETS_COLUMNS, pubEquipesProjetsDefinition, pubProjetsDefinition, withConfidentialityDefinition,
} from './definitions';

let db: DB;
type Row = Record<string, unknown>;
const run = async (q: string) => {
  const r = await db.execute(sql.raw(q));
  return { rows: r.rows as Row[], fields: (r as unknown as { fields: { name: string }[] }).fields.map((f) => f.name) };
};

beforeAll(async () => {
  db = await openDatabase();
  setDb(db);
}, 60_000);

describe('pub_projets + confidentialite (ING-29)', () => {
  it('keeps the published columns in order and adds confidentialite at the end', async () => {
    expect(PUB_PROJETS_COLUMNS.slice(0, -1)).toEqual(SHARE_VIEW_COLUMNS.pub_projets);
    const { rows, fields } = await run(pubProjetsDefinition());
    expect(fields).toEqual([...PUB_PROJETS_COLUMNS]);
    const conf = Object.fromEntries(rows.map((r) => [r.code, r.confidentialite]));
    expect(conf['FTU-052']).toBe('confidentiel');
    expect(conf['HLT-026']).toBe('normal');
    expect(new Set(Object.values(conf))).toEqual(new Set(['normal', 'confidentiel']));
  });

  it('the server form names every table in schema keystone', () => {
    const q = pubProjetsDefinition('keystone.');
    for (const m of q.matchAll(/\b(?:FROM|JOIN)\s+([a-z_.]+)/g)) if (m[1] !== '') expect(m[1].startsWith('keystone.'), m[1]).toBe(true);
  });
});

describe('pub_equipes_projets (ING-29)', () => {
  it('columns in contract order; origins equipe | affectation | partie_prenante; no external contact', async () => {
    const { rows, fields } = await run(pubEquipesProjetsDefinition());
    expect(fields).toEqual([...PUB_EQUIPES_PROJETS_COLUMNS]);
    expect(new Set(rows.map((r) => r.origine))).toEqual(new Set(['equipe', 'affectation', 'partie_prenante']));
    const { rows: ext } = await run(`select coalesce(full_name, short_name) as n from persons where client_id is not null`);
    const externals = new Set(ext.map((r) => r.n));
    expect(rows.filter((r) => externals.has(r.personne_nom))).toEqual([]);
  });

  it('publishes the confidential project’s team (readers filter on membership)', async () => {
    const { rows } = await run(pubEquipesProjetsDefinition());
    const ftu = rows.filter((r) => r.projet_code === 'FTU-052');
    expect(ftu.map((r) => r.personne_nom).sort()).toEqual(expect.arrayContaining(['Antoine Girard', 'Marie Lefebvre']));
    expect(ftu.every((r) => r.origine === 'equipe')).toBe(true);
    expect(ftu.find((r) => r.personne_nom === 'Antoine Girard')?.role).toBe('referent');
    // Audit of 1 Dec 2026: the project's level at the end of every row.
    expect(new Set(ftu.map((r) => r.confidentialite))).toEqual(new Set(['confidentiel']));
    expect(new Set(rows.filter((r) => r.projet_code === 'HLT-026').map((r) => r.confidentialite))).toEqual(new Set(['normal']));
  });

  it('the server form names every table in schema keystone', () => {
    const q = pubEquipesProjetsDefinition('keystone.');
    for (const m of q.matchAll(/\b(?:FROM|JOIN)\s+([a-z_.]+)/g)) if (m[1] !== '') expect(m[1].startsWith('keystone.'), m[1]).toBe(true);
  });
});

// Audit of 1 Dec 2026: every project publication carries the project's level at the end (request to Matrix,
// docs/delivery-9/notes-confidentiality-share.md). Each reference query must give exactly the rows of the view the migrations
// created (PGlite), plus `confidentialite`.
describe('project publications + confidentialite (audit of 1 Dec 2026)', () => {
  const views = Object.keys(PROJECT_SHARE_SOURCES);

  it('covers every project publication created by a migration', () => {
    expect(views.sort()).toEqual([
      'pub_activites', 'pub_affectations', 'pub_avancement_projets', 'pub_avenants', 'pub_chantiers', 'pub_expeditions', 'pub_jalons', 'pub_jalons_projets',
      'pub_journal', 'pub_livrables', 'pub_nomenclatures', 'pub_pack_ingenierie', 'pub_parc_machines', 'pub_reponses_besoins', 'pub_reserves', 'pub_rex',
      'pub_taches_jours',
    ]);
  });

  it.each(views)('%s: the view’s columns in order, then confidentialite; the same rows as the view', async (view) => {
    const { fields: published } = await run(`select * from ${view} limit 0`);
    if (SHARE_VIEW_COLUMNS[view]) expect(published).toEqual(SHARE_VIEW_COLUMNS[view]);
    const ref = withConfidentialityDefinition(view);
    const { rows, fields } = await run(ref);
    expect(fields).toEqual([...published, 'confidentialite']);
    const cols = published.map((c) => `"${c}"`).join(', ');
    const { rows: [diff] } = await run(`select
      (select count(*) from (select ${cols} from (${ref}) x except all select ${cols} from ${view}) a)::int as extra,
      (select count(*) from (select ${cols} from ${view} except all select ${cols} from (${ref}) y) b)::int as missing`);
    expect(diff).toEqual({ extra: 0, missing: 0 });
    const projectColumn = PROJECT_SHARE_SOURCES[view].projectColumn;
    for (const r of rows) {
      const expected = r[projectColumn] === 'FTU-052' ? 'confidentiel' : r[projectColumn] == null ? null : r.confidentialite;
      expect(r.confidentialite, `${view} ${String(r[projectColumn])}`).toBe(expected);
      expect([null, 'normal', 'confidentiel']).toContain(r.confidentialite);
      if (r[projectColumn] === 'HLT-026') expect(r.confidentialite).toBe('normal');
    }
  });

  it('the confidential project is marked wherever it is published', async () => {
    let marked = 0;
    for (const view of views) {
      const { rows } = await run(withConfidentialityDefinition(view));
      marked += rows.filter((r) => r[PROJECT_SHARE_SOURCES[view].projectColumn] === 'FTU-052' && r.confidentialite === 'confidentiel').length;
    }
    expect(marked).toBeGreaterThan(0);
  });

  it.each(views)('%s: the server form names every table in schema keystone', (view) => {
    const q = withConfidentialityDefinition(view, 'keystone.');
    // CTEs of the definitions, set-returning functions and LATERAL subqueries are not tables.
    const notTables = new Set(['standing', 'lines', 'weighed', 'standard', 'docs', 'fam', 'generate_series', 'LATERAL']);
    for (const m of q.matchAll(/(?<!extract\(\w+ )\b(?:FROM|JOIN)\s+([A-Za-z_.]+)/g))
      if (!notTables.has(m[1])) expect(m[1].startsWith('keystone.'), `${view}: ${m[1]}`).toBe(true);
  });
});
