// Render smoke test of the shell client islands (static markup, mocked router and server actions).
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ usePathname: () => '/projects/NDC-031/budget', useRouter: () => ({ push() {}, refresh() {} }), redirect() {}, notFound() {} }));
vi.mock('@/server/actions/preferences', () => ({ setNavOpen: async () => {}, setViewAs: async () => {}, setLanguage: async () => {}, setZone: async () => {} }));
vi.mock('./actions', () => ({ searchAction: async () => [], markNotificationReadAction: async () => {}, markAllNotificationsReadAction: async () => {} }));
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PERSONAS } from '@/config/personas';
import { I18nProvider } from '@/i18n/client';
import { getShellNav } from '@/server/dal/shell';
import { setDb } from '@/server/db/client';
import { openDatabase } from '@/server/db/open';
import { AppShell } from '@norma/charte/ds/AppShell';
import { navPrefOf } from '@norma/charte/ds/nav-mode';
import { ExportButton, GlobalSearch, Notifications, ZoneSeg } from './header-islands';
import { KeystonePrefs } from './prefs';
import { KeystoneTopBar } from './topbar';
import { ShellProvider } from './shell-provider';
import { Sidebar } from './sidebar';

describe('shell islands render', () => {
  // Fresh seeded in-memory database: never open the app's ./.data PGlite (it may be in use by a running server).
  beforeAll(async () => {
    setDb(await openDatabase());
  }, 60_000);

  it('sidebar follows the URL project and translates to FR', async () => {
    const nav = await getShellNav('pm');
    const islands = [
      h(Sidebar, { key: 's', role: 'pm', personas: PERSONAS, navOpen: {}, zoneLabel: 'Africa', projects: nav.projects, globalBadges: nav.globalBadges, projectBadges: nav.projectBadges }),
      h(Notifications, { key: 'n', items: [{ id: 'n1', kind: 'approval', title: 'T', sub: 'S', when: 'W', read: false, href: '/x' }], role: 'pm' }),
      h(GlobalSearch, { key: 'g' }),
      h(KeystonePrefs, { key: 'l', lang: 'fr', theme: 'dark' }),
      h(ExportButton, { key: 'e' }),
      h(ZoneSeg, { key: 'z', zone: null, options: [{ key: null, label: 'Toutes zones', count: 17 }, { key: 'afr', label: 'Afrique', count: 3 }] }),
    ];
    const shell = h(ShellProvider, { initialProject: 'HLT-026', projectCodes: nav.projects.map((p) => p.code), children: islands });
    const html = renderToStaticMarkup(h(I18nProvider, { lang: 'fr', children: shell }));
    expect(html).toContain('#031 · Rénovation du data center Northgate');
    // Norma 3.3: the sidebar renders as a rail by default (atrium-nav « auto »), each entry's label also its tooltip.
    expect(html).toMatch(/aria-current="page" title="Budget et coûts" href="\/projects\/NDC-031\/budget"/);
    expect(html).toContain('href="/projects/NDC-031/documents"');
    expect(html).toContain('Aller à une page…');
    expect(html).toContain('Romain Aubert');
  });

  it('tablet layout (R-146, Norma 2.0 AppShell; rail of Norma 3.3 above 1024 px): the menu button controls the sidebar drawer, closed on first render; the top bar ends with the pair', async () => {
    const nav = await getShellNav('pm');
    const sidebar = h(Sidebar, { role: 'pm', personas: PERSONAS, navOpen: {}, zoneLabel: '', projects: nav.projects, globalBadges: nav.globalBadges, projectBadges: nav.projectBadges });
    const topbar = h(KeystoneTopBar, { bell: h('span', { id: 'bell' }), prefs: h(KeystonePrefs, { lang: 'fr', theme: 'dark' }) });
    const app = h(AppShell, { sidebar, topbar, children: h('p', null, 'page') });
    const shell = h(ShellProvider, { initialProject: 'HLT-026', projectCodes: nav.projects.map((p) => p.code), children: app });
    const html = renderToStaticMarkup(h(I18nProvider, { lang: 'fr', children: shell }));
    expect(html).toMatch(/^<a href="#main-content" class="coque-skip">Aller au contenu principal<\/a><div class="coque is-rail">/);
    expect(html).toMatch(/<button id="coque-nav-toggle" type="button" class="btn btn-secondary coque-menu-btn" aria-controls="coque-sidebar" aria-expanded="false">/);
    expect(html).toContain('<span>Menu</span>');
    expect(html).toMatch(/<aside id="coque-sidebar" class="coque-side is-narrow" aria-label="Menu principal">/);
    // The behaviour of the sidebar (pin button and its menu), in Norma's French.
    expect(html).toContain('aria-label="Comportement du menu"');
    expect(html).toContain('aria-label="Fermer le menu"');
    expect(html).toMatch(/<div class="coque-backdrop" aria-hidden="true"><\/div><aside/);
    // Top bar: Menu · Keystone · bell · the language / display pair, last.
    expect(html).toMatch(/<div class="coque-topbar-tools"><span id="bell"><\/span><div class="coque-prefs"[^>]*>.*<\/div><\/div><\/div><p>page<\/p><\/main>/);
  });

  it('Norma 3.3: the person\'s choice of the atrium-nav cookie is rendered at once (always expanded: no rail)', async () => {
    const nav = await getShellNav('pm');
    const sidebar = h(Sidebar, { role: 'pm', personas: PERSONAS, navOpen: {}, zoneLabel: '', projects: nav.projects, globalBadges: nav.globalBadges, projectBadges: nav.projectBadges });
    const app = h(AppShell, { sidebar, topbar: null, nav: navPrefOf('open.450'), children: h('p', null, 'page') });
    const shell = h(ShellProvider, { initialProject: 'HLT-026', projectCodes: nav.projects.map((p) => p.code), children: app });
    const html = renderToStaticMarkup(h(I18nProvider, { lang: 'fr', children: shell }));
    expect(html).toMatch(/<div class="coque">/);
    expect(html).toMatch(/<aside id="coque-sidebar" class="coque-side" aria-label="Menu principal">/);
    // Expanded: the labels show, no entry carries the rail's tooltip.
    expect(html).not.toMatch(/<a class="coque-entry[^"]*"[^>]*title=/);
  });
});
