// My work — /my/tasks (docs/spec/10 §6, template 2813–2901, logic 4058–4083).
// The person shown is the viewer (the prototype always showed Hélène Sauvage — 00 §7.16, 10 OQ17); R-049 (R-9 answer b):
// the director may open anyone's work with `?person=Full Name`, a department head the people of their department, a PM the
// people of the projects they lead — the person chip then becomes a switcher of those people. Any other `?person=` is ignored
// with a note. URL state: `?view=board|calendar` (default list), `?week=n` (calendar window, 0 = the business date's week and the next — 21 Sep – 2 Oct on the demo data set, R-013).
// Primary "Log time" opens the person's first open task. Outside the workspace (every role but director and
// member) the page renders read-only under the shell's banner.
import { CalendarBlank, Eye, Kanban, ListBullets, Plus } from '@phosphor-icons/react/dist/ssr';
import { FilterLabel } from '@/components/app/Filter';
import { PageHeader } from '@/components/app/shell/page-header';
import { ButtonLink } from '@/components/ds/Button';
import { Segmented } from '@/components/ds/Segmented';
import { logTimeTarget } from '@/domain/tasks';
import { MyWorkBody, type WorkView } from '@/features/mywork/my-work-body';
import { boardViewLabel, viewingNoteText } from '@/features/mywork/i18n';
import { myWorkHref, personProjects, taskHref, workItemData } from '@/features/mywork/model';
import { PersonChip } from '@/features/mywork/person-chip';
import { canEditTask } from '@/features/mywork/permissions';
import s from '@/features/mywork/mywork.module.css';
import { loadNextWeeks, loggedThisWeek } from '@/server/dal/kpis';
import { getMyWorkPerson, myWorkAccess } from '@/server/dal/mywork-data';
import { listTasks } from '@/server/dal/tasks';
import { getScreenAccess } from '@/server/project-context';
import { getI18n, getViewer } from '@/server/session';
import { TASK_VIEWS, type CalendarMode, type TaskView } from '@norma/charte/ds/task-rules';
import { Callout } from '@/components/app/Callout';
import { ScopeBar } from '@/features/suite-tasks/scope-bar';
import { ownHref, scopeOf } from '@/features/suite-tasks/scope';
import { SuiteTasksView } from '@/features/suite-tasks/views';
import { suiteTasksOf } from '@/server/integrations/matrix/tasks';

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const VIEWS: readonly WorkView[] = ['list', 'board', 'calendar'];

// Norma 2.4 (COQUE.md § 2 bis.4): « My tasks » opens on every task of the person in the whole suite (`?portee=suite`, the
// default: matrix.pub_taches and Keystone's own projection, src/server/integrations/matrix/tasks.ts); « This tool »
// (`?portee=outil`, or any of Keystone's own parameters) is Keystone's own screen below, unchanged.
export default async function MyTasksPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  return scopeOf('tasks', sp) === 'suite' ? SuiteTasksPage({ sp }) : MyWorkPage({ sp });
}

async function SuiteTasksPage({ sp }: { sp: SP }) {
  const [{ t }, viewer] = await Promise.all([getI18n(), getViewer()]);
  const tasks = await suiteTasksOf(viewer);
  const vue = first(sp.vue);
  const view: TaskView = (TASK_VIEWS as readonly string[]).includes(vue ?? '') ? (vue as TaskView) : 'liste';
  const mode: CalendarMode = first(sp.mode) === 'semaine' ? 'semaine' : 'mois';
  const d = first(sp.date);
  const date = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : tasks.today;
  return (
    <>
      <PageHeader screen="mywork" common crumbExtra="" toolbar={<ScopeBar page="tasks" scope="suite" t={t} />} />
      {tasks.simulated && <Callout variant="compact">{t('Tasks of the other tools simulated (demonstration data set)')}</Callout>}
      <SuiteTasksView items={tasks.rows} today={tasks.today} view={view} mode={mode} date={date} unavailable={tasks.unavailable} />
    </>
  );
}

