// The « Whole suite » / « This tool » tabs of « My tasks » and « My approvals » (Norma 2.4, COQUE.md § 2 bis.4, TA-15), in the
// page's toolbar (COQUE.md § 5: the charter's Segmented with `href`, the state in the URL).
import { FilterBar } from '@norma/charte/ds/FilterBar';
import { Segmented } from '@/components/ds/Segmented';
import type { T } from '@/i18n/translate';
import { PAGE_PATH, suiteHref, type CommonPage, type TaskScope } from './scope';

export function ScopeBar({ page, scope, t }: { page: CommonPage; scope: TaskScope; t: T }) {
  return (
    <FilterBar>
      <Segmented
        label={t('Scope')}
        value={scope}
        options={[
          { value: 'suite' as const, label: t('Whole suite'), href: suiteHref(page) },
          { value: 'outil' as const, label: t('This tool'), href: `${PAGE_PATH[page]}?portee=outil` },
        ]}
      />
    </FilterBar>
  );
}
