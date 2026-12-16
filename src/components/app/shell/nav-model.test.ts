import { describe, expect, it } from 'vitest';
import { makeT } from '@/i18n/translate';
import { RAIL_MAX_ROWS, matchPages, railProblem, railRows } from '@norma/charte/ds/coque-rules';
import { ROLE_SCREENS, type RoleKey } from '@/config/screens';
import { buildSidebar, crumbBase, matchScreen, projectHome, projectTabGroups, swapProjectInPath, type Badges } from './nav-model';

describe('matchScreen', () => {
  it('maps URLs to registry screens', () => {
    expect(matchScreen('/')).toEqual({ id: 'home' });
    expect(matchScreen('/projects/HLT-026/plan')).toEqual({ id: 'plan', code: 'HLT-026' });
    expect(matchScreen('/projects/HLT-026/engineering/process')).toEqual({ id: 'eng-process', code: 'HLT-026' });
    expect(matchScreen('/my/tasks/T-2314')).toEqual({ id: 'task', taskId: 'T-2314' });
    expect(matchScreen('/resources/approvals/Engineering')).toEqual({ id: 'approvals' });
    expect(matchScreen('/resources/approvals/Engineering', 'exact')).toBeNull();
    expect(matchScreen('/nope', 'exact')).toBeNull();
    expect(matchScreen('/projects/HLT-026/nope', 'exact')).toBeNull();
  });
  it('swaps the project and keeps the screen', () => {
    expect(swapProjectInPath('/projects/HLT-026/budget', 'NDC-031')).toBe('/projects/NDC-031/budget');
  });
});

describe('crumbBase (crumbOf)', () => {
  it('section · group or fixed fallbacks', () => {
    expect(crumbBase('risks')).toBe('Project · Control');
    expect(crumbBase('eng-elec')).toBe('Project · Project engineering');
    expect(crumbBase('overview')).toBe('Portfolio');
    expect(crumbBase('task')).toBe('My work');
    expect(crumbBase('docs')).toBe('Project · Team & exchanges');
  });
});

describe('buildSidebar — the one-level bar (Norma 3.4, COQUE.md § 2 quater, R-N08)', () => {
  const base = { badges: { meetings: '1', interfaces: '1', risks: '1', site: 'NO GO', eco: '1' } as Badges };
  const railOf = (m: ReturnType<typeof buildSidebar>) => m.rail.map((r) => (r.kind === 'project' ? 'project' : r.section.key));

  it('director: common block, Portfolio, Project, then four sections — 12 rows', () => {
    const m = buildSidebar({ ...base, role: 'director', active: 'home' });
    expect(m.fixed.map((e) => e.id)).toEqual(['home', 'mywork', 'myapprovals', 'myprojects', 'dashboards']);
    expect(railOf(m)).toEqual(['portfolio', 'project', 'tech', 'stock', 'res', 'admin']);
    expect(m.sections.find((s) => s.key === 'tech')!.entries.map((e) => e.id)).toEqual(['plm', 'eco', 'drawings', 'catalogue']);
    expect(m.sections.find((s) => s.key === 'stock')!.entries.map((e) => e.id)).toEqual(['procurement', 'stock', 'fleet', 'sav']);
    expect(m.sections.find((s) => s.key === 'res')!.entries.find((e) => e.id === 'approvals')!.label).toBe('Resource validations');
    // The project's pages are not in the bar: one icon opening the project's Plan, with the sum of the project's badges.
    expect(m.project).toEqual({ home: 'plan', active: false, badge: '!' });
    expect(m.sections.find((s) => s.key === 'tech')!.badge).toBe('1');
  });

  it('the Project icon is lit on every project page; a section on its own pages', () => {
    expect(buildSidebar({ ...base, role: 'pm', active: 'changes' }).project!.active).toBe(true);
    expect(buildSidebar({ ...base, role: 'pm', active: 'orders' }).project!.active).toBe(true);
    const m = buildSidebar({ ...base, role: 'pm', active: 'fleet' });
    expect(m.project!.active).toBe(false);
    expect(m.sections.filter((s) => s.active).map((s) => s.key)).toEqual(['stock']);
  });

  it('a page outside the workspace lights its section; My tasks stays in the common block', () => {
    const m = buildSidebar({ ...base, role: 'member', active: 'budget' });
    expect(m.project!.active).toBe(true);
    const t = buildSidebar({ ...base, role: 'pm', active: 'task' });
    expect(t.fixed.find((e) => e.id === 'mywork')).toMatchObject({ active: true });
    expect(buildSidebar({ ...base, role: 'englead', active: 'resources' }).sections.find((s) => s.key === 'res')!.active).toBe(true);
  });

  it('every role fits the 1366 × 768 rail: railProblem is null (12 rows at most, 5 sections at most)', () => {
    for (const role of Object.keys(ROLE_SCREENS) as RoleKey[]) {
      const m = buildSidebar({ ...base, role, active: 'home' });
      const sections = m.sections.length;
      // The Project icon is a row of the bar like an entry (it opens the project, its pages are tabs): counted with the base.
      const shape = { base: m.fixed.length + (m.project ? 1 : 0), sections };
      expect(railProblem(shape), role).toBeNull();
      expect(railRows(shape), role).toBeLessThanOrEqual(RAIL_MAX_ROWS);
    }
    const d = buildSidebar({ ...base, role: 'director', active: null });
    expect(railRows({ base: d.fixed.length + 1, sections: d.sections.length })).toBe(12);
  });

  it('project tabs: 7 groups in order, the role\'s pages only (plus the current page outside the workspace)', () => {
    const g = projectTabGroups('director', 'plan');
    expect(g.map((x) => x.label)).toEqual(['Contract', 'Steering', 'Team & exchanges', 'Project engineering', 'Control', 'Site & handover', 'Project review']);
    expect(g.flatMap((x) => x.pages).length).toBe(30);
    expect(g.find((x) => x.label === 'Site & handover')!.pages.map((p) => p.id)).toEqual(['orders', 'deliveries', 'site', 'shipments', 'commissioning']);
    expect(g.find((x) => x.label === 'Team & exchanges')!.pages[0].id).toBe('docs');
    const member = projectTabGroups('member', null).flatMap((x) => x.pages.map((p) => p.id));
    expect(member).not.toContain('budget');
    expect(projectTabGroups('member', 'budget').flatMap((x) => x.pages.map((p) => p.id))).toContain('budget');
    expect(projectHome('finance')).toBe('plan');
    expect(projectHome('logistics')).toBe('schedule');
  });

  it('page search (Norma 2.0 PageSearch): translated labels and sections, accessible pages only — project pages included', () => {
    const m = buildSidebar({ ...base, role: 'director', active: null });
    const fr = makeT('fr');
    const pages = (entries: typeof m.searchable) => entries.map((e) => ({ id: e.id, label: fr(e.label), section: e.section ? fr(e.section) : undefined }));
    expect(matchPages(pages(m.searchable), 'risq').map((h) => h.id)).toEqual(['risks']);
    const eng = m.searchable.find((e) => matchPages(pages([e]), 'P&ID').length);
    expect(eng?.section).toBe('Project engineering');
    expect(fr('Resource validations')).toBe('Validations de ressources');
    expect(fr('Purchasing, stock & after-sales')).toBe('Achats, stock et SAV');
    const member = buildSidebar({ ...base, role: 'member', active: null });
    expect(matchPages(pages(member.searchable), 'budget')).toEqual([]);
  });
});
