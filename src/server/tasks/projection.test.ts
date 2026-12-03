// Contract taches-v1 (Norma 2.4): the projection published_tasks rebuilt from « My tasks » and « My approvals » on a migrated,
// seeded PGlite (demo data set; FTU-052 is the confidential R&D project), and the reference query keystone.pub_taches read on it.
import { eq, sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { rowProblems } from '@norma/charte/ds/task-rules';
import { setDb } from '@/server/db/client';
import { openDatabase } from '@/server/db/open';
import { approvalDelegations, persons, publishedTasks, users } from '@/server/db/schema';
import type { DB } from '@/server/db/types';
import { PUB_TACHES_COLUMNS, pubTachesDefinition } from '@/server/publications/definitions';
import { rebuildPublishedTasks } from './projection';

let db: DB;
type Row = Record<string, unknown>;
const run = async (q: string) => {
  const r = await db.execute(sql.raw(q));
  return { rows: r.rows as Row[], fields: (r as unknown as { fields: { name: string }[] }).fields.map((f) => f.name) };
};
const oid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const personOf = async (role: string) => {
  const [u] = await db.select({ id: users.id, personId: users.personId, name: persons.fullName }).from(users).innerJoin(persons, eq(persons.id, users.personId))
    .where(eq(users.personaRole, role));
  return u;
};

beforeAll(async () => {
  db = await openDatabase();
  setDb(db);
}, 60_000);

describe('published_tasks (contract taches-v1)', () => {
  it('publishes nothing before the recipients are known to Clavis, then the contract columns in order', async () => {
    await rebuildPublishedTasks(new Date(), db);
    expect((await db.select().from(publishedTasks)).length).toBeGreaterThan(0);
    const before = await run(pubTachesDefinition());
    expect(before.fields).toEqual([...PUB_TACHES_COLUMNS]);
    expect(before.rows).toEqual([]);
  });

  it('every published row passes the contract checks; My tasks and My approvals both published', async () => {
    const accounts = await db.select({ id: users.id }).from(users).orderBy(users.sortOrder);
    for (const [i, a] of accounts.entries()) await db.update(users).set({ entraObjectId: oid(i + 1) }).where(eq(users.id, a.id));
    const r = await rebuildPublishedTasks(new Date(), db);
    expect(r.published).toBeGreaterThan(0);
    const { rows } = await run(pubTachesDefinition());
    expect(rows.length).toBe(r.published);
    for (const row of rows) {
      const shaped = {
        ...row, personne_id: String(row.personne_id), echeance: row.echeance ? String(row.echeance).slice(0, 10) : null,
        maj_le: new Date(row.maj_le as string).toISOString(),
      };
      expect(rowProblems(shaped as never), String(row.tache_id)).toEqual([]);
      expect(row.outil).toBe('keystone');
      expect(row.decision_a_distance).toBe(false);
      expect(String(row.lien)).toMatch(/^https?:\/\/[^/]+\//);
    }
    // « My tasks »: open tasks with their due date; « My approvals »: the director's purchase order on Harbor Line.
    expect(rows.some((x) => x.nature === 'tache' && x.type === 'task' && x.echeance != null)).toBe(true);
    const director = await personOf('director');
    const [{ oid: dirOid }] = await db.select({ oid: users.entraObjectId }).from(users).where(eq(users.personId, director.personId));
    const po = rows.find((x) => x.tache_id === 'po:PO-1082' && x.personne_id === dirOid);
    expect(po).toMatchObject({ nature: 'approbation', type: 'po', type_libelle_en: 'Purchase order', etat: 'a_faire', projet: 'HLT-026', objet_ref: 'PO-1082' });
    expect(po!.type_libelle).not.toBe('Purchase order');
    expect(po!.actions).toEqual(['ouvrir', 'approuver', 'refuser']);
  });

  it('a confidential project’s rows are sensitive; a Codex document is titled by its number', async () => {
    const { rows } = await run(pubTachesDefinition());
    const ftu = rows.filter((x) => x.projet === 'FTU-052');
    expect(ftu.every((x) => x.sensible === true)).toBe(true);
    expect(rows.filter((x) => x.projet === 'HLT-026').every((x) => x.sensible === false)).toBe(true);
    for (const d of rows.filter((x) => x.type === 'doc')) expect(String(d.titre)).toContain(String(d.objet_ref));
  });

  it('R-051: a substitute receives the approver’s approvals on their behalf; the rows follow the delegation', async () => {
    const director = await personOf('director');
    const member = await personOf('member');
    // The test clock is Fri 25 Sep 2026 (vitest.config.ts): a period around it.
    await db.insert(approvalDelegations).values({ approverUserId: director.id, substituteUserId: member.id, startsOn: '2026-09-01', endsOn: '2026-10-31', createdByName: 'Test' });
    await rebuildPublishedTasks(new Date(), db);
    const { rows } = await run(pubTachesDefinition());
    const [{ oid: dirOid }] = await db.select({ oid: users.entraObjectId }).from(users).where(eq(users.id, director.id));
    const [{ oid: memOid }] = await db.select({ oid: users.entraObjectId }).from(users).where(eq(users.id, member.id));
    const stand = rows.filter((x) => x.personne_id === memOid && x.pour_le_compte_de === dirOid);
    expect(stand.map((x) => x.tache_id)).toContain('po:PO-1082');
    expect(stand.every((x) => x.nature === 'approbation')).toBe(true);
  });

  it('a second rebuild with nothing changed changes no row (maj_le kept)', async () => {
    const before = await db.select().from(publishedTasks);
    const r = await rebuildPublishedTasks(new Date(Date.now() + 60_000), db);
    expect(r.changed).toBe(0);
    const after = await db.select().from(publishedTasks);
    expect(after.map((x) => x.updatedAt.getTime()).sort()).toEqual(before.map((x) => x.updatedAt.getTime()).sort());
  });

  it('the server form names every table in schema keystone', () => {
    const q = pubTachesDefinition('keystone.');
    for (const m of q.matchAll(/\b(?:FROM|JOIN)\s+([a-z_.]+)/g)) expect(m[1].startsWith('keystone.'), m[1]).toBe(true);
  });
});
