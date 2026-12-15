// Norma 2.4 (COQUE.md § 2 bis.4–5): the scope of « My tasks » / « My approvals » in the URL — the whole suite by default, Keystone's
// own screens with `?portee=outil` or with any link written before the common block (its own parameters).
import { describe, expect, it } from 'vitest';
import { ownHref, scopeOf, suiteHref } from './scope';

describe('scope of the common pages', () => {
  it('the whole suite by default; Keystone’s scope with ?portee=outil or its own parameters', () => {
    expect(scopeOf('tasks', {})).toBe('suite');
    expect(scopeOf('tasks', { vue: 'kanban' })).toBe('suite');
    expect(scopeOf('tasks', { portee: 'outil' })).toBe('outil');
    expect(scopeOf('tasks', { view: 'board' })).toBe('outil');
    expect(scopeOf('tasks', { person: 'Julien Wagner' })).toBe('outil');
    expect(scopeOf('tasks', { view: 'board', portee: 'suite' })).toBe('suite');
    expect(scopeOf('approvals', { filter: 'po' })).toBe('outil');
    expect(scopeOf('approvals', { view: 'board' })).toBe('suite');
  });

  it('addresses', () => {
    expect(suiteHref('tasks')).toBe('/my/tasks');
    expect(suiteHref('tasks', { view: 'calendrier', mode: 'semaine', date: '2026-09-25' })).toBe('/my/tasks?vue=calendrier&mode=semaine&date=2026-09-25');
    expect(ownHref('tasks', '/my/tasks')).toBe('/my/tasks?portee=outil');
    expect(ownHref('tasks', '/my/tasks?view=board')).toBe('/my/tasks?view=board');
  });
});