async function MyWorkPage({ sp }: { sp: SP }) {
  const [{ t, lang }, access] = await Promise.all([getI18n(), getScreenAccess('mywork')]);
  const { viewer, outside } = access;
  const work = await myWorkAccess(viewer);
  const picker = work.people.length > 0;

  // Person: `?person=` when the viewer may look at that person's work (R-049), else the viewer — with a note.
  const asked = first(sp.person)?.trim().slice(0, 120);
  const allowed = !!asked && asked !== viewer.name && work.canView(asked);
  const other = allowed ? await getMyWorkPerson(asked) : null;
  const ignored = !!asked && asked !== viewer.name && !other;
  const person = other ?? (await getMyWorkPerson(viewer.name)) ?? { name: viewer.name, initials: viewer.initials, jobTitle: viewer.title, loads: null };
  const personParam = person.name === viewer.name ? null : person.name;

  const viewParam = first(sp.view);
  const view: WorkView = VIEWS.includes(viewParam as WorkView) ? (viewParam as WorkView) : 'list';
  const weekRaw = parseInt(first(sp.week) ?? '0', 10);
  const week = Number.isFinite(weekRaw) ? Math.max(-52, Math.min(52, weekRaw)) : 0;

  // A-12 (10 OQ18): this week's time entries and the pool loads of the two weeks after the data date.
  const [rows, loggedWeekH, loadNext] = await Promise.all([listTasks({ person: person.name }), loggedThisWeek(person.name), loadNextWeeks(person.name)]);
  const items = rows.map((r) => workItemData(r, t, lang));
  const canEdit = canEditTask(viewer, person.name, outside);

  const projects = personProjects(rows, t);
  const sub = `${t(person.jobTitle ?? 'Team member')} · ${projects.length ? projects.join(' · ') : t('No projects')}`;
  let options: { name: string; jobTitle: string; href: string }[] | undefined;
  if (picker) {
    const self = { name: viewer.name, jobTitle: viewer.title };
    options = [self, ...work.people.map((p) => ({ name: p.name, jobTitle: p.jobTitle ?? 'Team member' }))].map((p) => ({
      name: p.name,
      jobTitle: t(p.jobTitle),
      href: ownHref('tasks', myWorkHref({ person: p.name === viewer.name ? null : p.name, view })),
    }));
  }

  const target = logTimeTarget(rows);
  const primary = canEdit && target ? (
    <ButtonLink variant="primary" icon={Plus} href={taskHref(target.id)}>
      {t('Log time')}
    </ButtonLink>
  ) : undefined;

  const viewOptions = [
    { value: 'list' as const, label: t('List'), icon: ListBullets },
    { value: 'board' as const, label: boardViewLabel(lang), icon: Kanban },
    { value: 'calendar' as const, label: t('Calendar'), icon: CalendarBlank },
  ].map((o) => ({ ...o, href: ownHref('tasks', myWorkHref({ person: personParam, view: o.value, week: o.value === 'calendar' ? week : null })) }));

  return (
    <>
      <PageHeader screen="mywork" crumbExtra={person.name} primary={primary} toolbar={<ScopeBar page="tasks" scope="outil" t={t} />} />
      <div className={s.page}>
        <div className={s.headRow}>
          <PersonChip name={person.name} initials={person.initials} sub={sub} options={options} menuTitle={t('People')} />
          {personParam && <span className={s.viewingNote}>{viewingNoteText(person.name.split(' ')[0], lang)}</span>}
          {ignored && <span className={s.viewingNote}>{t('You can open the work of your department and of your projects’ teams only — showing yours')}</span>}
          <div className={s.viewCtl}>
            <FilterLabel icon={Eye}>{t('Display')}</FilterLabel>
            <Segmented wrap options={viewOptions} value={view} label={t('Display')} />
          </div>
        </div>
        <MyWorkBody
          items={items}
          loads={person.loads}
          measured={{ loggedH: loggedWeekH, load: loadNext }}
          view={view}
          week={week}
          calendarHrefs={{
            prev: ownHref('tasks', myWorkHref({ person: personParam, view: 'calendar', week: week - 1 })),
            next: ownHref('tasks', myWorkHref({ person: personParam, view: 'calendar', week: week + 1 })),
          }}
          canEdit={canEdit}
        />
      </div>
    </>
  );
}
