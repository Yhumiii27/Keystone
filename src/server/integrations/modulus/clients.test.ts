// K-4 (Modulus D-16): the Modulus clients connector against an in-memory demo database — the source off (nothing read), a failed
// server read (no modulus schema: a state, nothing changed), the simulated source (Modulus's fictitious customers: the subsidiaries
// APM and SAI linked by code3, the others added, Keystone's clients flagged « not published by Modulus », never deleted, audited
// with the actor « Modulus »), a second read that changes nothing, the server source read through SQL (a `modulus` schema with the
// view pub_clients built in PGlite: a renamed customer, a collision skipped), keystone.pub_clients unchanged, and the client entry
// closed once MODULUS_SOURCE is on (a project takes a published, active client; the internal-client editor refused).
import { and, eq, isNull, sql } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
import { CLIENT_ARCHIVED_IN_MODULUS, CLIENT_MANAGED_IN_MODULUS, CLIENT_NOT_IN_MODULUS } from '@/domain/modulus-clients';
import { getDb, setDb } from '@/server/db/client';
import { openDatabase } from '@/server/db/open';
import { auditEntries, clients, projects } from '@/server/db/schema';
import { setProjectClientInternal } from '@/server/dal/internal-client';
import { createProject } from '@/server/dal/projects';
import { clientsFromModulus, modulusClientsSummary, refreshModulusClients } from './clients';
import { modulusCustomerHref } from './links';
import { SIMULATED_PUB_CLIENTS } from './simulation';

const newProject = (client: string) => createProject({
  name: 'K-4 check', client, das: '2', machineType: 'EMP', currency: 'EUR', templateCode: 'EMP', categories: [{ name: 'Labor', type: 'labor', budget: 10 }],
  contingencyPct: 0, calendar: 'standard_5x8',
});

/** Modulus's view as the shared server has it (schema `modulus`, the contract's columns), from literal rows. */
async function createModulusView(rows: readonly Record<string, unknown>[]) {
  const db = await getDb();
  const lit = `'${JSON.stringify(rows).replace(/'/g, "''")}'::jsonb`;
  await db.execute(sql.raw('create schema if not exists modulus'));
  await db.execute(sql.raw('drop view if exists modulus.pub_clients'));
  await db.execute(sql.raw(`create view modulus.pub_clients as select (x->>'id')::uuid as id, x->>'name' as name, x->>'code3' as code3,
    x->>'filiale_code' as filiale_code, x->>'code' as code, x->>'type' as type, x->>'statut' as statut, x->>'segment' as segment,
    x->>'pays' as pays, x->>'ville' as ville, coalesce(x->'sites', '[]'::jsonb) as sites, (x->>'archive_le')::timestamptz as archive_le,
    (x->>'maj_le')::timestamptz as maj_le from jsonb_array_elements(${lit}) x`));
}

let before: { id: string; name: string; code3: string | null }[];

