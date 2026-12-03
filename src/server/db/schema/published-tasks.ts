// Projection of Keystone's tasks and approvals for the suite (contract taches-v1 of Norma 2.4, `taches_publiees`): one row per
// task or approval and per recipient, rewritten by src/server/tasks/projection.ts from Keystone's own routing (« My tasks »,
// « My approvals ») after every committed write and by the job `tasks-projection` every 15 minutes. The view
// keystone.pub_taches (defined by Matrix from the reference query of src/server/publications/definitions.ts) reads it. Never
// read back to decide anything: the tasks, the approval queues and their circuits stay the source.
import { sql } from 'drizzle-orm';
import { boolean, date, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { PublishedAction, PublishedNature, PublishedPriority, PublishedState } from '@/domain/published-tasks';
import { allOf, filled, oneOf, rule, shaped } from './_checks';

export const publishedTasks = pgTable('published_tasks', {
  /** "task:T-2314", "po:PO-1082", "cr:HLT-026:CR-008:pm" (src/domain/published-tasks.ts). */
  taskId: text('task_id').notNull(),
  /** persons.id of the recipient. */
  recipientPersonId: uuid('recipient_person_id').notNull(),
  /** Clavis person id (`oid`, users.entra_object_id) of the recipient; null until they have signed in — not published then. */
  personId: uuid('person_id'),
  /** Clavis person id of the approver a substitute stands in for (R-051), else null. */
  onBehalfOf: uuid('on_behalf_of'),
  nature: text('nature').$type<PublishedNature>().notNull(),
  type: text('type').notNull(),
  typeLabel: text('type_label').notNull(),
  typeLabelEn: text('type_label_en').notNull(),
  objectRef: text('object_ref'),
  /** Neutral title (contract § 3): the task's or the inbox line's, a Codex document by its number only. */
  title: text('title').notNull(),
  state: text('state').$type<PublishedState>().notNull(),
  dueOn: date('due_on', { mode: 'string' }),
  priority: text('priority').$type<PublishedPriority>().notNull(),
  actions: text('actions').array().$type<PublishedAction[]>().notNull(),
  /** A confidential project's row (ING-29): outside Keystone only its type is shown. */
  sensitive: boolean('sensitive').notNull(),
  projectCode: text('project_code'),
  /** Absolute deep link (KEYSTONE_PUBLIC_URL + the item's page). */
  link: text('link').notNull(),
  version: text('version').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
}, (t) => [
  primaryKey({ name: 'published_tasks_pk', columns: [t.taskId, t.recipientPersonId] }),
  index('published_tasks_person_idx').on(t.personId),
  filled('published_tasks_task_id_filled', t.taskId),
  oneOf<PublishedNature>()('published_tasks_nature_domain', t.nature, ['tache', 'approbation']),
  shaped('published_tasks_type_shape', t.type, '^[a-z][a-z_]{1,39}$'),
  filled('published_tasks_type_label_filled', t.typeLabel),
  filled('published_tasks_type_label_en_filled', t.typeLabelEn),
  filled('published_tasks_title_filled', t.title),
  oneOf<PublishedState>()('published_tasks_state_domain', t.state, ['a_faire', 'en_cours', 'en_attente', 'faite', 'annulee']),
  oneOf<PublishedPriority>()('published_tasks_priority_domain', t.priority, ['normale', 'haute']),
  allOf<PublishedAction>()('published_tasks_actions_domain', t.actions, ['ouvrir', 'commenter', 'approuver', 'refuser', 'demarrer', 'suspendre', 'reprendre', 'terminer']),
  shaped('published_tasks_link_shape', t.link, '^https?://'),
  filled('published_tasks_version_filled', t.version),
  rule('published_tasks_on_behalf_check', sql`${t.onBehalfOf} is null or ${t.nature} = 'approbation'`),
]);
