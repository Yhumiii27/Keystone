'use client';
// Sidebar (docs/spec/01 §4, prototype lines 19–73): brand, page search (⌘K), the common block, then the one-level bar of
// Norma 3.4 (COQUE.md § 2 quater, R-N08) — the Project icon (it opens the current project; the project's pages are the tabs of
// the project page, ObjectTabs, and the project switcher is in the page header), then one icon per section (Portfolio,
// Technical reference, Purchasing, stock & after-sales, Resources, Administration) whose pages open in the flyout (rail) or the
// accordion (expanded bar); the person alone in the footer ("View as" in demo mode, the account menu with Entra).
// Fed by server data from the (app) layout; active entry and current project come from the URL.
// Tablet layout (R-146, X-4): up to 1024 px the sidebar is the charte's drawer, opened by the top bar's menu button
// (topbar.tsx), closed by its close button, the backdrop, Escape or a followed entry; the page behind is inert.
import { Briefcase, CaretUpDown, Eye, FolderOpen, GearSix, Toolbox, UsersThree, Warehouse } from '@phosphor-icons/react/dist/ssr';
import type { Icon } from '@phosphor-icons/react';
import { BaseNav } from '@norma/charte/ds/BaseNav';
import { RailSection, RailSections } from '@norma/charte/ds/RailNav';
import { ToolLogo } from '@norma/charte/ds/ToolLogo';
import { NavEntry as NavLink, PageSearch, Sidebar as CoqueSidebar, type PageHit } from '@norma/charte/ds/Sidebar';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { cx } from '@/components/ds/cx';
import { SCREEN_ICONS } from '@/config/screen-icons';
import { screenHref, type RoleKey, type ScreenId, type SectionKey } from '@/config/screens';
import { useI18n } from '@/i18n/client';
import { setViewAs } from '@/server/actions/preferences';
import { AccountMenu, type SidebarAccount } from './account-menu';
import { buildSidebar, matchScreen, type Badges, type NavEntry } from './nav-model';
import { useShell } from './shell-provider';
import styles from './sidebar.module.css';

export interface SidebarPersona {
  role: RoleKey;
  name: string;
  /** EN source string. */
  title: string;
  initials: string;
}

export interface SidebarProps {
  role: RoleKey;
  /** Demo mode: the "View as" personas. */
  personas: SidebarPersona[];
  /** Entra mode (R-038): the signed-in user — the account menu replaces "View as". */
  account?: SidebarAccount | null;
  globalBadges: Badges;
  projectBadges: Record<string, Badges>;
  /** Badges of the common block (Norma 2.4, `baseCounts`): open tasks and approvals of the viewer in the whole suite. */
  baseCounts?: { tasks: number; approvals: number };
}

/** Keystone's screens of the common block → the ids of Norma's `baseNav` (COQUE.md § 2 bis). */
const BASE_ID: Partial<Record<ScreenId, string>> = { home: 'home', mywork: 'tasks', task: 'tasks', myapprovals: 'approvals', myprojects: 'myprojects', dashboards: 'dashboards' };

/** Icon of each section of the one-level bar (the rail shows only icons). */
export const SECTION_ICONS: Record<SectionKey, Icon> = {
  portfolio: Briefcase,
  project: FolderOpen,
  tech: Toolbox,
  stock: Warehouse,
  res: UsersThree,
  admin: GearSix,
};

