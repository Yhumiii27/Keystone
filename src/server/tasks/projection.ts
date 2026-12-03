import 'server-only';
// Projection of Keystone's tasks and approvals (contract taches-v1 of Norma 2.4, `taches_publiees`; table published_tasks).
// Rebuilt from Keystone's own routing, never from a new rule:
// - « My tasks »: every task assigned to a person (open, or done within 30 days);
// - « My approvals »: for each active account, the approval-provider registry (src/server/approvals) asked as that person — the
//   global kinds once, the project-bound kinds on the projects their `candidates` name and the person may see (a confidential
//   project only for its team, ING-29, through `readAsViewer`) — plus, R-051, the items of the approvers they stand in for.
// When: after every committed transaction of the server process (debounced, `enablePublishedTasksOnCommit`, registered by
// src/instrumentation.ts) — the approval providers read through the process's handle, so the rewrite follows the commit instead
// of running inside it — and by the job `tasks-projection` every 15 minutes (due dates, writes of another process).
// A row keeps its creation instant; `updated_at` moves only when its content changes. Only the recipients known to Clavis
// (users.entra_object_id) are published by the reference query (src/server/publications/definitions.ts, pub_taches).
import { and, eq, isNotNull } from 'drizzle-orm';
import type { Persona } from '@/config/personas';
import type { ApprovalItem } from '@/domain/approvals';
import { isDelegationActive } from '@/domain/delegations';
import {
  approvalDraft, delegatedDrafts, taskDraft, taskPublished, uniqueDrafts, type PublishedTaskDraft,
} from '@/domain/published-tasks';
import { APPROVAL_PROVIDERS } from '@/server/approvals';
import type { ApprovalContext } from '@/server/approvals/types';
import { businessToday } from '@/server/clock';
import { getConfig } from '@/server/config';
import { approverViewerOf } from '@/server/dal/delegations';
import { getApproverIdentity } from '@/server/dal/myapprovals-identity';
import { hiddenProjectsFor, readAsViewer } from '@/server/dal/project-visibility';
import { listAllProjects, type ProjectRow } from '@/server/dal/projects';
import { getDb, type DB } from '@/server/db/client';
import { approvalDelegations, projects, publishedTasks, tasks, users } from '@/server/db/schema';
import { onCommitted } from '@/server/db/write-generation';
import { logError } from '@/server/log';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The tasks assigned to a person (« My tasks »), open or done within 30 days. */
async function taskDrafts(db: DB, today: string): Promise<PublishedTaskDraft[]> {
  const rows = await db
    .select({
      number: tasks.number, title: tasks.title, status: tasks.status, priority: tasks.priority, dueDate: tasks.dueDate, assigneePersonId: tasks.assigneePersonId,
      projectCode: projects.code, confidentiality: projects.confidentiality, updatedAt: tasks.updatedAt,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(isNotNull(tasks.assigneePersonId));
  return rows
    .map((r) => ({ ...r, assigneePersonId: r.assigneePersonId!, projectConfidential: r.confidentiality === 'confidential', updatedAt: r.updatedAt.toISOString() }))
    .filter((r) => taskPublished(r, today))
    .map(taskDraft);
}

/** A failing provider gives nothing for this person (the projection never stops on one kind). */
async function safely(what: string, fn: () => Promise<ApprovalItem[]>): Promise<ApprovalItem[]> {
  try {
    return await fn();
  } catch (e) {
    logError('Tasks projection', e, { provider: what });
    return [];
  }
}

/** The approvals waiting for one person (their own « My approvals », computed in French). */
async function approvalDraftsOf(persona: Persona, personId: string, all: ProjectRow[], today: string): Promise<PublishedTaskDraft[]> {
  const viewer = { role: persona.role, personId, short: persona.short };
  const hidden = await hiddenProjectsFor(viewer);
  const visible = all.filter((p) => !hidden.codes.has(p.code));
  const confidential = new Set(all.filter((p) => p.confidential).map((p) => p.code));
  return readAsViewer(viewer, async () => {
    const identity = await getApproverIdentity({ ...persona, personId });
    const base: ApprovalContext = { viewer: identity, project: null, lang: 'fr', today };
    const out: PublishedTaskDraft[] = [];
    const add = (items: ApprovalItem[], projectCode: string | null) => {
      for (const i of items) out.push(approvalDraft(i, { recipientPersonId: personId, projectCode, confidentialProjects: confidential }));
    };
    for (const p of APPROVAL_PROVIDERS) {
      if (p.scope === 'global') {
        add(await safely(p.kind, () => p.items({ ...base, project: visible[0] ?? null })), null);
        continue;
      }
      let wanted: ReadonlySet<string> | null = null;
      try {
        wanted = p.candidates ? await p.candidates(base) : null;
      } catch (e) {
        logError('Tasks projection', e, { provider: p.kind });
      }
      for (const project of visible) {
        if (wanted && !wanted.has(project.code)) continue;
        add(await safely(p.kind, () => p.items({ ...base, project })), project.code);
      }
    }
    return out;
  });
}

/** Every row of the projection, computed now (not stored). */
export async function computePublishedTasks(db?: DB): Promise<PublishedTaskDraft[]> {
  const q = db ?? (await getDb());
  const today = await businessToday(q);
  const [accounts, all, delegations] = await Promise.all([
    q.select({ id: users.id, personId: users.personId }).from(users).where(and(eq(users.active, true), eq(users.isExternal, false))),
    listAllProjects(),
    q.select().from(approvalDelegations),
  ]);
  const rows: PublishedTaskDraft[] = await taskDrafts(q, today);
  const byPerson = new Map<string, PublishedTaskDraft[]>();
  const personOfUser = new Map(accounts.map((a) => [a.id, a.personId]));
  for (const a of accounts) {
    const persona = await approverViewerOf(a.id);
    if (!persona) continue;
    const own = await approvalDraftsOf(persona, a.personId, all, today);
    byPerson.set(a.personId, own);
    rows.push(...own);
  }
  // R-051: the substitute sees the approver's own items, on their behalf (no chaining).
  for (const d of delegations) {
    if (d.cancelledAt || !isDelegationActive({ ...d, cancelledAt: null }, today)) continue;
    const approver = personOfUser.get(d.approverUserId), substitute = personOfUser.get(d.substituteUserId);
    if (!approver || !substitute) continue;
    const mine = new Set((byPerson.get(substitute) ?? []).map((r) => r.taskId));
    rows.push(...delegatedDrafts(byPerson.get(approver) ?? [], substitute, mine));
  }
  return uniqueDrafts(rows);
}

const sameRow = (a: typeof publishedTasks.$inferSelect, b: Omit<typeof publishedTasks.$inferInsert, 'createdAt' | 'updatedAt'>) =>
  a.personId === (b.personId ?? null) && a.onBehalfOf === (b.onBehalfOf ?? null) && a.nature === b.nature && a.type === b.type && a.typeLabel === b.typeLabel &&
  a.typeLabelEn === b.typeLabelEn && a.objectRef === (b.objectRef ?? null) && a.title === b.title && a.state === b.state && a.dueOn === (b.dueOn ?? null) &&
  a.priority === b.priority && a.actions.join() === b.actions.join() && a.sensitive === b.sensitive && a.projectCode === (b.projectCode ?? null) &&
  a.link === b.link && a.version === b.version;

let selfWrite = false;

/** Rewrites the projection: rows added, changed or removed in one transaction. Returns the number of rows. */
export async function rebuildPublishedTasks(now: Date = new Date(), db?: DB): Promise<{ rows: number; published: number; changed: number }> {
  const q = db ?? (await getDb());
  const drafts = await computePublishedTasks(q);
  const base = getConfig().mail.publicUrl.replace(/\/+$/, '');
  const accounts = await q.select({ personId: users.personId, oid: users.entraObjectId }).from(users).where(and(eq(users.active, true), isNotNull(users.entraObjectId)));
  const oidOf = new Map(accounts.filter((a) => a.oid && UUID.test(a.oid)).map((a) => [a.personId, a.oid!.toLowerCase()]));
  selfWrite = true;
  try {
    return await q.transaction(async (tx) => {
      const current = new Map((await tx.select().from(publishedTasks)).map((r) => [`${r.taskId}\u0000${r.recipientPersonId}`, r]));
      const keep = new Set<string>();
      let changed = 0, published = 0;
      for (const d of drafts) {
        const key = `${d.taskId}\u0000${d.recipientPersonId}`;
        keep.add(key);
        const values = {
          taskId: d.taskId, recipientPersonId: d.recipientPersonId, personId: oidOf.get(d.recipientPersonId) ?? null,
          onBehalfOf: d.onBehalfOfPersonId ? (oidOf.get(d.onBehalfOfPersonId) ?? null) : null, nature: d.nature, type: d.type, typeLabel: d.typeLabel,
          typeLabelEn: d.typeLabelEn, objectRef: d.objectRef, title: d.title, state: d.state, dueOn: d.dueOn, priority: d.priority, actions: d.actions,
          sensitive: d.sensitive, projectCode: d.projectCode, link: `${base}${d.path}`, version: d.version,
        };
        if (values.personId) published++;
        const prev = current.get(key);
        if (prev && sameRow(prev, values)) continue;
        changed++;
        if (prev) await tx.update(publishedTasks).set({ ...values, updatedAt: now })
          .where(and(eq(publishedTasks.taskId, d.taskId), eq(publishedTasks.recipientPersonId, d.recipientPersonId)));
        else await tx.insert(publishedTasks).values({ ...values, createdAt: now, updatedAt: now });
      }
      for (const [key, r] of current) {
        if (keep.has(key)) continue;
        changed++;
        await tx.delete(publishedTasks).where(and(eq(publishedTasks.taskId, r.taskId), eq(publishedTasks.recipientPersonId, r.recipientPersonId)));
      }
      return { rows: drafts.length, published, changed };
    });
  } finally {
    selfWrite = false;
  }
}

// ── After every committed write (debounced) ──────────────────────────────────────────────────────────────

/** Delay after the last commit before the rewrite (several writes of one action make one rewrite). */
export const AFTER_COMMIT_DELAY_MS = 1_500;

const g = globalThis as unknown as { __ksTasksProjection?: { off: () => void } };
let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
let dirty = false;

function schedule() {
  if (timer || running) return;
  timer = setTimeout(() => void runNow(), AFTER_COMMIT_DELAY_MS);
  timer.unref?.();
}

async function runNow() {
  timer = null;
  running = true;
  dirty = false;
  try {
    await rebuildPublishedTasks();
  } catch (e) {
    logError('Tasks projection', e);
  } finally {
    running = false;
    if (dirty) schedule();
  }
}

/** Rewrites the projection after each committed transaction of this process (server start-up; idempotent). */
export function enablePublishedTasksOnCommit(): void {
  if (g.__ksTasksProjection) return;
  const off = onCommitted(() => {
    if (selfWrite) return;
    dirty = true;
    schedule();
  });
  g.__ksTasksProjection = { off };
}
