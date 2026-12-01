import 'server-only';
// Deposit of a document Keystone generated in Codex (audit of 1 Dec 2026; R-158 lot B): Codex's only write endpoint for another
// tool, `POST /api/documents` (Codex docs/api.md « POST /api/documents — dépôt d'un document par une application du groupe »).
// One call = one NEW document, born a draft A.1 that its owner submits to a circuit in Codex; Codex answers its identifier.
// Replayable: the same `sourceRef` with the same file answers the document already created (200 `replayed`). Each call is
// signed again (Codex refuses a signed request it already received). One attempt per delivery: the outbox and the job
// "codex-outbox" retry.
import { createHash, createHmac, randomUUID } from 'node:crypto';

export interface CodexDepositMeta {
  /** `keystone:<reference>`, unique: it makes the call replayable. */
  sourceRef: string;
  title: string;
  typeCode: string;
  department: string;
  /** The owner's matricule (EMP-…), the person number common to the tools. */
  ownerMatricule: string;
  projectCode?: string | null;
  comment?: string;
}

export interface CodexDepositFile {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

export type CodexDepositResult = { ok: true; id: string; href: string | null; replayed: boolean } | { ok: false; error: string };

/** v1=<hex HMAC-SHA256(secret, "<timestamp>." + body)> (Codex src/lib/server-auth.ts). */
export function codexSignature(secret: string, timestamp: number, body: Uint8Array): string {
  return `v1=${createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest('hex')}`;
}

/** The `meta` part sent to Codex (attachment `project` with the project's code, else the company's). */
export function depositMetaOf(meta: CodexDepositMeta, sha256: string): Record<string, unknown> {
  return {
    sourceRef: meta.sourceRef, title: meta.title, typeCode: meta.typeCode, department: meta.department, ownerMatricule: meta.ownerMatricule,
    ...(meta.projectCode ? { attachment: 'project', projectCode: meta.projectCode } : { attachment: 'none' }),
    ...(meta.comment ? { comment: meta.comment } : {}),
    sha256,
  };
}

type CodexAnswer = { id?: string; href?: string; replayed?: boolean; error?: string; issues?: { field?: string; message?: string; code?: string }[] } | null;

const refusal = (b: CodexAnswer, status: number) =>
  (b?.issues ?? []).map((i) => [i.field, i.message ?? i.code].filter(Boolean).join(': ')).filter(Boolean).join(' ; ') || b?.error || `HTTP ${status}`;

/** One deposit; never throws (every failure is a result with its message, kept on the outbox entry). */
export async function depositToCodex({ base, token, secret, meta, file, fetchImpl = fetch, now = () => Date.now() }: {
  base: string; token: string | null; secret: string | null; meta: CodexDepositMeta; file: CodexDepositFile; fetchImpl?: typeof fetch; now?: () => number;
}): Promise<CodexDepositResult> {
  const sha256 = createHash('sha256').update(file.bytes).digest('hex');
  const form = new FormData();
  form.set('meta', JSON.stringify(depositMetaOf(meta, sha256)));
  form.set('file', new Blob([file.bytes as BlobPart], { type: file.mime || 'application/octet-stream' }), file.name);
  // The signature covers the exact bytes sent: the multipart body is built once, signed, then sent as is.
  const encoded = new Response(form);
  const body = new Uint8Array(await encoded.arrayBuffer());
  const headers: Record<string, string> = { 'content-type': encoded.headers.get('content-type')!, accept: 'application/json', 'x-request-id': `keystone-${randomUUID()}` };
  if (token) headers.authorization = `Bearer ${token}`;
  if (secret) {
    const ts = Math.floor(now() / 1000);
    headers['x-codex-timestamp'] = String(ts);
    headers['x-codex-signature'] = codexSignature(secret, ts, body);
  }
  try {
    const res = await fetchImpl(`${base}/api/documents`, { method: 'POST', headers, body, signal: AbortSignal.timeout(60_000) });
    const answer = (await res.json().catch(() => null)) as CodexAnswer;
    if ((res.status === 200 || res.status === 201) && typeof answer?.id === 'string')
      return { ok: true, id: answer.id, href: typeof answer.href === 'string' ? answer.href : null, replayed: answer.replayed === true };
    if (res.status === 409) return { ok: false, error: `Codex POST /api/documents → 409: another file was already deposited under ${meta.sourceRef} (${answer?.id ?? '?'})` };
    return { ok: false, error: `Codex POST /api/documents → ${res.status}: ${refusal(answer, res.status)}` };
  } catch (e) {
    return { ok: false, error: `Codex could not be reached (${e instanceof Error ? e.message : String(e)})` };
  }
}
