// My approvals (docs/spec/08 §7, 00 §7.8): one queue for every decision waiting for the viewer, built by the
// approval-provider registry (src/server/approvals). Kind chips filter via ?filter=<kind>. No primary action.
import { PageHeader } from '@/components/app/shell/page-header';
import { inboxView } from '@/domain/approvals';
import { MyApprovalsBody } from '@/features/myapprovals/inbox';
import { DelegationBanner, DelegationCard } from '@/features/myapprovals/delegation-card';
import { getApprovalInbox } from '@/server/approvals';
import { getDelegationPanel } from '@/server/dal/delegations';
import { getScreenAccess } from '@/server/project-context';
import { getI18n, getViewer } from '@/server/session';
import { Callout } from '@/components/app/Callout';
import { ScopeBar } from '@/features/suite-tasks/scope-bar';
import { scopeOf } from '@/features/suite-tasks/scope';
import { SuiteApprovalsView } from '@/features/suite-tasks/views';
import { suiteTasksOf } from '@/server/integrations/matrix/tasks';

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

type SP = Record<string, string | string[] | undefined>;

// Norma 2.4 (COQUE.md § 2 bis.5): « My approvals » opens on the decisions expected from the person in the whole suite
// (`?portee=suite`, the default); Keystone's own queue, where its decisions are taken, is « This tool » (`?portee=outil`, or
// `?filter=`), unchanged. Phase 1: a row of another tool opens in that tool.
export default async function MyApprovalsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  return scopeOf('approvals', sp) === 'suite' ? SuiteApprovalsPage() : OwnApprovalsPage({ sp });
}

async function SuiteApprovalsPage() {
  const [{ t }, viewer] = await Promise.all([getI18n(), getViewer()]);
  const tasks = await suiteTasksOf(viewer);
  return (
    <>
      <PageHeader screen="myapprovals" common toolbar={<ScopeBar page="approvals" scope="suite" t={t} />} />
      {tasks.simulated && <Callout variant="compact">{t('Tasks of the other tools simulated (demonstration data set)')}</Callout>}
      <SuiteApprovalsView items={tasks.rows} today={tasks.today} unavailable={tasks.unavailable} />
    </>
  );
}

async function OwnApprovalsPage({ sp }: { sp: SP }) {
  const [{ t, lang }, access] = await Promise.all([getI18n(), getScreenAccess('myapprovals')]);
  // R-051 (P-7d): the viewer's delegations (and the approvers they stand in for) beside their queue.
  const [inbox, delegation] = await Promise.all([getApprovalInbox(access.viewer, { lang }), getDelegationPanel(access.viewer, access.canEdit)]);
  const view = inboxView(inbox.items, { decided: inbox.decided, roleTitle: access.viewer.title, filter: one(sp.filter) ?? null });
  return (
    <>
      <PageHeader screen="myapprovals" toolbar={<ScopeBar page="approvals" scope="outil" t={t} />} />
      <MyApprovalsBody view={view} t={t} lang={lang} canDecide={access.canEdit} delegation={<DelegationCard panel={delegation} />}
        banner={<DelegationBanner panel={delegation} />}
      />
    </>
  );
}
