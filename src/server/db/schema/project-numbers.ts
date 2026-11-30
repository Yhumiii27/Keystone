// DK-3 (Vector, owner's answer D-3 of 30 Nov 2026; docs/delivery-9/notes-k4-dk3.md): numbers of the project chrono reserved
// without a managed project (a spare part sold by a Modulus offer). A reservation takes the next number of the chrono in the same
// transaction and with the same allocation as a project creation; a later project never reuses it. Never updated nor deleted.
import { sql } from 'drizzle-orm';
import { pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core';
import type { ReservationTool } from '@/domain/project-numbers';
import { id } from './_common';
import { CODE3_RE, filled, numbered, oneOf, rule, shaped } from './_checks';

export const projectNumberReservations = pgTable(
  'project_number_reservations',
  {
    id: id(),
    /** « #047 » — the chrono's number, like projects.number. */
    number: text('number').notNull().unique(),
    /** « ABC-047 » — client code + the number's digits, like projects.code. */
    code: text('code').notNull().unique(),
    clientCode3: text('client_code3').notNull(),
    /** The client's name as the tool sent it (displayed as typed); null when not sent. */
    clientName: text('client_name'),
    /** The tool that reserved the number (named by the key it presented). */
    tool: text('tool').$type<ReservationTool>().notNull(),
    /** The tool's own reference (Vector request, Modulus deal and offer): one reservation per tool and reference. */
    reference: text('reference').notNull(),
    /** What the number is for (displayed as typed). */
    purpose: text('purpose').notNull(),
    reservedAt: timestamp('reserved_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('project_number_reservations_tool_reference_unique').on(t.tool, t.reference),
    shaped('project_number_reservations_number_shape', t.number, numbered('#', 3)),
    shaped('project_number_reservations_code_shape', t.code, '^[A-Z]{3}-[0-9]{3,}$'),
    shaped('project_number_reservations_code3_shape', t.clientCode3, CODE3_RE),
    rule('project_number_reservations_code_number', sql`${t.code} = ${t.clientCode3} || '-' || substring(${t.number} from 2)`),
    oneOf<ReservationTool>()('project_number_reservations_tool_domain', t.tool, ['vector', 'modulus']),
    filled('project_number_reservations_reference_filled', t.reference),
    filled('project_number_reservations_purpose_filled', t.purpose),
    rule('project_number_reservations_lengths', sql`length(${t.reference}) <= 80 and length(${t.purpose}) <= 200 and coalesce(length(${t.clientName}), 0) <= 200`),
  ],
);