beforeAll(async () => {
  setDb(await openDatabase());
  before = await (await getDb()).select({ id: clients.id, name: clients.name, code3: clients.code3 }).from(clients);
}, 60_000);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Modulus clients connector (K-4)', () => {
  it('reads nothing while off (the default): Keystone stays the source', async () => {
    expect(clientsFromModulus()).toBe(false);
    expect(await refreshModulusClients()).toEqual({ state: 'off' });
    expect(modulusClientsSummary({ state: 'off' })).toBe('Modulus clients connector off');
  });

  it('a failed server read (view missing) is a state and changes nothing', async () => {
    const r = await refreshModulusClients({ source: 'server' });
    expect(r.state).toBe('failed');
    const after = await (await getDb()).select({ id: clients.id, name: clients.name, code3: clients.code3 }).from(clients);
    expect(after).toEqual(before);
  });

  it('the simulation links the subsidiaries, adds Modulus’s customers and flags the others (never deleted), audited', async () => {
    const db = await getDb();
    const r = await refreshModulusClients({ source: 'simulation' });
    const linked = before.filter((c) => c.code3 === 'APM' || c.code3 === 'SAI').length;
    expect(r).toEqual({ state: 'done', source: 'simulation', read: SIMULATED_PUB_CLIENTS.length, created: SIMULATED_PUB_CLIENTS.length - linked, updated: linked, missing: before.length - linked, conflicts: 0, skipped: 0 });
    const rows = await db.select().from(clients);
    expect(rows.length).toBe(before.length + SIMULATED_PUB_CLIENTS.length - linked);
    const apm = rows.find((c) => c.code3 === 'APM')!;
    expect(apm).toMatchObject({ name: 'Atlas Process Maroc', modulusCode: 'APM', modulusStatus: 'client', isInternal: true, subsidiaryCode: 'APM', modulusMissingSince: null });
    expect(before.some((c) => c.id === apm.id)).toBe(true);
    expect(rows.find((c) => c.name === 'Port authority')).toMatchObject({ modulusId: null, code3: 'HAV' });
    expect(rows.find((c) => c.name === 'Port authority')!.modulusMissingSince).not.toBeNull();
    expect(rows.find((c) => c.modulusCode === 'TROIS-PUITS')!.modulusArchivedAt).not.toBeNull();
    const audit = await db.select().from(auditEntries).where(and(eq(auditEntries.actorName, 'Modulus'), eq(auditEntries.messageKey, 'client.modulusAdded')));
    expect(audit.length).toBe(r.state === 'done' ? r.created : -1);
  });

  it('a second read changes nothing', async () => {
    const r = await refreshModulusClients({ source: 'simulation' });
    expect(r).toMatchObject({ state: 'done', created: 0, updated: 0, missing: 0, conflicts: 0 });
    expect(modulusClientsSummary(r)).toBe(`${SIMULATED_PUB_CLIENTS.length} clients read · 0 added · 0 updated · 0 missing in Modulus (simulated)`);
  });

  it('the server source reads modulus.pub_clients through SQL: a rename follows, a name already another client’s is skipped', async () => {
    const db = await getDb();
    const renamed = SIMULATED_PUB_CLIENTS.map((r) => (r.code === 'VELDSPAR' ? { ...r, name: 'Veldspar Quarries (Pty)' } : r));
    await createModulusView([...renamed, { ...SIMULATED_PUB_CLIENTS[8], id: '0d0c1a5e-0000-4000-8000-000000000099', code: 'CLASH', name: 'Mine de Kopano' }]);
    const r = await refreshModulusClients({ source: 'server' });
    expect(r).toMatchObject({ state: 'done', source: 'server', created: 0, updated: 1, conflicts: 1 });
    const [v] = await db.select().from(clients).where(eq(clients.modulusCode, 'VELDSPAR'));
    expect(v.name).toBe('Veldspar Quarries (Pty)');
    expect(await db.select().from(clients).where(eq(clients.modulusCode, 'CLASH'))).toEqual([]);
  });

  it('keystone.pub_clients keeps its contract (id, name, code3, filiale_code)', async () => {
    const r = await (await getDb()).execute(sql.raw('select * from pub_clients limit 1'));
    expect((r as unknown as { fields: { name: string }[] }).fields.map((f) => f.name)).toEqual(['id', 'name', 'code3', 'filiale_code']);
  });

  it('with MODULUS_SOURCE on, a project takes a client Modulus publishes, not archived; the client editor is refused', async () => {
    vi.stubEnv('MODULUS_SOURCE', 'simulation');
    expect(clientsFromModulus()).toBe(true);
    const db = await getDb();
    const count = async () => (await db.select({ id: clients.id }).from(clients)).length;
    const n = await count();
    await expect(newProject('A brand new client')).rejects.toThrow(CLIENT_NOT_IN_MODULUS);
    await expect(newProject('Port authority')).rejects.toThrow(CLIENT_NOT_IN_MODULUS);
    await expect(newProject('Carrière des Trois Puits')).rejects.toThrow(CLIENT_ARCHIVED_IN_MODULUS);
    expect(await count()).toBe(n);
    const code = await newProject('Mine de Kéréba');
    const [p] = await db.select({ clientId: projects.clientId }).from(projects).where(eq(projects.code, code));
    const [k] = await db.select({ id: clients.id }).from(clients).where(and(eq(clients.modulusCode, 'MINE-KEREBA'), isNull(clients.modulusArchivedAt)));
    expect(p.clientId).toBe(k.id);
    await expect(setProjectClientInternal('HLT-026', { isInternal: true, subsidiaryCode: 'APM' }, { name: 'Hélène Marchetti', role: 'director' })).rejects.toThrow(CLIENT_MANAGED_IN_MODULUS);
  });

  it('deep links open the customer’s sheet in Modulus', () => {
    expect(modulusCustomerHref('http://localhost:3800/', 'MINE-KEREBA')).toBe('http://localhost:3800/customers/MINE-KEREBA');
  });
});
