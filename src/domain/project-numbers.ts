// DK-3 (Vector, owner's answer D-3 of 30 Nov 2026; docs/delivery-9/notes-k4-dk3.md): a number of the project chrono reserved
// without a managed project — a spare part sold by a Modulus offer carries a project number « #nnn » and a code « ABC-nnn » taken
// from Keystone's chrono, never reused by a later project. Pure rules: the request a tool sends, its checks, the tools allowed.
// The reservation itself is written by src/server/dal/project-numbers.ts in the same transaction and with the same allocation
// (`allocateProjectIdentity`) as a project creation.

/** The tools allowed to reserve a number (the key they present names them: PROJECT_NUMBERS_KEYS). */
export const RESERVATION_TOOLS = ['vector', 'modulus'] as const;
export type ReservationTool = (typeof RESERVATION_TOOLS)[number];
export const isReservationTool = (v: unknown): v is ReservationTool => typeof v === 'string' && (RESERVATION_TOOLS as readonly string[]).includes(v);

/** Longest reference of the tool's record (Vector request id, Modulus deal « AF-2026-0042 / B »…) and purpose. */
export const MAX_RESERVATION_REFERENCE = 80;
export const MAX_RESERVATION_PURPOSE = 200;
export const MAX_RESERVATION_CLIENT = 200;

export interface ReservationRequest {
  /** Three-letter client code the project code starts with (« ABC » of « ABC-047 »). */
  clientCode3: string;
  /** The client's name as the tool knows it (displayed as typed); optional. */
  clientName: string | null;
  /** What the number is for (« Spare parts — crusher liners »), displayed as typed. */
  purpose: string;
  /** The tool's own reference (request id, deal and offer): one reservation per tool and reference (a retry gets the same one). */
  reference: string;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/**
 * Reads the JSON body of POST /api/v1/project-numbers: `{ code_client, objet, reference, client? }` (French names of the
 * request, as in Vector's draft) or the English names `{ clientCode3, purpose, reference, clientName? }`. EN source messages.
 */
export function parseReservationRequest(body: unknown): { ok: true; value: ReservationRequest } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Body must be a JSON object' };
  const b = body as Record<string, unknown>;
  const clientCode3 = text(b.code_client ?? b.clientCode3).toUpperCase();
  const purpose = text(b.objet ?? b.purpose);
  const reference = text(b.reference);
  const clientName = text(b.client ?? b.clientName) || null;
  if (!/^[A-Z]{3}$/.test(clientCode3)) return { ok: false, error: 'code_client must be three capital letters' };
  if (!purpose) return { ok: false, error: 'objet is required' };
  if (purpose.length > MAX_RESERVATION_PURPOSE) return { ok: false, error: `objet: ${MAX_RESERVATION_PURPOSE} characters at most` };
  if (!reference) return { ok: false, error: 'reference is required' };
  if (reference.length > MAX_RESERVATION_REFERENCE) return { ok: false, error: `reference: ${MAX_RESERVATION_REFERENCE} characters at most` };
  if (clientName && clientName.length > MAX_RESERVATION_CLIENT) return { ok: false, error: `client: ${MAX_RESERVATION_CLIENT} characters at most` };
  return { ok: true, value: { clientCode3, clientName, purpose, reference } };
}

/**
 * The keys of PROJECT_NUMBERS_KEYS: `vector=<key>,modulus=<key>` (one key per tool, 16 characters at least). Returns the map or
 * the EN source message of the first problem.
 */
export function parseReservationKeys(raw: string): { ok: true; keys: Partial<Record<ReservationTool, string>> } | { ok: false; error: string } {
  const keys: Partial<Record<ReservationTool, string>> = {};
  for (const part of raw.split(',').map((p) => p.trim()).filter(Boolean)) {
    const eq = part.indexOf('=');
    const tool = eq > 0 ? part.slice(0, eq).trim().toLowerCase() : '';
    const key = eq > 0 ? part.slice(eq + 1).trim() : '';
    if (!isReservationTool(tool)) return { ok: false, error: `must be "<tool>=<key>" pairs separated by commas, tool among ${RESERVATION_TOOLS.join(', ')}` };
    if (key.length < 16) return { ok: false, error: `the key of ${tool} must be at least 16 characters` };
    if (keys[tool]) return { ok: false, error: `names ${tool} twice` };
    keys[tool] = key;
  }
  if (new Set(Object.values(keys)).size !== Object.keys(keys).length) return { ok: false, error: 'gives two tools the same key' };
  return { ok: true, keys };
}

/** A reserved number as the API answers it (and pub_numeros_projets publishes it). */
export interface ProjectNumberReservation {
  number: string;
  code: string;
  clientCode3: string;
  clientName: string | null;
  tool: ReservationTool;
  reference: string;
  purpose: string;
  reservedAt: string;
}
