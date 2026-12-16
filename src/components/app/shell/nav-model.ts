// Pure navigation model of the app shell (docs/spec/01 §4, prototype logic lines 5139–5173).
// Shared by the sidebar (client), the page header and the catch-all route (server). No React, no server-only code.
import {
  COMMON_ENTRIES, FIXED_ORDER, PROJECT_GROUPS, SCREENS, SCREEN_BY_ID, SECTIONS, canSee, screenHref,
  type RoleKey, type ScreenDef, type ScreenId, type SectionKey,
} from '@/config/screens';

/** Badge text per screen ('' / '3' / '!' / 'NO GO'). */
export type Badges = Partial<Record<ScreenId, string>>;

// ── Route matching ─────────────────────────────────────────────────────────

export interface ScreenMatch {
  id: ScreenId;
  /** Project code for project-scoped screens. */
  code?: string;
  /** Task id for the task screen. */
  taskId?: string;
}

const PROJECT_RE = /^\/projects\/([^/?#]+)(?:\/(.*))?$/;

/** Project code of a `/projects/[code]/…` path, else null. */
export function codeFromPath(pathname: string): string | null {
  const m = PROJECT_RE.exec(pathname);
  return m ? decodeURIComponent(m[1]) : null;
}

const trimSlash = (s: string) => s.replace(/\/+$/, '') || '/';

/**
 * Screen of a pathname. `exact` (catch-all route): the path must be exactly a registry URL
 * (or `/my/tasks/<id>`). Otherwise (navigation highlight) the longest registry prefix wins,
 * so sub-routes such as `/resources/approvals/<dept>` still highlight their entry.
 */
export function matchScreen(pathname: string, mode: 'exact' | 'prefix' = 'prefix'): ScreenMatch | null {
  const path = trimSlash(pathname.split(/[?#]/)[0]);
  const pm = PROJECT_RE.exec(path);
  if (pm) {
    const code = decodeURIComponent(pm[1]);
    const rest = pm[2] ?? '';
    if (!rest) return null;
    let best: ScreenDef | null = null;
    for (const s of SCREENS) {
      if (s.scope !== 'project') continue;
      const hit = rest === s.slug || (mode === 'prefix' && rest.startsWith(s.slug + '/'));
      if (hit && (!best || s.slug.length > best.slug.length)) best = s;
    }
    return best ? { id: best.id, code } : null;
  }
  if (path === '/') return { id: 'home' };
  const task = /^\/my\/tasks\/([^/]+)$/.exec(path);
  if (task) return { id: 'task', taskId: decodeURIComponent(task[1]) };
  const rel = path.slice(1);
  let best: ScreenDef | null = null;
  for (const s of SCREENS) {
    if (s.scope === 'project' || s.id === 'task' || s.id === 'home') continue;
    const hit = rel === s.slug || (mode === 'prefix' && rel.startsWith(s.slug + '/'));
    if (hit && (!best || s.slug.length > best.slug.length)) best = s;
  }
  return best ? { id: best.id } : null;
}

/** Global view-state params kept across a project switch (`budgetTab`, `planView`… are not per project in the prototype). */
const KEPT_ON_SWITCH = ['tab', 'view'];

/**
 * Same screen for another project: `/projects/A/plan?act=A1250` → `/projects/B/plan`. Selection params are
 * project-specific and dropped; when `search` is given, the global view state (`?tab=`, `?view=`, docs/spec/00 §8.3,
 * 04 §1.3 "survives project switches") is carried over.
 */
export function swapProjectInPath(pathname: string, code: string, search?: string): string {
  const m = PROJECT_RE.exec(pathname.split(/[?#]/)[0]);
  if (!m) return screenHref('plan', { code });
  const cur = new URLSearchParams(search ?? '');
  const keep = new URLSearchParams();
  for (const k of KEPT_ON_SWITCH) {
    const v = cur.get(k);
    if (v) keep.set(k, v);
  }
  const qs = keep.toString();
  return `/projects/${encodeURIComponent(code)}${m[2] ? '/' + m[2] : ''}${qs ? '?' + qs : ''}`;
}

// ── Access helpers ─────────────────────────────────────────────────────────

/** Project-scoped screens (`showProjectPicker`, line 5175). */
export const PROJECT_SCREENS: ScreenId[] = SCREENS.filter((s) => s.scope === 'project').map((s) => s.id);
/** Project screens whose primary action is hidden in project read-only mode (line 5176: picker list minus docs). */
export const PROJECT_EDITABLE: ScreenId[] = PROJECT_SCREENS.filter((id) => id !== 'docs');

/** `outside` (line 5153): the screen is not in the role's workspace (task counts as mywork). */
export const isOutside = (role: RoleKey, id: ScreenId) => !canSee(role, id);

// ── Breadcrumb base (`crumbOf`, line 5163) ─────────────────────────────────

/** Section label (+ ' · ' + group) of a screen; fixed entries → Keystone / My work / Documents. EN source string. */
export function crumbBase(id: ScreenId): string {
  const navId = id === 'task' ? 'mywork' : id;
  const s = SCREEN_BY_ID[navId];
  if (s.nav && s.nav !== 'fixed') {
    const sec = SECTIONS.find((x) => x.key === s.nav)!;
    return sec.label + (s.group ? ' · ' + s.group : '');
  }
  if (navId === 'home' || navId === 'myprojects') return 'Keystone';
  if (navId === 'mywork' || navId === 'myapprovals') return 'My work';
  return 'Keystone';
}

// ── Sidebar model: the one-level bar (Norma 3.4, COQUE.md § 2 quater, R-N08) ─────────────────────────────

export interface NavEntry {
  id: ScreenId;
  /** EN label (navLabel, or the page title). */
  label: string;
  badge: string;
  active: boolean;
}

export interface RailSectionModel {
  key: Exclude<SectionKey, 'project'>;
  /** EN label. */
  label: string;
  /** The current page belongs to the section. */
  active: boolean;
  /** Sum of the entries' badges ('!' when one is not a number), '' = none. */
  badge: string;
  entries: NavEntry[];
}

/** The Project entry of the rail: one icon opening the current project (its pages are the project page's tabs). */
export interface RailProjectModel {
  /** Screen the icon opens (the role's project summary, `projectHome`). */
  home: ScreenId;
  active: boolean;
  badge: string;
}

export interface SearchEntry extends NavEntry {
  /** EN section label ('' for fixed entries). */
  section: string;
}

export interface SidebarModel {
  fixed: NavEntry[];
  /** Null when the role sees no project page. */
  project: RailProjectModel | null;
  sections: RailSectionModel[];
  /** Rows of the bar after the common block, in order: Portfolio, the Project icon, then the other sections. */
  rail: ({ kind: 'project' } | { kind: 'section'; section: RailSectionModel })[];
  /** Every accessible entry, for the page search (`navAll`, line 5170) — the project's pages included. */
  searchable: SearchEntry[];
}

export interface SidebarInput {
  role: RoleKey;
  /** Screen matched from the pathname (null = unknown page). */
  active: ScreenId | null;
  badges: Badges;
}

const sumBadges = (xs: { badge: string }[]) => {
  const nums = xs.reduce((a, x) => a + (x.badge && /^\d+$/.test(x.badge) ? parseInt(x.badge, 10) : 0), 0);
  const alert = xs.some((x) => x.badge && !/^\d+$/.test(x.badge));
  return alert ? '!' : nums ? String(nums) : '';
};

const isActiveIn = (active: ScreenId | null) => (id: ScreenId) => id === active || (active === 'task' && id === 'mywork');

/** Project pages the role sees, in tab order (plus the current page when it is outside the role's workspace). */
function projectScreens(role: RoleKey, current: ScreenId | null = null): ScreenDef[] {
  const defs = SCREENS.filter((s) => s.nav === 'project' && (canSee(role, s.id) || s.id === current));
  return PROJECT_GROUPS.flatMap((g) => defs.filter((s) => s.group === g));
}

/**
 * The page the Project icon opens: the project's Plan (the default project page), else the role's first project page.
 * Keystone has no separate summary page; the Plan was the default open group (Steering) of the former menu.
 */
export function projectHome(role: RoleKey): ScreenId | null {
  if (canSee(role, 'plan')) return 'plan';
  return projectScreens(role)[0]?.id ?? null;
}

export interface ProjectTabGroup {
  /** EN label of the group. */
  label: string;
  pages: { id: ScreenId; label: string; badge: string }[];
}

/** The project's pages as tabs of the project page (Norma 3.4 ObjectTabs): the 7 groups, then the pages of each. */
export function projectTabGroups(role: RoleKey, current: ScreenId | null, badges: Badges = {}): ProjectTabGroup[] {
  const defs = projectScreens(role, current);
  return PROJECT_GROUPS.map((g) => ({
    label: g as string,
    pages: defs.filter((s) => s.group === g).map((s) => ({ id: s.id, label: s.navLabel ?? s.title, badge: badges[s.id] ?? '' })),
  })).filter((g) => g.pages.length);
}

/** Builds the one-level bar: the common block, the Project icon, then one section per theme (5 at most). */
export function buildSidebar({ role, active, badges }: SidebarInput): SidebarModel {
  const isActive = isActiveIn(active);
  const entry = (s: ScreenDef): NavEntry => ({ id: s.id, label: s.navLabel ?? s.title, badge: badges[s.id] ?? '', active: isActive(s.id) });
  const gate = (s: ScreenDef) => canSee(role, s.id);

  // The common block (Norma 2.4, COQUE.md § 2 bis): Home, My tasks, My approvals for every role, then My projects and My
  // dashboards when the role has them.
  const fixed = FIXED_ORDER.map((id) => SCREEN_BY_ID[id]).filter((s) => COMMON_ENTRIES.includes(s.id) || gate(s)).map(entry);
  const searchable: SearchEntry[] = fixed.map((e) => ({ ...e, section: '' }));

  const projectDefs = projectScreens(role);
  const home = projectHome(role);
  const project: RailProjectModel | null = home
    ? {
        home,
        active: !!active && SCREEN_BY_ID[active === 'task' ? 'mywork' : active].nav === 'project',
        badge: sumBadges(projectDefs.map(entry)),
      }
    : null;

  const sections: RailSectionModel[] = [];
  for (const sec of SECTIONS) {
    const defs = SCREENS.filter((s) => s.nav === sec.key && gate(s));
    if (sec.key === 'project') {
      for (const s of PROJECT_GROUPS.flatMap((g) => defs.filter((d) => d.group === g))) {
        searchable.push({ ...entry(s), section: s.group === 'Project engineering' ? 'Project engineering' : sec.label });
      }
      continue;
    }
    if (!defs.length) continue;
    const entries = defs.map(entry);
    // A page outside the role's workspace keeps its section lit (the page header says it is outside, read-only).
    const outsideHere = !!active && SCREEN_BY_ID[active].nav === sec.key && !entries.some((e) => e.active);
    sections.push({
      key: sec.key as RailSectionModel['key'],
      label: sec.label,
      active: entries.some((e) => e.active) || outsideHere,
      badge: sumBadges(entries),
      entries,
    });
    for (const e of entries) searchable.push({ ...e, section: sec.label });
  }

  const rail: SidebarModel['rail'] = sections.map((section) => ({ kind: 'section' as const, section }));
  if (project) rail.splice(sections[0]?.key === 'portfolio' ? 1 : 0, 0, { kind: 'project' });
  return { fixed, project, sections, rail, searchable };
}