export function Sidebar({ role, personas, account, globalBadges, projectBadges, baseCounts }: SidebarProps) {
  const { t } = useI18n();
  const pathname = usePathname();
  const { project: code } = useShell();

  const active = matchScreen(pathname)?.id ?? null;
  const model = useMemo(
    () => buildSidebar({ role, active, badges: { ...globalBadges, ...(projectBadges[code] ?? {}) } }),
    [role, active, globalBadges, projectBadges, code],
  );

  const hrefOf = (id: ScreenId) => screenHref(id, { code });
  // Every page of the menu, the project's pages included, for the ⌘K page search (COQUE.md § 2: every word of the query in
  // the label or the section) — nothing left the bar without staying reachable.
  const pages: PageHit[] = useMemo(
    () =>
      model.searchable.map((n) => ({
        href: screenHref(n.id, { code }),
        label: t(n.label),
        section: n.section ? t(n.section) : undefined,
        icon: SCREEN_ICONS[n.id] ?? Eye,
        badge: n.badge ? t(n.badge) : undefined,
      })),
    [model.searchable, code, t],
  );

  const entry = (n: NavEntry, item: boolean) => (
    <NavLink
      key={n.id}
      href={hrefOf(n.id)}
      label={t(n.label)}
      icon={SCREEN_ICONS[n.id] ?? Eye}
      active={n.active}
      badge={n.badge ? t(n.badge) : undefined}
      item={item}
    />
  );

  return (
    <CoqueSidebar name={t('Keystone')} logo={<ToolLogo code="keystone" />} footer={account ? <AccountMenu account={account} /> : <ViewAs role={role} personas={personas} />}>
      <PageSearch pages={pages}>
        {/* Norma 2.4 (COQUE.md § 2 bis): the common block — Home, My tasks, My approvals, then My projects and My dashboards. */}
        <BaseNav
          tool="keystone"
          active={active ? BASE_ID[active] ?? null : null}
          counts={baseCounts}
          hidden={(['myprojects', 'dashboards'] as const).filter((id) => !model.fixed.some((n) => n.id === id))}
        />
        <RailSections>
          {model.rail.map((item) => {
            if (item.kind === 'project') {
              const pr = model.project!;
              return <NavLink key="project" href={hrefOf(pr.home)} label={t('Project')} icon={SECTION_ICONS.project} active={pr.active} badge={pr.badge ? t(pr.badge) : undefined} />;
            }
            const sec = item.section;
            // A section with a single page is an entry (COQUE.md § 2 quater).
            if (sec.entries.length === 1) return entry(sec.entries[0], false);
            return (
              <RailSection key={sec.key} label={t(sec.label)} icon={SECTION_ICONS[sec.key]} active={sec.active} badge={sec.badge ? t(sec.badge) : undefined}>
                {sec.entries.map((n) => entry(n, true))}
              </RailSection>
            );
          })}
        </RailSections>
      </PageSearch>
    </CoqueSidebar>
  );
}

/** "View as" persona switcher (lines 58–72). Closes on outside click and Escape (improvement over the prototype). */
function ViewAs({ role, personas }: { role: RoleKey; personas: SidebarPersona[] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [, startTransition] = useTransition();
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const viewer = personas.find((p) => p.role === role) ?? personas[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const choose = (k: RoleKey) => {
    setOpen(false);
    startTransition(async () => {
      await setViewAs(k);
    });
  };

  return (
    <div ref={ref} className={styles.viewAs}>
      {open && (
        <div className={cx('elev-md', styles.menu)} role="menu">
          <div className={styles.menuHead}>{t('View as')}</div>
          {personas.map((p) => (
            <button
              key={p.role}
              type="button"
              role="menuitemradio"
              aria-checked={p.role === role}
              className={cx(styles.persona, p.role === role && styles.personaOn)}
              onClick={() => choose(p.role)}
            >
              <span className={styles.avatarSm}>{p.initials}</span>
              <span className={styles.who}>
                <span className={styles.whoName}>{p.name}</span>
                <span className={styles.whoRole}>{t(p.title)}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      <button ref={triggerRef} type="button" className="coque-user" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <span className="coque-avatar">{viewer.initials}</span>
        <span className="coque-who">
          <span className="coque-who-name">{viewer.name}</span>
          <span className="coque-who-role">{t(viewer.title)}</span>
        </span>
        <CaretUpDown className="coque-user-caret" aria-hidden />
      </button>
    </div>
  );
}
