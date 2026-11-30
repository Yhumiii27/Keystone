import 'server-only';
// DK-3 (Vector, owner's answer D-3 of 30 Nov 2026; docs/delivery-9/notes-k4-dk3.md): numbers of the project chrono reserved
// without a managed project. A reservation takes the next number exactly as a project creation does — `allocateProjectIdentity`
// over the numbers and codes of the projects AND of the reservations, inside a write transaction (SERIALIZABLE and Keystone's
// write lock, R-010) — so a later project never reuses it, and a reservation never takes a project's number. Never updated nor
// deleted; one reservation per tool and reference (a retry of the tool gets the same number). The tool's call:
// POST /api/v1/project-numbers (src/server/api/project-numbers.ts); the list: GET of the same path, and the reference query
// pub_numeros_projets (src/server/publications/definitions.ts).
import { and, asc, eq } from 'drizzle-orm';
import { allocateProjectIdentity } from '@/domain/lifecycle';
import type { ProjectNumberReservation, ReservationRequest, ReservationTool } from '@/domain/project-numbers';
import { systemMessage } from '@/domain/system-messages';
import { getDb } from '@/server/db/client';
import { writeAudit } from '@/server/db/helpers';
import { projectNumberReservations, projects } from '@/server/db/schema';
import type { DB, Tx } from '@/server/db/types';

type Q = DB | Tx;

/**
 * Numbers and codes no new project may take: the projects' and the reserved ones (DK-3). Analytic codes: the projects' only (a
 * reservation has none). Read in the caller's transaction.
 */
export async function takenProjectIdentities(q: Q): Promise<{ numbers: string[]; codes: string[]; analytics: string[] }> {
  const [ps, rs] = await Promise.all([
    q.select({ code: projects.code, number: projects.number, analytic: projects.analyticCode }).from(projects),
    q.select({ code: projectNumberReservations.code, number: projectNumberReservations.number }).from(projectNumberReservations),
  ]);
  return {
    numbers: [...ps.map((p) => p.number), ...rs.map((r) => r.number)].filter((n): n is string => !!n),
    codes: [...ps.map((p) => p.code), ...rs.map((r) => r.code)],
    analytics: ps.map((p) => p.analytic).filter((a): a is string => !!a),
  };
}

const columns = {
  number: projectNumberReservations.number, code: projectNumberReservations.code, clientCode3: projectNumberReservations.clientCode3,
  clientName: projectNumberReservations.clientName, tool: projectNumberReservations.tool, reference: projectNumberReservations.reference,
  purpose: projectNumberReservations.purpose, reservedAt: projectNumberReservations.reservedAt,
};
type Stored = Omit<ProjectNumberReservation, 'reservedAt'> & { reservedAt: Date };

const view = (r: Stored): ProjectNumberReservation => ({ ...r, reservedAt: r.reservedAt.toISOString() });

export type ReservationResult =
  | { state: 'created'; reservation: ProjectNumberReservation }
  /** The tool already reserved a number for this reference: the same reservation (idempotent retry). */
  | { state: 'existing'; reservation: ProjectNumberReservation }
  /** The tool's reference already holds a number for another client code. */
  | { state: 'conflict'; reservation: ProjectNumberReservation };

/** Reserves the next number of the chrono for `tool` (the API checked the key and parsed the request). */
export async function reserveProjectNumber(tool: ReservationTool, req: ReservationRequest, q?: DB): Promise<ReservationResult> {
  const db = q ?? (await getDb());
  return db.transaction(async (tx) => {
    const [held] = await tx.select(columns).from(projectNumberReservations)
      .where(and(eq(projectNumberReservations.tool, tool), eq(projectNumberReservations.reference, req.reference)));
    if (held) return { state: held.clientCode3 === req.clientCode3 ? 'existing' : 'conflict', reservation: view(held) };
    const taken = await takenProjectIdentities(tx);
    const id = allocateProjectIdentity({ code3: req.clientCode3, ...taken });
    const at = new Date();
    const [row] = await tx.insert(projectNumberReservations).values({
      number: id.number, code: id.code, clientCode3: req.clientCode3, clientName: req.clientName, tool, reference: req.reference, purpose: req.purpose, reservedAt: at,
    }).returning(columns);
    await writeAudit(tx, {
      actorName: tool === 'vector' ? 'Vector' : 'Modulus', actorPersonId: null, actorUserId: null, objectRef: id.code, area: 'Projects',
      entityType: 'project_number_reservation', occurredAt: at,
      message: systemMessage('project.numberReserved', { number: id.number, code: id.code, tool, reference: req.reference }),
      after: { number: id.number, code: id.code, clientCode3: req.clientCode3, clientName: req.clientName, purpose: req.purpose, reference: req.reference },
    });
    return { state: 'created', reservation: view(row) };
  });
}

/** Every reserved number, newest first (GET /api/v1/project-numbers; `tool` = only that tool's). */
export async function listProjectNumberReservations(tool?: ReservationTool, q?: Q): Promise<ProjectNumberReservation[]> {
  const db = q ?? (await getDb());
  const rows = await db.select(columns).from(projectNumberReservations)
    .where(tool ? eq(projectNumberReservations.tool, tool) : undefined)
    .orderBy(asc(projectNumberReservations.reservedAt));
  return rows.reverse().map(view);
}
