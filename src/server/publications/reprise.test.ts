// DI-K2 / DI-K3 (Ingenium, validated by the owner on 1 Dec 2026): the reference queries Matrix applies as keystone.pub_reprise_*
// (temporary takeover views, one reader ingenium_app) and keystone.pub_equipements_projet, run on a migrated, seeded PGlite.
import { sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { setDb } from '@/server/db/client';
import { openDatabase } from '@/server/db/open';
import type { DB } from '@/server/db/types';
import {
  INGENIUM_PUBLICATION_READERS, PUB_EQUIPEMENTS_PROJET_COLUMNS, PUB_REPRISE_COLUMNS, pubEquipementsProjetDefinition, REPRISE_DEFINITIONS,
} from './definitions';

let db: DB;
type Row = Record<string, unknown>;
const run = async (q: string) => {
  const r = await db.execute(sql.raw(q));
  return { rows: r.rows as Row[], fields: (r as unknown as { fields: { name: string }[] }).fields.map((f) => f.name) };
};
const data = (r: Row) => r.donnees as Record<string, unknown>;

/** Natures each view publishes (the shapes asked in Ingenium's docs/DEMANDES.md § DI-K2). */
const NATURES: Record<keyof typeof REPRISE_DEFINITIONS, string[]> = {
  pub_reprise_registre_ingenierie: ['regle', 'entree', 'livrable', 'liste', 'controle', 'changement'],
  pub_reprise_pid: ['feuille', 'repere', 'etape'],
  pub_reprise_articles: ['article', 'equivalent', 'structure', 'rechange'],
  pub_reprise_nomenclatures: ['ligne', 'racine', 'comparaison'],
  pub_reprise_plans: ['plan', 'revision'],
  pub_reprise_pack: ['liste_type', 'equipement', 'type_document'],
  pub_reprise_interfaces: ['interface'],
  pub_reprise_ce: ['exigence', 'dossier'],
};

beforeAll(async () => {
  db = await openDatabase();
  setDb(db);
}, 60_000);

describe.each(Object.entries(REPRISE_DEFINITIONS))('%s (DI-K2)', (view, definition) => {
  it('columns nature, projet_code, keystone_id, donnees, confidentialite; only the natures of the contract', async () => {
    const { rows, fields } = await run(definition());
    expect(fields).toEqual([...PUB_REPRISE_COLUMNS]);
    const natures = new Set(rows.map((r) => r.nature as string));
    for (const n of natures) expect(NATURES[view as keyof typeof NATURES]).toContain(n);
    for (const r of rows) {
      expect(typeof r.donnees === 'object' && r.donnees !== null, `${view} ${r.nature}`).toBe(true);
      // The level follows the project: null outside a project, normal | confidentiel inside.
      if (r.projet_code == null) expect(r.confidentialite).toBeNull();
      else expect(['normal', 'confidentiel']).toContain(r.confidentialite);
    }
  });

  it('the server form names every table in schema keystone', () => {
    const q = definition('keystone.');
    for (const m of q.matchAll(/\b(?:FROM|JOIN)\s+([a-z_.]+)\b(?!\s*\()/g)) expect(m[1].startsWith('keystone.'), m[1]).toBe(true);
  });

  it('one reader, ingenium_app', () => {
    expect(INGENIUM_PUBLICATION_READERS[view as keyof typeof REPRISE_DEFINITIONS]).toEqual(['ingenium_app']);
  });
});

describe('contents of the takeover views', () => {
  it('register: every nature of HLT-026, deliverables are distributed discipline records, check numbers C-nn', async () => {
    const { rows } = await run(REPRISE_DEFINITIONS.pub_reprise_registre_ingenierie());
    const hlt = rows.filter((r) => r.projet_code === 'HLT-026');
    expect(new Set(hlt.map((r) => r.nature))).toEqual(new Set(['entree', 'livrable', 'liste', 'controle', 'changement']));
    expect(rows.some((r) => r.nature === 'regle' && r.projet_code == null)).toBe(true);
    for (const r of rows.filter((x) => x.nature === 'livrable')) {
      expect(['process', 'meca', 'elec', 'auto']).toContain(data(r).discipline);
      expect((data(r).destinataires as string[]).length).toBeGreaterThan(0);
    }
    for (const r of rows.filter((x) => x.nature === 'controle')) expect(data(r).numero).toMatch(/^C-[0-9]{2,4}$/);
    for (const r of rows.filter((x) => x.nature === 'entree')) expect(data(r).fournisseur).toBeTruthy();
  });

  it('P&ID: each tag and step names its sheet; Keystone step positions 0 to 4', async () => {
    const { rows } = await run(REPRISE_DEFINITIONS.pub_reprise_pid());
    const sheets = new Set(rows.filter((r) => r.nature === 'feuille').map((r) => `${r.projet_code} ${data(r).numero}`));
    expect(sheets.size).toBeGreaterThan(0);
    for (const r of rows.filter((x) => x.nature !== 'feuille')) expect(sheets.has(`${r.projet_code} ${data(r).feuille}`)).toBe(true);
    for (const r of rows.filter((x) => x.nature === 'etape')) expect([0, 1, 2, 3, 4]).toContain(data(r).position);
  });

  it('parts: never a price', async () => {
    const { rows } = await run(REPRISE_DEFINITIONS.pub_reprise_articles());
    expect(rows.filter((r) => r.nature === 'article').length).toBeGreaterThan(0);
    for (const r of rows) for (const k of Object.keys(data(r))) expect(k).not.toMatch(/pri[cx]|eur/);
  });

  it('drawings: superseded revisions name a published drawing', async () => {
    const { rows } = await run(REPRISE_DEFINITIONS.pub_reprise_plans());
    const plans = new Set(rows.filter((r) => r.nature === 'plan').map((r) => data(r).numero));
    expect(plans.size).toBeGreaterThan(0);
    for (const r of rows.filter((x) => x.nature === 'revision')) expect(plans.has(data(r).plan)).toBe(true);
  });

  it('confidential projects are published with their level (the reader filters on membership)', async () => {
    const all = (await Promise.all(Object.values(REPRISE_DEFINITIONS).map((d) => run(d())))).flatMap((r) => r.rows);
    const { rows: conf } = await run(`select code from projects where confidentiality = 'confidential'`);
    const codes = new Set(conf.map((r) => r.code));
    for (const r of all.filter((x) => codes.has(x.projet_code))) expect(r.confidentialite).toBe('confidentiel');
  });
});

describe('pub_equipements_projet (DI-K3, R-185)', () => {
  it('columns in contract order; refs EQ-nn, quantities ≥ 1, one row per equipment line', async () => {
    const { rows, fields } = await run(pubEquipementsProjetDefinition());
    expect(fields).toEqual([...PUB_EQUIPEMENTS_PROJET_COLUMNS]);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.ref).toMatch(/^EQ-[0-9]{2,}$/);
      expect(Number(r.quantite)).toBeGreaterThanOrEqual(1);
    }
    const { rows: n } = await run(`select count(*)::int as n from project_equipments`);
    expect(rows.length).toBe(n[0].n);
    expect(new Set(rows.map((r) => `${r.projet_code} ${r.ref}`)).size).toBe(rows.length);
  });

  it('the server form names every table in schema keystone; reader ingenium_app', () => {
    const q = pubEquipementsProjetDefinition('keystone.');
    for (const m of q.matchAll(/\b(?:FROM|JOIN)\s+([a-z_.]+)\b(?!\s*\()/g)) expect(m[1].startsWith('keystone.'), m[1]).toBe(true);
    expect(INGENIUM_PUBLICATION_READERS.pub_equipements_projet).toEqual(['ingenium_app']);
  });
});
