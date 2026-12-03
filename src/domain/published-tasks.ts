// Keystone's tasks and approvals as the suite publishes them (contract taches-v1 of Norma 2.4, `norma/contrats` in the Norma
// repository; owner's decisions TA-1 to TA-16 of 27 Nov 2026). Pure part: the codes of the contract, the rows Keystone publishes
// from what it already shows — « My tasks » (the tasks assigned to a person, src/features/mywork) and « My approvals » (the
// approval-provider registry, src/server/approvals) — and their identifiers, states, actions and links. No new business rule:
// a row exists because Keystone already routes the task or the decision to that person. The projection is written by
// src/server/tasks/projection.ts; the reference query keystone.pub_taches by src/server/publications/definitions.ts.
import { APPROVAL_KIND_LABEL, type ApprovalItem, type ApprovalKind } from '@/domain/approvals';
import { decisionKey } from '@/domain/delegations';
import type { Priority, TaskStatus } from '@/server/db/codes';
import { fieldsText } from '@/i18n/data-text';
import { makeT } from '@/i18n/translate';

/** Code of the tool in Norma's registry. */
export const TOOL_CODE = 'keystone';

export type PublishedNature = 'tache' | 'approbation';
export type PublishedState = 'a_faire' | 'en_cours' | 'en_attente' | 'faite' | 'annulee';
export type PublishedPriority = 'normale' | 'haute';
export type PublishedAction = 'ouvrir' | 'commenter' | 'approuver' | 'refuser' | 'demarrer' | 'suspendre' | 'reprendre' | 'terminer';

export const PUBLISHED_NATURES = ['tache', 'approbation'] as const satisfies readonly PublishedNature[];
export const PUBLISHED_STATES = ['a_faire', 'en_cours', 'en_attente', 'faite', 'annulee'] as const satisfies readonly PublishedState[];
export const PUBLISHED_PRIORITIES = ['normale', 'haute'] as const satisfies readonly PublishedPriority[];
export const PUBLISHED_ACTIONS = ['ouvrir', 'commenter', 'approuver', 'refuser', 'demarrer', 'suspendre', 'reprendre', 'terminer'] as const satisfies readonly PublishedAction[];

/** A finished task stays published 30 days (« décidé / fait cette semaine »), then leaves the publication (contract § 1). */
export const DONE_KEPT_DAYS = 30;

/** One row of the projection, before the recipient's Clavis id and the absolute link are added. */
export interface PublishedTaskDraft {
  taskId: string;
  /** persons.id of the recipient (the projection's key with taskId). */
  recipientPersonId: string;
  /** persons.id of the approver a substitute stands in for (R-051 delegation), else null. */
  onBehalfOfPersonId: string | null;
  nature: PublishedNature;
  type: string;
  typeLabel: string;
  typeLabelEn: string;
  objectRef: string | null;
  title: string;
  state: PublishedState;
  dueOn: string | null;
  priority: PublishedPriority;
  actions: PublishedAction[];
  /** A confidential project's row: outside Keystone only its type is shown (contract § 3). */
  sensitive: boolean;
  projectCode: string | null;
  /** Path inside Keystone (`/my/tasks/T-2314`), made absolute with KEYSTONE_PUBLIC_URL by the projection. */
  path: string;
  version: string;
}

// ── My tasks ─────────────────────────────────────────────────────────────────────────────────────────────

/** Keystone's task status → the contract's state: To do, In progress, In review (waiting for someone else), Done. */
export const TASK_STATE: Record<TaskStatus, PublishedState> = { todo: 'a_faire', doing: 'en_cours', review: 'en_attente', done: 'faite' };

/** The moves the task's sheet offers in each state (start, put on hold, resume, mark done), plus open and comment. */
const TASK_ACTIONS: Record<PublishedState, PublishedAction[]> = {
  a_faire: ['ouvrir', 'commenter', 'demarrer', 'terminer'],
  en_cours: ['ouvrir', 'commenter', 'suspendre', 'terminer'],
  en_attente: ['ouvrir', 'commenter', 'reprendre', 'terminer'],
  faite: ['ouvrir'],
  annulee: ['ouvrir'],
};

export const taskPriority = (p: Priority): PublishedPriority => (p === 'high' ? 'haute' : 'normale');

export interface TaskFact {
  /** "T-2314". */
  number: string;
  title: string;
  status: TaskStatus;
  priority: Priority;
  dueDate: string;
  assigneePersonId: string;
  projectCode: string;
  projectConfidential: boolean;
  /** Last change of the task (ISO instant): the version a decision is compared with. */
  updatedAt: string;
}

/** Is a task still published on `today`: open, or done within the last 30 days. */
export function taskPublished(t: Pick<TaskFact, 'status' | 'updatedAt'>, today: string): boolean {
  if (t.status !== 'done') return true;
  const since = new Date(`${today}T00:00:00Z`);
  since.setUTCDate(since.getUTCDate() - DONE_KEPT_DAYS);
  return t.updatedAt.slice(0, 10) >= since.toISOString().slice(0, 10);
}

