import 'server-only';
// DK-3 (Vector, owner's answer D-3 of 30 Nov 2026; contract docs/delivery-9/notes-k4-dk3.md): the API another tool calls to reserve
// a number of the project chrono without a project, and to list the reserved numbers.
//   POST /api/v1/project-numbers   body `{ "code_client": "ABC", "objet": "…", "reference": "…", "client": "…"? }` (or the English
//                                  names clientCode3, purpose, reference, clientName)
//   GET  /api/v1/project-numbers   `?tool=vector|modulus` (optional): the reserved numbers, newest first
// Server to server: no viewer, no session (src/domain/auth.ts INBOUND_API_PATHS), no same-origin check; the caller is
// authenticated by its key — `Authorization: Bearer <key>` or `X-Api-Key: <key>` — and the key names the tool
// (PROJECT_NUMBERS_KEYS `vector=<key>,modulus=<key>`). Answers (JSON `{ ok, … }`, never cached):
//   429  too many requests from that address — Retry-After
//   503  no key configured, or the database unavailable — Retry-After
//   401  key missing or unknown (constant-time comparison)
//   413  body over 8 KB;  400  not JSON or not a valid request
//   201  { ok: true, reservation }                    a new number reserved
//   200  { ok: true, duplicate: true, reservation }   the tool's reference already holds this number (a retry)
//   409  { ok: false, error, reservation }            the tool's reference holds a number for another client code
// Nothing in a refusal echoes the key or the body.
import type { ReservationTool } from '@/domain/project-numbers';
import { isReservationTool, parseReservationRequest } from '@/domain/project-numbers';
import { getConfig } from '@/server/config';
import { listProjectNumberReservations, reserveProjectNumber } from '@/server/dal/project-numbers';
import { clientAddress, hitRateLimit } from '@/server/http/request-guard';
import { presentedKey, sameKey } from '@/server/integrations/cursus/events';
import { log, logError } from '@/server/log';

/** The endpoint's path (public in Entra mode: src/domain/auth.ts INBOUND_API_PATHS). */
export const PROJECT_NUMBERS_PATH = '/api/v1/project-numbers';
const MAX_BODY_BYTES = 8 * 1024;
const RETRY_AFTER_SEC = 60;

const json = (status: number, body: Record<string, unknown>, extra: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...extra } });
const unavailable = (error: string) => json(503, { ok: false, error }, { 'Retry-After': String(RETRY_AFTER_SEC) });

/** The tool whose key the caller presents, or null. Compares with every configured key (constant time each). */
export function callerTool(headers: Headers, keys: Partial<Record<ReservationTool, string>>): ReservationTool | null {
  const presented = presentedKey(headers);
  let tool: ReservationTool | null = null;
  for (const [t, k] of Object.entries(keys)) if (k && sameKey(presented, k) && isReservationTool(t)) tool = t;
  return tool;
}

/** Rate limit, keys configured, caller's key: the tool, or the refusal. */
function authenticate(request: Request): { tool: ReservationTool } | { refusal: Response } {
  const rate = hitRateLimit('reservations', clientAddress(request.headers));
  if (!rate.ok) return { refusal: json(429, { ok: false, error: 'Too many requests' }, { 'Retry-After': String(rate.retryAfterSec) }) };
  const keys = getConfig().projectNumbers.keys;
  if (!Object.keys(keys).length) {
    log.warn('Project number reservation refused: PROJECT_NUMBERS_KEYS is not set', { component: 'project-numbers' });
    return { refusal: unavailable('Reservations are not accepted yet') };
  }
  const tool = callerTool(request.headers, keys);
  if (!tool) return { refusal: json(401, { ok: false, error: 'Invalid API key' }) };
  return { tool };
}

/** POST: reserves the next number of the chrono for the calling tool. */
export async function handleReserveProjectNumber(request: Request): Promise<Response> {
  const auth = authenticate(request);
  if ('refusal' in auth) return auth.refusal;
  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return json(413, { ok: false, error: 'Body too large (8 KB at most)' });
  const text = await request.text().catch(() => null);
  if (text == null || Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) return json(413, { ok: false, error: 'Body too large (8 KB at most)' });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { ok: false, error: 'Body is not JSON' });
  }
  const parsed = parseReservationRequest(body);
  if (!parsed.ok) return json(400, { ok: false, error: parsed.error });
  try {
    const r = await reserveProjectNumber(auth.tool, parsed.value);
    if (r.state === 'conflict') return json(409, { ok: false, error: 'This reference already holds a number for another client code', reservation: r.reservation });
    if (r.state === 'existing') return json(200, { ok: true, duplicate: true, reservation: r.reservation });
    log.info('Project number reserved', { component: 'project-numbers', tool: auth.tool, number: r.reservation.number, code: r.reservation.code });
    return json(201, { ok: true, reservation: r.reservation });
  } catch (e) {
    logError('Project number reservation', e, { component: 'project-numbers', tool: auth.tool });
    return unavailable('Keystone cannot reserve a number now');
  }
}

/** GET: the reserved numbers (`?tool=` narrows to one tool). */
export async function handleListProjectNumbers(request: Request): Promise<Response> {
  const auth = authenticate(request);
  if ('refusal' in auth) return auth.refusal;
  const filter = new URL(request.url).searchParams.get('tool');
  if (filter != null && !isReservationTool(filter)) return json(400, { ok: false, error: 'Unknown tool' });
  try {
    return json(200, { ok: true, reservations: await listProjectNumberReservations(filter ?? undefined) });
  } catch (e) {
    logError('Project number list', e, { component: 'project-numbers', tool: auth.tool });
    return unavailable('Keystone cannot read the reserved numbers now');
  }
}
