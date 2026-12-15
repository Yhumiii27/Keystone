// « My tasks » / « My approvals » of the common block (Norma 2.4, COQUE.md § 2 bis.4–5): two scopes, in the URL (`?portee=`).
// - `suite` (default): every task / approval of the person in the whole suite (matrix.pub_taches and Keystone's own projection),
//   shown with the charter's MyTasks / MyApprovals (`?vue=liste|kanban|calendrier`, `?mode=`, `?date=`);
// - `outil`: Keystone's own screens (time logging, task sheets, decisions, delegations), with their own parameters. A link that
//   carries one of them (`?view=`, `?person=`, `?week=` for the tasks, `?filter=` for the approvals) opens Keystone's scope, so
//   every link written before the common block still lands where it used to.
// Pure: used by the pages and their client island.
import type { CalendarMode, TaskView } from '@norma/charte/ds/task-rules';

export type TaskScope = 'suite' | 'outil';
export type CommonPage = 'tasks' | 'approvals';

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Keystone's own parameters of each page: their presence means Keystone's scope. */
export const OWN_PARAMS: Record<CommonPage, readonly string[]> = { tasks: ['view', 'person', 'week'], approvals: ['filter'] };

export const PAGE_PATH: Record<CommonPage, string> = { tasks: '/my/tasks', approvals: '/my/approvals' };

/** Scope of a request: `?portee=` when valid, else Keystone's when one of its own parameters is there, else the whole suite. */
export function scopeOf(page: CommonPage, sp: SP): TaskScope {
  const p = one(sp.portee);
  if (p === 'suite' || p === 'outil') return p;
  return OWN_PARAMS[page].some((k) => one(sp[k]) != null) ? 'outil' : 'suite';
}

/** Address of the suite scope of a page, with the charter's view and calendar state. */
export function suiteHref(page: CommonPage, p: { view?: TaskView; mode?: CalendarMode; date?: string } = {}): string {
  const q = new URLSearchParams();
  if (p.view && p.view !== 'liste') q.set('vue', p.view);
  if (p.view === 'calendrier' && p.mode && p.mode !== 'mois') q.set('mode', p.mode);
  if (p.view === 'calendrier' && p.date) q.set('date', p.date);
  const s = q.toString();
  return `${PAGE_PATH[page]}${s ? `?${s}` : ''}`;
}

/** An address of Keystone's own scope: `?portee=outil` added when nothing else says so. */
export function ownHref(page: CommonPage, href: string): string {
  const [path, query = ''] = href.split('?');
  const q = new URLSearchParams(query);
  if (scopeOf(page, Object.fromEntries(q)) === 'outil') return href;
  q.set('portee', 'outil');
  return `${path}?${q.toString()}`;
}