/** The row of a task assigned to a person (« My tasks »). The title is the task's, as typed. */
export function taskDraft(t: TaskFact): PublishedTaskDraft {
  const state = TASK_STATE[t.status];
  return {
    taskId: `task:${t.number}`,
    recipientPersonId: t.assigneePersonId,
    onBehalfOfPersonId: null,
    nature: 'tache',
    type: 'task',
    typeLabel: 'Tâche',
    typeLabelEn: 'Task',
    objectRef: t.number,
    title: t.title,
    state,
    dueOn: t.dueDate,
    priority: taskPriority(t.priority),
    actions: TASK_ACTIONS[state],
    sensitive: t.projectConfidential,
    projectCode: t.projectCode,
    path: `/my/tasks/${encodeURIComponent(t.number)}`,
    version: t.updatedAt,
  };
}

// ── My approvals ─────────────────────────────────────────────────────────────────────────────────────────

const trFr = makeT('fr');

/** French label of an approval kind (Keystone's own dictionary). */
export const approvalTypeLabel = (kind: ApprovalKind) => trFr(APPROVAL_KIND_LABEL[kind]);

/** The step / key of an inline decision, part of the identifier (one change request waits for several steps in turn). */
function decisionPart(item: ApprovalItem): string {
  const d = item.decision;
  if (!d) return '';
  if (d.mode === 'change-request') return `:${d.step}`;
  if (d.mode === 'eco') return `:${d.key}`;
  if (d.mode === 'codex-document') return `:${d.step}`;
  return '';
}

/**
 * Stable identifier of an approval: the kind, the project for the numbers counted per project (change requests, deliverables,
 * NCRs, deliveries), the item's reference and the step waited for. "po:PO-1082", "cr:HLT-026:CR-008:pm", "eco:ECO-2026-015:pm".
 */
export function approvalTaskId(item: ApprovalItem, projectCode: string | null): string {
  const perProject = item.kind === 'cr' || item.kind === 'deliverable' || item.kind === 'ncr' || item.kind === 'delivery';
  return `${item.kind}:${perProject && projectCode ? `${projectCode}:` : ''}${item.id}${decisionPart(item)}`;
}

/** The project an approval belongs to (from its inline decision, else the project it was computed for), null when global. */
export function approvalProject(item: ApprovalItem, projectCode: string | null): string | null {
  const d = item.decision as { projectCode?: unknown } | null;
  if (d && typeof d.projectCode === 'string') return d.projectCode;
  return item.kind === 'stage' ? item.id : projectCode;
}

/**
 * The row of an approval waiting for a person (« My approvals », items computed in French). The title is the inbox's line as the
 * person reads it in French — except a Codex document, shown by its number only (a document title may be confidential,
 * contract § 3). Decided only inside Keystone in phase 1 (`decision_a_distance` = false in the publication).
 */
export function approvalDraft(
  item: ApprovalItem,
  opts: { recipientPersonId: string; projectCode: string | null; confidentialProjects: ReadonlySet<string> },
): PublishedTaskDraft {
  const project = approvalProject(item, opts.projectCode);
  const title = item.kind === 'doc' ? `${approvalTypeLabel('doc')} ${item.id}` : fieldsText(item.title, trFr, 'fr') || item.id;
  return {
    taskId: approvalTaskId(item, opts.projectCode),
    recipientPersonId: opts.recipientPersonId,
    onBehalfOfPersonId: null,
    nature: 'approbation',
    type: item.kind,
    typeLabel: approvalTypeLabel(item.kind),
    typeLabelEn: APPROVAL_KIND_LABEL[item.kind],
    objectRef: item.id,
    title,
    state: 'a_faire',
    dueOn: null,
    priority: 'normale',
    actions: item.decision ? ['ouvrir', 'approuver', 'refuser'] : ['ouvrir'],
    sensitive: !!project && opts.confidentialProjects.has(project),
    projectCode: project,
    path: item.href ?? `/my/approvals?filter=${item.kind}`,
    version: decisionKey(item.decision) || item.whenIso || item.id,
  };
}

/**
 * R-051: the rows of an approver copied to the person standing in for them (`pour_le_compte_de` = the approver), unless the
 * substitute already has the same row of their own.
 */
export function delegatedDrafts(approverRows: readonly PublishedTaskDraft[], substitutePersonId: string, own: ReadonlySet<string>): PublishedTaskDraft[] {
  return approverRows
    .filter((r) => r.nature === 'approbation' && !own.has(r.taskId))
    .map((r) => ({ ...r, recipientPersonId: substitutePersonId, onBehalfOfPersonId: r.recipientPersonId }));
}

/** One row per (task, recipient): the first one kept. */
export function uniqueDrafts(rows: readonly PublishedTaskDraft[]): PublishedTaskDraft[] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const k = `${r.taskId}\u0000${r.recipientPersonId}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
