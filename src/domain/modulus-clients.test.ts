// K-4 (Modulus D-16): the parsing of modulus.pub_clients rows and the plan of a read — match by Modulus id, then code3, then name;
// unmatched customers added; Keystone clients Modulus does not publish flagged (never deleted); collisions skipped.
import { describe, expect, it } from 'vitest';
import {
  CLIENT_ARCHIVED_IN_MODULUS, CLIENT_NOT_IN_MODULUS, clientChoiceRefusal, modulusClientSnapshot, parseModulusClientRow, planClientMirror, type MirrorClient,
} from './modulus-clients';

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (n: number, extra: Record<string, unknown> = {}) => ({
  id: uid(n), name: `Customer ${n}`, code3: null, filiale_code: null, code: `CUST-${n}`, type: 'externe', statut: 'prospect', archive_le: null, ...extra,
});
const ks = (id: string, name: string, extra: Partial<MirrorClient> = {}): MirrorClient => ({
  id, name, code3: null, subsidiaryCode: null, isInternal: false, modulusId: null, modulusCode: null, modulusStatus: null, modulusArchivedAt: null,
  modulusMissingSince: null, ...extra,
});

describe('parseModulusClientRow / modulusClientSnapshot', () => {
  it('reads a published row and refuses a malformed one', () => {
    expect(parseModulusClientRow(row(1, { code3: 'ABC', filiale_code: 'ABC', type: 'filiale', statut: 'client', archive_le: '2026-02-02T08:00:00+00:00' }))).toEqual({
      id: uid(1), name: 'Customer 1', code3: 'ABC', subsidiaryCode: 'ABC', code: 'CUST-1', type: 'filiale', status: 'client', archivedAt: new Date('2026-02-02T08:00:00Z'),
    });
    for (const bad of [{ id: 'x' }, { name: ' ' }, { code: 'bad code' }, { code3: 'ab' }, { type: 'other' }, { statut: 'lost' }, { archive_le: 'never' }])
      expect(parseModulusClientRow(row(2, bad)), JSON.stringify(bad)).toBeNull();
  });

  it('keeps one customer per id and per code, counts the rest as skipped', () => {
    const snap = modulusClientSnapshot([row(1), row(1), row(2, { code: 'CUST-1' }), row(3), { id: 'nope' }]);
    expect(snap.clients.map((c) => c.code)).toEqual(['CUST-1', 'CUST-3']);
    expect(snap.skipped).toBe(3);
  });
});

describe('planClientMirror', () => {
  const read = (...rows: Record<string, unknown>[]) => modulusClientSnapshot(rows).clients;

  it('matches by Modulus id, then code3, then name; adds the others; flags the clients Modulus does not publish', () => {
    const existing = [
      ks('k1', 'Linked', { modulusId: uid(1), modulusCode: 'CUST-1', modulusStatus: 'prospect' }),
      ks('k2', 'By code', { code3: 'BYC' }),
      ks('k3', 'by name '),
      ks('k4', 'Gone'),
    ];
    const plan = planClientMirror(existing, read(
      row(1, { name: 'Linked renamed', statut: 'client' }), row(2, { name: 'By code (Modulus)', code3: 'BYC' }), row(3, { name: 'BY NAME' }), row(4, { name: 'New one' }),
    ));
    expect(plan.matched).toBe(3);
    expect(plan.conflicts).toEqual([]);
    expect(plan.changes.map((c) => (c.kind === 'create' ? `create ${c.values.name}` : `${c.kind} ${c.clientId}`))).toEqual([
      'update k1', 'update k2', 'update k3', 'create New one', 'missing k4',
    ]);
    const k1 = plan.changes[0];
    expect(k1.kind === 'update' && k1.fields).toEqual(['name', 'modulusStatus']);
    expect(k1.kind === 'update' && k1.identity).toBe(true);
  });

  it('keeps a Keystone code3 when Modulus has none; a subsidiary is an internal client', () => {
    const plan = planClientMirror([ks('k1', 'Sub', { code3: 'SUB' })], read(row(1, { name: 'Sub', type: 'filiale', filiale_code: 'SUB' }), row(2, { name: 'Plain' })));
    const [sub] = plan.changes;
    expect(sub.kind === 'update' && sub.values).toMatchObject({ code3: 'SUB', subsidiaryCode: 'SUB', isInternal: true, modulusCode: 'CUST-1' });
    expect(plan.changes[1].kind === 'create' && plan.changes[1].values).toMatchObject({ code3: null, isInternal: false });
  });

  it('a read that changes nothing gives updates without fields; a missing client is flagged once', () => {
    const at = new Date('2026-11-30T10:00:00Z');
    const plan = planClientMirror(
      [ks('k1', 'Customer 1', { modulusId: uid(1), modulusCode: 'CUST-1', modulusStatus: 'prospect' }), ks('k2', 'Gone', { modulusMissingSince: at })],
      read(row(1)),
    );
    expect(plan.changes).toEqual([expect.objectContaining({ kind: 'update', clientId: 'k1', fields: [], identity: false })]);
  });

  it('skips a customer whose name or code is another client’s', () => {
    const plan = planClientMirror(
      [ks('k1', 'Taken name'), ks('k2', 'Other', { code3: 'TAK' })],
      read(row(1, { name: 'taken name', code3: 'XYZ' }), row(2, { name: 'Fresh', code3: 'TAK', code: 'FRESH' }), row(3, { name: 'Fresh', code: 'FRESH-2' })),
    );
    // Customer 1 matches k1 by name (no conflict); Customer 2 matches k2 by code3; the third takes the name « Fresh » now held.
    expect(plan.conflicts).toEqual([{ code: 'FRESH-2', name: 'Fresh', reason: 'name' }]);
  });
});

describe('clientChoiceRefusal', () => {
  it('lets anything through while Keystone is the source; with Modulus, only a published, active client', () => {
    expect(clientChoiceRefusal(false, null)).toBeNull();
    expect(clientChoiceRefusal(true, null)).toBe(CLIENT_NOT_IN_MODULUS);
    expect(clientChoiceRefusal(true, { modulusId: null, modulusArchivedAt: null })).toBe(CLIENT_NOT_IN_MODULUS);
    expect(clientChoiceRefusal(true, { modulusId: uid(1), modulusArchivedAt: new Date() })).toBe(CLIENT_ARCHIVED_IN_MODULUS);
    expect(clientChoiceRefusal(true, { modulusId: uid(1), modulusArchivedAt: null })).toBeNull();
  });
});
