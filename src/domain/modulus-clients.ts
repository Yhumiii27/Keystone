// K-4 (Modulus, owner's answer D-16 of 30 Nov 2026: « Modulus doit être notre CRM »; docs/delivery-9/notes-k4-dk3.md): Keystone
// reads its clients in modulus.pub_clients (contract: Modulus docs/spec/07-crm.md § 5, reference query PUB_CLIENTS of its
// src/server/publications/definitions.ts). Pure rules: the parsing of a published row and the plan that turns a read into the
// changes of Keystone's `clients` table, which becomes a mirror written by the Modulus connector only
// (src/server/integrations/modulus/). One source per object: Keystone until MODULUS_SOURCE is switched on, Modulus afterwards.
//
// The plan: each published customer is matched to a Keystone client by its Modulus id (already linked), then by `code3`, then by
// name (the reprise of Modulus copied Keystone's name and code3, spec 07 § 6); an unmatched customer is added; a Keystone client
// Modulus does not publish (any more) is flagged « missing in Modulus », never deleted (its projects keep it). A customer whose
// name, code3 or subsidiary code would collide with another client is skipped and counted, never stored.

export type ModulusClientStatus = 'prospect' | 'client';
export type ModulusClientType = 'filiale' | 'site_minier' | 'externe';

/** One row of modulus.pub_clients, checked. */
export interface ModulusClientRecord {
  /** modulus.pub_clients.id — the customer's stable id in Modulus. */
  id: string;
  name: string;
  code3: string | null;
  subsidiaryCode: string | null;
  /** Modulus's business code (« MINE-KEREBA »), never changes. */
  code: string;
  type: ModulusClientType;
  status: ModulusClientStatus;
  archivedAt: Date | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Modulus's customer code (its vocab.ts customerCode). */
export const MODULUS_CODE_RE = /^[A-Z0-9][A-Z0-9-]{1,23}$/;
const CODE3 = /^[A-Z]{3}$/;
const TYPES: readonly ModulusClientType[] = ['filiale', 'site_minier', 'externe'];
const STATUSES: readonly ModulusClientStatus[] = ['prospect', 'client'];

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Parses one row (`to_jsonb` of the view: a new column at the end never breaks the read). Null when malformed. */
export function parseModulusClientRow(row: Record<string, unknown>): ModulusClientRecord | null {
  const id = str(row.id);
  const name = str(row.name);
  const code = str(row.code);
  const code3 = str(row.code3);
  const subsidiaryCode = str(row.filiale_code);
  const type = str(row.type) as ModulusClientType | null;
  const status = str(row.statut) as ModulusClientStatus | null;
  if (!id || !UUID_RE.test(id) || !name || name.length > 200 || !code || !MODULUS_CODE_RE.test(code)) return null;
  if ((code3 && !CODE3.test(code3)) || (subsidiaryCode && !CODE3.test(subsidiaryCode))) return null;
  if (!type || !TYPES.includes(type) || !status || !STATUSES.includes(status)) return null;
  const rawArchived = row.archive_le;
  const archivedAt = rawArchived == null || rawArchived === '' ? null : new Date(String(rawArchived));
  if (archivedAt && Number.isNaN(archivedAt.getTime())) return null;
  return { id: id.toLowerCase(), name, code3, subsidiaryCode, code, type, status, archivedAt };
}

/** Parses a whole read: the valid customers (one per id and per code) and the number of rows skipped. */
export function modulusClientSnapshot(rows: readonly Record<string, unknown>[]): { clients: ModulusClientRecord[]; skipped: number } {
  const out: ModulusClientRecord[] = [];
  const ids = new Set<string>();
  const codes = new Set<string>();
  let skipped = 0;
  for (const r of rows) {
    const c = parseModulusClientRow(r);
    if (!c || ids.has(c.id) || codes.has(c.code)) {
      skipped++;
      continue;
    }
    ids.add(c.id);
    codes.add(c.code);
    out.push(c);
  }
  return { clients: out, skipped };
}

/** A Keystone client as the plan reads it. */
export interface MirrorClient {
  id: string;
  name: string;
  code3: string | null;
  subsidiaryCode: string | null;
  isInternal: boolean;
  modulusId: string | null;
  modulusCode: string | null;
  modulusStatus: ModulusClientStatus | null;
  modulusArchivedAt: Date | null;
  modulusMissingSince: Date | null;
}

/** The values the mirror writes on a client from its Modulus customer. */
export interface MirrorValues {
  name: string;
  code3: string | null;
  subsidiaryCode: string | null;
  isInternal: boolean;
  modulusId: string;
  modulusCode: string;
  modulusStatus: ModulusClientStatus;
  modulusArchivedAt: Date | null;
}

export type MirrorChange =
  | { kind: 'create'; values: MirrorValues }
  /** `fields` = the values that change (none: only the read date moves). `identity` = name, code3 or subsidiary changed. */
  | { kind: 'update'; clientId: string; name: string; values: MirrorValues; fields: (keyof MirrorValues | 'modulusMissingSince')[]; identity: boolean }
  /** A Keystone client Modulus does not publish: flagged once (`modulusMissingSince`), never deleted. */
  | { kind: 'missing'; clientId: string; name: string };

export interface MirrorPlan {
  changes: MirrorChange[];
  /** Customers left out: their name, code3 or subsidiary code is another client's. */
  conflicts: { code: string; name: string; reason: 'name' | 'code3' | 'subsidiary' }[];
  matched: number;
}

const sameDate = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);
const nameKey = (s: string) => s.trim().toLowerCase();

