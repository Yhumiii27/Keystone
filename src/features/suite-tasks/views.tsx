'use client';
// « My tasks » and « My approvals » of the whole suite with Norma's components (charte/ds/MyTasks.tsx, MyApprovals.tsx), the
// state in the URL (./scope.ts). Read-only in phase 1 (contract taches-v1): each row opens in its own tool — Keystone's own rows
// open their task sheet or the object to decide, where Keystone's checks apply (the « This tool » scope keeps the decisions).
import { MyApprovals } from '@norma/charte/ds/MyApprovals';
import { MyTasks } from '@norma/charte/ds/MyTasks';
import { TACHES_FR } from '@norma/charte/ds/taches-fr';
import type { CalendarMode, TaskRow, TaskView } from '@norma/charte/ds/task-rules';
import { I18nOverride } from '@/i18n/client';
import { suiteHref } from './scope';

export interface SuiteTasksViewProps {
  items: TaskRow[];
  today: string;
  view: TaskView;
  mode: CalendarMode;
  date: string;
  unavailable: string[];
}

export function SuiteTasksView({ items, today, view, mode, date, unavailable }: SuiteTasksViewProps) {
  return (
    <I18nOverride fr={TACHES_FR}>
      <MyTasks
        tool="keystone"
        items={items}
        today={today}
        view={view}
        viewHref={(v) => suiteHref('tasks', { view: v })}
        unavailable={unavailable}
        calendar={{ mode, date, href: (m, d) => suiteHref('tasks', { view: 'calendrier', mode: m, date: d }) }}
      />
    </I18nOverride>
  );
}

export function SuiteApprovalsView({ items, today, unavailable }: { items: TaskRow[]; today: string; unavailable: string[] }) {
  return (
    <I18nOverride fr={TACHES_FR}>
      <MyApprovals tool="keystone" items={items} today={today} unavailable={unavailable} />
    </I18nOverride>
  );
}
