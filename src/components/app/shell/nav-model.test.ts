import { describe, expect, it } from 'vitest';
import { makeT } from '@/i18n/translate';
import { matchPages } from '@norma/charte/ds/coque-rules';
import { buildSidebar, crumbBase, matchScreen, swapProjectInPath } from './nav-model';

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
    expect(crumbBase('docs')).toBe('Project');
  });
});

describe('buildSidebar (docs/spec/01 §4.3–4.6)', () => {
  const base = { badges: { meetings: '1', interfaces: '1', risks: '1', site: 'NO GO', eco: '1' }, navOpen: {}, subs: { project: '#026 · Harbor Line Terminal Expansion' } };

  it('defaults: Project open with Steering group open, other sections closed with counts/badges', () => {
    const m = buildSidebar({ ...base, role: 'director', active: 'home' });
    // Norma 2.4 (COQUE.md § 2 bis): the common block — Home, My tasks, My approvals, then My projects and My dashboards (R-203);
    // « Documents · Codex » joined the Project section (§ 2 bis.1).
    expect(m.fixed.map((e) => e.id)).toEqual(['home', 'mywork', 'myapprovals', 'myprojects', 'dashboards']);
    expect(m.sections.find((s) => s.key === 'project')!.rows[0]).toMatchObject({ kind: 'item', entry: { id: 'docs' } });
    // The three common entries for every role, even outside its workspace (the page keeps the role's rights).
    expect(buildSidebar({ ...base, role: 'member', active: 'home' }).fixed.map((e) => e.id)).toEqual(['home', 'mywork', 'myapprovals', 'myprojects', 'dashboards']);
    expect(buildSidebar({ ...base, role: 'pm', active: 'home' }).fixed.map((e) => e.id).slice(0, 3)).toEqual(['home', 'mywork', 'myapprovals']);
    const project = m.sections.find((s) => s.key === 'project')!;
    expect(project.open).toBe(true);
    const groups = project.rows.filter((r) => r.kind === 'group');
    expect(groups.map((g) => [g.label, g.open, g.badge, g.count])).toEqual([
      ['Contract', false, '', '2'],
      ['Steering', true, '', ''],
      ['Team & exchanges', false, '2', ''],
      ['Project engineering', false, '', '7'],
      ['Control', false, '1', ''],
      ['Site & handover', false, '!', ''],
      ['Project review', false, '', '2'],
    ]);
    const items = project.rows.filter((r) => r.kind === 'item').map((r) => (r.kind === 'item' ? r.entry.id : ''));
    expect(items).toEqual(['docs', 'plan', 'schedule', 'budget', 'hours', 'contingency', 'presources']);
    const portfolio = m.sections.find((s) => s.key === 'portfolio')!;
    expect([portfolio.open, portfolio.count, portfolio.badge]).toEqual([false, '6', '']);
    expect(m.sections.find((s) => s.key === 'tech')!.badge).toBe('1');
  });

  it('closed sections still show the active item', () => {
    // D9-06: the client persona and its "My project" entry are gone; the PM checks the same rule.
    const m = buildSidebar({ ...base, role: 'pm', active: 'changes', navOpen: { project: false } });
    const project = m.sections.find((s) => s.key === 'project')!;
    expect(project.rows.filter((r) => r.kind === 'item').map((r) => (r.kind === 'item' ? r.entry.id : ''))).toEqual(['changes']);
  });

  it('a collapsed section keeps the group header of its active item (X-8, R-151)', () => {
    const rowsOf = (role: 'director' | 'pm', active: 'changes' | 'schedule') =>
      buildSidebar({ ...base, role, active, navOpen: { project: false } }).sections.find((s) => s.key === 'project')!.rows;
    // 'changes' is not the first item of Control (Risk register is): the header used to be dropped.
    for (const role of ['director', 'pm'] as const) {
      const rows = rowsOf(role, 'changes');
      expect(rows.map((r) => (r.kind === 'group' ? `group:${r.label}` : r.entry.id))).toEqual(['group:Control', 'changes']);
      expect(rows[0]).toMatchObject({ kind: 'group', open: false, bright: true });
    }
    // 'schedule' comes after 'plan' in Steering (open by default).
    const steering = rowsOf('director', 'schedule');
    expect(steering.map((r) => (r.kind === 'group' ? `group:${r.label}` : r.entry.id))).toEqual(['group:Steering', 'schedule']);
    expect(steering[0]).toMatchObject({ kind: 'group', open: true, bright: true });
  });

  it('prepends the Outside my workspace section', () => {
    // R-061 (P-9a): the member has the Plan now (owners enter their progress) — Budget stays outside their workspace.
    const m = buildSidebar({ ...base, role: 'member', active: 'budget' });
    expect(m.sections[0].key).toBe('outside');
    expect(m.sections[0].rows).toEqual([{ kind: 'item', entry: { id: 'budget', label: 'Budget & cost', badge: '', active: true } }]);
    // Norma 2.4: My tasks (and a task sheet) is a common entry — highlighted in the common block, never repeated outside.
    const t = buildSidebar({ ...base, role: 'pm', active: 'task' });
    expect(t.sections[0].key).not.toBe('outside');
    expect(t.fixed.find((e) => e.id === 'mywork')).toMatchObject({ active: true });
  });

  it('page search (Norma 2.0 PageSearch): translated labels and sections, accessible pages only', () => {
    const m = buildSidebar({ ...base, role: 'director', active: null });
    const fr = makeT('fr');
    const pages = (entries: typeof m.searchable) => entries.map((e) => ({ id: e.id, label: fr(e.label), section: e.section ? fr(e.section) : undefined }));
    expect(matchPages(pages(m.searchable), 'risq').map((h) => h.id)).toEqual(['risks']);
    const eng = m.searchable.find((e) => matchPages(pages([e]), 'P&ID').length);
    expect(eng?.section).toBe('Project engineering');
    const member = buildSidebar({ ...base, role: 'member', active: null });
    expect(matchPages(pages(member.searchable), 'budget')).toEqual([]);
  });
});