/** Values of a customer on a client (`current` = the matched client, whose code3 is kept when Modulus has none). */
function valuesOf(c: ModulusClientRecord, current: MirrorClient | null): MirrorValues {
  return {
    name: c.name,
    code3: c.code3 ?? current?.code3 ?? null,
    subsidiaryCode: c.subsidiaryCode,
    // A subsidiary of the group is an internal client (R-190); clients.subsidiary_code requires is_internal.
    isInternal: c.type === 'filiale' || !!c.subsidiaryCode,
    modulusId: c.id,
    modulusCode: c.code,
    modulusStatus: c.status,
    modulusArchivedAt: c.archivedAt,
  };
}

/** The plan of one read (`existing` = every Keystone client). Order: the published order. */
export function planClientMirror(existing: readonly MirrorClient[], customers: readonly ModulusClientRecord[]): MirrorPlan {
  const byModulusId = new Map(existing.filter((c) => c.modulusId).map((c) => [c.modulusId!.toLowerCase(), c]));
  const used = new Set<string>();
  const match = (c: ModulusClientRecord): MirrorClient | null => {
    const linked = byModulusId.get(c.id);
    if (linked) return linked;
    const free = existing.filter((k) => !k.modulusId && !used.has(k.id));
    if (c.code3) {
      const byCode = free.find((k) => k.code3 === c.code3);
      if (byCode) return byCode;
    }
    return free.find((k) => nameKey(k.name) === nameKey(c.name)) ?? null;
  };
  const pairs: { c: ModulusClientRecord; k: MirrorClient | null }[] = [];
  // Linked clients first, so that a match by code or name never takes a client another customer is already linked to.
  for (const c of customers) if (byModulusId.has(c.id)) { const k = byModulusId.get(c.id)!; used.add(k.id); pairs.push({ c, k }); }
  for (const c of customers) {
    if (byModulusId.has(c.id)) continue;
    const k = match(c);
    if (k) used.add(k.id);
    pairs.push({ c, k });
  }
  pairs.sort((a, b) => customers.indexOf(a.c) - customers.indexOf(b.c));

  // Values held after the read by the clients the read leaves as they are (unmatched ones), then by each accepted change.
  const takenName = new Map<string, string>();
  const takenCode3 = new Map<string, string>();
  const takenSub = new Map<string, string>();
  const hold = (owner: string, v: { name: string; code3: string | null; subsidiaryCode: string | null }) => {
    takenName.set(nameKey(v.name), owner);
    if (v.code3) takenCode3.set(v.code3, owner);
    if (v.subsidiaryCode) takenSub.set(v.subsidiaryCode, owner);
  };
  for (const k of existing) if (!used.has(k.id)) hold(k.id, k);

  const changes: MirrorChange[] = [];
  const conflicts: MirrorPlan['conflicts'] = [];
  let matched = 0;
  for (const { c, k } of pairs) {
    const owner = k?.id ?? `new:${c.id}`;
    const values = valuesOf(c, k);
    const clash = (m: Map<string, string>, key: string | null) => (key ? (m.get(key) ?? owner) !== owner : false);
    const reason = clash(takenName, nameKey(values.name)) ? 'name' : clash(takenCode3, values.code3) ? 'code3' : clash(takenSub, values.subsidiaryCode) ? 'subsidiary' : null;
    if (reason) {
      conflicts.push({ code: c.code, name: c.name, reason });
      // The client keeps its values (it is left as it is by this read).
      if (k) hold(k.id, k);
      continue;
    }
    hold(owner, values);
    if (!k) {
      changes.push({ kind: 'create', values });
      continue;
    }
    matched++;
    const fields: (keyof MirrorValues | 'modulusMissingSince')[] = [];
    if (k.name !== values.name) fields.push('name');
    if (k.code3 !== values.code3) fields.push('code3');
    if (k.subsidiaryCode !== values.subsidiaryCode) fields.push('subsidiaryCode');
    if (k.isInternal !== values.isInternal) fields.push('isInternal');
    if (k.modulusId?.toLowerCase() !== values.modulusId) fields.push('modulusId');
    if (k.modulusCode !== values.modulusCode) fields.push('modulusCode');
    if (k.modulusStatus !== values.modulusStatus) fields.push('modulusStatus');
    if (!sameDate(k.modulusArchivedAt, values.modulusArchivedAt)) fields.push('modulusArchivedAt');
    if (k.modulusMissingSince) fields.push('modulusMissingSince');
    const identity = fields.some((f) => f === 'name' || f === 'code3' || f === 'subsidiaryCode' || f === 'isInternal');
    changes.push({ kind: 'update', clientId: k.id, name: k.name, values, fields, identity });
  }
  for (const k of existing) if (!used.has(k.id) && !k.modulusMissingSince) changes.push({ kind: 'missing', clientId: k.id, name: k.name });
  return { changes, conflicts, matched };
}

/**
 * K-4: may a project be created for this client? With the Modulus mirror on (`managed`), only a client Modulus publishes and has
 * not archived — a new client is created in Modulus. EN source message of the refusal, else null.
 */
export function clientChoiceRefusal(managed: boolean, client: { modulusId: string | null; modulusArchivedAt: Date | null } | null): string | null {
  if (!managed) return null;
  if (!client || !client.modulusId) return CLIENT_NOT_IN_MODULUS;
  if (client.modulusArchivedAt) return CLIENT_ARCHIVED_IN_MODULUS;
  return null;
}

/** EN source messages (French in src/i18n/extra/d9-modulus-clients.json). */
export const CLIENT_NOT_IN_MODULUS = 'Clients are managed in Modulus: choose a client Modulus publishes, or create it in Modulus first';
export const CLIENT_ARCHIVED_IN_MODULUS = 'This client is archived in Modulus';
export const CLIENT_MANAGED_IN_MODULUS = 'Clients are managed in Modulus: change this client in Modulus';
