'use client';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { makeT, type Lang, type T } from './translate';

const Ctx = createContext<{ lang: Lang; t: T }>({ lang: 'fr', t: makeT('fr') });

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const value = useMemo(() => ({ lang, t: makeT(lang) }), [lang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** `{ lang, t }` for Client Components. */
export const useI18n = () => useContext(Ctx);

/**
 * Norma 2.4: the French of the charter's « My tasks » / « My approvals » components (`TACHES_FR`, norma/charte/ds/taches-fr.ts)
 * takes precedence inside them, so they read as in the other tools of the suite (Keystone's dictionary has its own word for a few
 * of the same English strings: « Open » is a status there, a button here). English and every other string: Keystone's `t`.
 */
export function I18nOverride({ fr, children }: { fr: Readonly<Record<string, string>>; children: ReactNode }) {
  const parent = useI18n();
  const value = useMemo(() => {
    if (parent.lang !== 'fr') return parent;
    const t: T = (s) => fr[s] ?? parent.t(s);
    return { lang: parent.lang, t };
  }, [parent, fr]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
