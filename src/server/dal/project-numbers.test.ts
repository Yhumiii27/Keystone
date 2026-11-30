// DK-3 (Vector D-3): numbers of the project chrono reserved without a project, against an in-memory demo database — the API
// (key per tool, 401 / 503 / 400 / 409, a retry gets the same number), the next number of the chrono (a reservation takes it, a
// later project goes beyond, and a reservation goes beyond the projects), the audit trail, the list (GET), and the reference query
// pub_numeros_projets.
import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
import { getDb, setDb } from '@/server/db/client';
import { openDatabase } from '@/server/db/open';
import { auditEntries, projectNumberReservations, projects } from '@/server/db/schema';
import { handleListProjectNumbers, handleReserveProjectNumber } from '@/server/api/project-numbers';
import { resetRateLimits } from '@/server/http/request-guard';
import { PUB_NUMEROS_PROJETS_COLUMNS, pubNumerosProjetsDefinition } from '@/server/publications/definitions';
import { createProject, nextProjectNumber } from './projects';
import { reserveProjectNumber } from './project-numbers';

const VECTOR_KEY = 'vector-key-0123456789';
const MODULUS_KEY = 'modulus-key-0123456789';
const URL_ = 'http://keystone.test/api/v1/project-numbers';
const post = (body: unknown, key: string | null = VECTOR_KEY) =>
  handleReserveProjectNumber(new Request(URL_, {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
  }));
const res = async (r: Response) => ({ status: r.status, body: await r.json() });
const newProject = (client: string) => createProject({
  name: 'DK-3 check', client, das: '2', machineType: 'EMP', currency: 'EUR', templateCode: 'EMP', categories: [{ name: 'Labor', type: 'labor', budget: 10 }],
  contingencyPct: 0, calendar: 'standard_5x8',
});
const num = (n: string) => +n.slice(1);

beforeAll(async () => {
  setDb(await openDatabase());
}, 60_000);

beforeEach(() => {
  resetRateLimits();
  vi.stubEnv('PROJECT_NUMBERS_KEYS', `vector=${VECTOR_KEY},modulus=${MODULUS_KEY}`);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/v1/project-numbers (DK-3)', () => {
  it('no key configured → 503; a key missing or unknown → 401; a bad body → 400', async () => {
    vi.stubEnv('PROJECT_NUMBERS_KEYS', '');
    const none = await post({ code_client: 'ABC', objet: 'x', reference: 'r' });
    expect([none.status, none.headers.get('retry-after')]).toEqual([503, '60']);
    vi.stubEnv('PROJECT_NUMBERS_KEYS', `vector=${VECTOR_KEY}`);
    for (const key of [null, 'wrong-key-0123456789', MODULUS_KEY]) expect((await post({ code_client: 'ABC', objet: 'x', reference: 'r' }, key)).status, String(key)).toBe(401);
    expect(await res(await post('not json'))).toEqual({ status: 400, body: { ok: false, error: 'Body is not JSON' } });
    expect(await res(await post({ code_client: 'A1', objet: 'x', reference: 'r' }))).toEqual({ status: 400, body: { ok: false, error: 'code_client must be three capital letters' } });
    expect(await (await getDb()).select().from(projectNumberReservations)).toEqual([]);
  });

  it('reserves the next number of the chrono; a retry gets the same; another client code on the same reference → 409', async () => {
    const db = await getDb();
    const next = await nextProjectNumber();
    const first = await res(await post({ code_client: 'hav', objet: 'Spare parts — pump kit', reference: 'DE-2026-0012', client: 'Port authority' }));
    expect(first).toMatchObject({ status: 201, body: { ok: true, reservation: { number: next, code: `HAV-${next.slice(1)}`, clientCode3: 'HAV', tool: 'vector', reference: 'DE-2026-0012' } } });
    const again = await res(await post({ code_client: 'HAV', objet: 'Spare parts — pump kit', reference: 'DE-2026-0012' }));
    expect(again).toMatchObject({ status: 200, body: { ok: true, duplicate: true, reservation: { number: next } } });
    expect((await res(await post({ code_client: 'XYZ', objet: 'x', reference: 'DE-2026-0012' }))).status).toBe(409);
    // The same reference from another tool is another reservation.
    const modulus = await res(await post({ code_client: 'HAV', objet: 'Offer B', reference: 'DE-2026-0012' }, MODULUS_KEY));
    expect(modulus.status).toBe(201);
    expect(num(modulus.body.reservation.number)).toBe(num(next) + 1);
    const audit = await db.select().from(auditEntries).where(eq(auditEntries.messageKey, 'project.numberReserved'));
    expect(audit.map((a) => [a.actorName, a.objectRef])).toEqual([['Vector', `HAV-${next.slice(1)}`], ['Modulus', modulus.body.reservation.code]]);
  });

  it('a later project goes beyond the reserved numbers, and a reservation beyond the projects', async () => {
    const db = await getDb();
    const reserved = (await db.select({ n: projectNumberReservations.number }).from(projectNumberReservations)).map((r) => num(r.n));
    const top = Math.max(...reserved);
    expect(num(await nextProjectNumber())).toBe(top + 1);
    const code = await newProject('Port authority');
    const [p] = await db.select({ number: projects.number }).from(projects).where(eq(projects.code, code));
    expect(num(p.number!)).toBe(top + 1);
    const r = await reserveProjectNumber('vector', { clientCode3: 'NGD', clientName: null, purpose: 'Liners', reference: 'DE-2026-0013' });
    expect(r.state).toBe('created');
    expect(num(r.reservation.number)).toBe(top + 2);
  });

  it('GET lists the reserved numbers, newest first, narrowed by tool', async () => {
    const get = (q = '', key = VECTOR_KEY) => handleListProjectNumbers(new Request(`${URL_}${q}`, { headers: { 'x-api-key': key } }));
    const all = await res(await get());
    expect(all.status).toBe(200);
    expect(all.body.reservations.map((r: { reference: string }) => r.reference)).toEqual(['DE-2026-0013', 'DE-2026-0012', 'DE-2026-0012']);
    expect((await res(await get('?tool=modulus'))).body.reservations).toHaveLength(1);
    expect((await get('?tool=arche')).status).toBe(400);
    expect((await get('', 'nope-nope-nope-nope')).status).toBe(401);
  });

  it('pub_numeros_projets: the contract’s columns, one row per reservation, never a project’s number', async () => {
    const db = await getDb();
    const r = await db.execute(sql.raw(pubNumerosProjetsDefinition()));
    expect((r as unknown as { fields: { name: string }[] }).fields.map((f) => f.name)).toEqual([...PUB_NUMEROS_PROJETS_COLUMNS]);
    const rows = r.rows as { numero: string; outil: string }[];
    expect(rows).toHaveLength(3);
    const projectNumbers = new Set((await db.select({ n: projects.number }).from(projects)).map((p) => p.n));
    expect(rows.filter((x) => projectNumbers.has(x.numero))).toEqual([]);
    for (const m of pubNumerosProjetsDefinition('keystone.').matchAll(/\b(?:FROM|JOIN)\s+([a-z_.]+)/g)) expect(m[1].startsWith('keystone.')).toBe(true);
  });

  it('the database refuses a code that does not follow the number', async () => {
    await expect((await getDb()).insert(projectNumberReservations).values({
      number: '#999', code: 'ABC-998', clientCode3: 'ABC', tool: 'vector', reference: 'bad', purpose: 'x',
    })).rejects.toThrow();
  });
});
