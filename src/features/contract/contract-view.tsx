// Contract screen body (docs/spec/04 §3, template 814–840): 4 KPI tiles, the "Contract sheet" form, "Amendments" |
// "Bonds & guarantees", "Payment milestones" with its total row. Server Component; the sheet form and the "Add …"
// buttons are client islands, rendered only for viewers who may edit (read-only viewers see disabled fields).
// Delivery 7: "Currency & budget rate" (C-9, R-075 — the portfolio director edits it), the amendments' signature cycle and
// the guarantees' release (R-079), and the amendments' own milestones grouped under them in the schedule (NEW-D3-3).
import { FileText } from '@phosphor-icons/react/dist/ssr';
import { Fragment, type ReactNode } from 'react';
import { KpiGrid, KpiTile } from '@/components/app/Kpi';
import { Stack } from '@/components/app/SectionCard';
import type { FormDef } from '@/components/app/form-def';
import { ButtonLink } from '@/components/ds/Button';
import { Card, CardTitle } from '@/components/ds/Card';
import { Tag } from '@/components/ds/Tag';
import { cx } from '@/components/ds/cx';
import { Table, Th } from '@/components/ds/Table';
import { documentsHref } from '@/features/docs/links';
import { dataText } from '@/i18n/data-text';
import type { Lang, T } from '@/i18n/translate';
import { BudgetRateForm } from './budget-rate-form';
import { CapexLinkForm } from './capex-link-form';
import { InternalClientForm } from './internal-client-form';
import { ModulusRefreshButton } from './modulus-refresh-button';
import { FormButton } from './form-button';
import type { ContractView, CurrencyView } from './model';
import { EditMilestoneButton, ReleaseBondButton, RemoveMilestoneButton, SendAmendmentButton, SignAmendmentButton } from './row-actions';
import { ContractSheetForm } from './sheet-form';
import s from './contract.module.css';

/** Documents · Codex with the document record open (`setState({screen:'docs', dv:{open}})` → `?doc=`). */
export const docHref = (code: string, ref: string) => documentsHref(code, { doc: ref });

export interface ContractScreenProps {
  view: ContractView;
  code: string;
  canEdit: boolean;
  /** The viewer may set the project's currency and budget rate (portfolio director). */
  canSetRate: boolean;
  /** Translated project label, the dialogs' sub-line. */
  context: string;
  forms: {
    amendment: FormDef; bond: FormDef; milestone: FormDef; sign: (documentRef: string | null) => FormDef; release: FormDef;
    /** Delivery 8 (R-077): "Edit payment milestone" of a base-contract or an amendment milestone. */
    editMilestone?: (onAmendment: boolean) => FormDef;
  };
  t: T;
  /** R-190: the "CAPEX link" card, rendered after "Currency & budget rate". */
  capexCard?: ReactNode;
}

/** "Currency & budget rate" card (C-9): read-only line for everyone, the editor for the portfolio director. */
export function CurrencyCard({ fx, code, canSetRate, t }: { fx: CurrencyView; code: string; canSetRate: boolean; t: T }) {
  return (
    <Card className={s.listCard}>
      <div className={s.headTop}>
        <div className={s.titleCol}>
          <CardTitle>{t('Currency & budget rate')}</CardTitle>
          <span className={s.subtitle}>{t('Budget, cash flow and portfolio finance are consolidated in euros at this rate')}</span>
        </div>
      </div>
      <div className={s.rateLine}>
        <span>{t('Project currency')}</span>
        <span className={s.num}>{fx.currency}</span>
        <span className={s.meta}>{fx.rateText === '—' ? t('Budget rate not set') : fx.rateText}</span>
      </div>
      {canSetRate && (
        <BudgetRateForm
          code={code}
          currency={fx.currency}
          rate={fx.rate}
          options={fx.options}
          labels={{
            currency: t('Project currency'), rate: t('Budget rate (€ per unit)'), save: t('Save rate'), saved: t('Budget rate saved'),
            eurNote: t('Euro projects need no rate'),
          }}
        />
      )}
    </Card>
  );
}

/**
 * "CAPEX link" card (R-190, Arche K-05): the subsidiary CAPEX the project delivers and the machine need at its origin (as typed,
 * Arche's references), published to Arche in pub_projets; the editor for the director and the project's leads.
 */
export function CapexLinkCard({ link, code, canEdit, t }: { link: { capexCode: string | null; needRef: string | null }; code: string; canEdit: boolean; t: T }) {
  return (
    <Card className={s.listCard}>
      <div className={s.headTop}>
        <div className={s.titleCol}>
          <CardTitle>{t('CAPEX link')}</CardTitle>
          <span className={s.subtitle}>{t('The subsidiary CAPEX this project delivers · shared with the CAPEX application')}</span>
        </div>
      </div>
      <div className={s.rateLine}>
        <span>{t('CAPEX code')}</span>
        <span className={s.num}>{link.capexCode ?? '—'}</span>
        <span className={s.meta}>{link.capexCode ? (link.needRef ?? t('No machine need')) : t('No CAPEX')}</span>
      </div>
      {canEdit && (
        <CapexLinkForm
          code={code}
          capexCode={link.capexCode ?? ''}
          needRef={link.needRef ?? ''}
          labels={{ capex: t('CAPEX code'), need: t('Machine need'), save: t('Save CAPEX link'), saved: t('CAPEX link saved') }}
        />
      )}
    </Card>
  );
}

/** "Internal" badge of a client that is a group subsidiary (R-190): register rows and the Contract screen's "Client" card. */
export function InternalClientTag({ t }: { t: T }) {
  return (
    <Tag tone="outline" size="xs" title={t('Internal client (group subsidiary)')}>
      {t('Internal')}
    </Tag>
  );
}

/**
 * "Client" card (R-190, Arche K-05): the project's registered client, external or a group subsidiary (internal client — it follows
 * the project in the CAPEX application, never in the client portal), published in pub_projets; the editor for the director.
 */
export function ProjectClientCard({ client, code, canEdit, subsidiaries, subsidiarySource = 'matrix', modulus = null, t, lang }: {
  client: { name: string; isInternal: boolean; subsidiaryCode: string | null; modulusArchived?: boolean; modulusMissing?: boolean } | null; code: string; canEdit: boolean;
  /** Matrix D21: the subsidiaries offered, and where they come from (Matrix, or the CAPEX application while Matrix has none). */
  subsidiaries: { code: string; name: string }[]; subsidiarySource?: 'matrix' | 'capex';
  /**
   * K-4: the clients come from Modulus (MODULUS_SOURCE not `off`) — the card is read-only, with a link to the customer's sheet in
   * Modulus (`href`: the customer's sheet, else Modulus's register); null = Keystone is the source (the director's editor).
   */
  modulus?: { href: string } | null;
  t: T; lang: Lang;
}) {
  if (!client) return null;
  const options = subsidiaries.map((x) => ({ value: x.code, label: `${x.code} · ${dataText(x.name, lang)}` }));
  if (client.subsidiaryCode && !subsidiaries.some((x) => x.code === client.subsidiaryCode)) options.unshift({ value: client.subsidiaryCode, label: client.subsidiaryCode });
  return (
    <Card className={s.listCard}>
      <div className={s.headTop}>
        <div className={s.titleCol}>
          <CardTitle>{t('Client')}</CardTitle>
          <span className={s.subtitle}>{t('A group subsidiary follows its projects in the CAPEX application, not in the client portal')}</span>
        </div>
      </div>
      <div className={s.rateLine}>
        <span className={s.clientName}>
          {dataText(client.name, lang)}
          {client.isInternal && <InternalClientTag t={t} />}
        </span>
        <span className={s.num}>{client.isInternal ? (client.subsidiaryCode ?? '—') : ''}</span>
        <span className={s.meta}>{client.isInternal ? t('Group subsidiary') : t('External client')}</span>
      </div>
      {modulus && (
        <div className={s.rateLine}>
          <span className={s.meta}>
            {client.modulusMissing ? t('Not published by Modulus') : client.modulusArchived ? t('Archived in Modulus') : t('Clients are managed in Modulus')}
          </span>
          <a className={s.meta} href={modulus.href} target="_blank" rel="noreferrer">{t('Open in Modulus')}</a>
          {canEdit ? <ModulusRefreshButton code={code} labels={{ refresh: t('Read Modulus now'), refreshed: t('Clients read from Modulus') }} /> : <span />}
        </div>
      )}
      {canEdit && !modulus && (
        <InternalClientForm
          code={code}
          isInternal={client.isInternal}
          subsidiaryCode={client.subsidiaryCode ?? ''}
          subsidiaries={options}
          labels={{
            kind: t('Client type'), external: t('External client'), internal: t('Internal client (group subsidiary)'), subsidiary: t('Subsidiary'),
            unknown: t('Not known yet'), save: t('Save client type'), saved: t('Client type saved'),
            source: subsidiarySource === 'matrix' ? t('Subsidiaries published by Matrix') : t('Subsidiaries of the CAPEX application (Matrix publishes none yet)'),
            refresh: t('Refresh the list'), refreshed: t('Subsidiaries list refreshed'),
          }}
        />
      )}
    </Card>
  );
}

export function ContractScreen({ view, code, canEdit, canSetRate, context, forms, t, capexCard }: ContractScreenProps) {
  const add = (kind: 'amendment' | 'bond' | 'milestone', label: string) =>
    canEdit && <FormButton kind={kind} code={code} context={context} form={forms[kind]} label={t(label)} size="xs" push nowrap />;
  const base = view.milestones.filter((m) => m.group == null);
  // Delivery 8 (R-077, C-7a): editors correct a planned milestone (Edit · Remove) — the actions column only for them.
  const actions = canEdit && !!forms.editMilestone;
  const cols = actions ? 6 : 5;
  const row = (m: ContractView['milestones'][number]) => (
    <tr key={m.id} className={cx(!m.billable && s.muted)}>
      <td>
        <span className={s.strong}>
          {m.id} · {m.label}
        </span>
      </td>
      <td className={cx(s.right, s.num)}>{m.share}</td>
      <td className={cx(s.right, s.num)}>{m.amount}</td>
      <td className={cx(s.num, s.nowrap)}>{m.due}</td>
      <td className={s.condition}>{m.condition}</td>
      {actions && (
        <td className={s.actionCell}>
          {m.planned && forms.editMilestone && (
            <span className={s.milestoneActions}>
              <EditMilestoneButton
                code={code} number={m.id} context={`${context} · ${m.id}`} form={forms.editMilestone(m.group != null)} values={m.edit}
                label={t('Edit')} ariaLabel={`${t('Edit payment milestone')} ${m.id}`}
              />
              <RemoveMilestoneButton
                code={code} number={m.id} label={t('Remove')} ariaLabel={`${t('Remove')} ${m.id}`} title={`${t('Remove payment milestone')} ${m.id}`}
                text={t('The milestone leaves the contractual schedule; its number is not reused.')} cancel={t('Cancel')}
              />
            </span>
          )}
        </td>
      )}
    </tr>
  );
  return (
    <Stack>
      <KpiGrid>
        {view.kpis.map((k) => (
          <KpiTile key={k.label} label={k.label} value={k.value} sub={k.sub} color={k.color} />
        ))}
      </KpiGrid>

      <Card className={s.sheetCard}>
        <div className={s.headTop}>
          <div className={s.titleCol}>
            <CardTitle>{t('Contract sheet')}</CardTitle>
            <span className={s.subtitle}>{t('Fill in the terms once · billing, change control and the client portal read from here')}</span>
          </div>
          <ButtonLink href={docHref(code, view.reference)} variant="ghost" size="xs" icon={FileText} push nowrap>
            {t('Open contract')}
          </ButtonLink>
        </div>
        <ContractSheetForm code={code} version={view.version} fields={view.fields} canEdit={canEdit} />
      </Card>

      <CurrencyCard fx={view.fx} code={code} canSetRate={canSetRate} t={t} />
      {capexCard}

      <div className={s.pair}>
        <Card className={s.listCard}>
          <div className={s.headCenter}>
            <CardTitle>{t('Amendments')}</CardTitle>
            {add('amendment', 'Add amendment')}
          </div>
          {view.amendments.map((a) => (
            <div key={a.position} className={s.row}>
              <span className={s.stack}>
                <span className={s.pretty}>{a.label}</span>
                <span className={s.meta}>{a.date}</span>
              </span>
              <span className={s.num}>{a.amount}</span>
              <span className={s.statusCell}>
                <span className={cx(a.tagClass, s.nowrap)}>{a.status}</span>
                {canEdit && a.canSend && (
                  <SendAmendmentButton code={code} position={a.position} label={t('Send for signature')} ariaLabel={`${t('Send for signature')} · ${a.label}`} />
                )}
                {canEdit && a.canSign && (
                  <SignAmendmentButton
                    code={code} position={a.position} context={context} form={forms.sign(a.doc)} label={t('Mark signed')} ariaLabel={`${t('Mark signed')} · ${a.label}`}
                  />
                )}
                {a.doc && (
                  <ButtonLink href={docHref(code, a.doc)} variant="ghost" size="mini" icon={FileText} nowrap aria-label={`${t('Open document')} ${a.doc}`} title={a.doc} />
                )}
              </span>
            </div>
          ))}
        </Card>
        <Card className={s.listCard}>
          <div className={s.headCenter}>
            <CardTitle>{t('Bonds & guarantees')}</CardTitle>
            {add('bond', 'Add guarantee')}
          </div>
          {view.bonds.map((b) => (
            <div key={b.position} className={s.row}>
              <span className={s.pretty}>{b.label}</span>
              <span className={s.num}>{b.amount}</span>
              <span className={s.statusCell}>
                <span className={cx(s.bondState, b.released && s.bondReleased)}>{b.state}</span>
                {canEdit && !b.released && (
                  <ReleaseBondButton code={code} position={b.position} context={context} form={forms.release} label={t('Release')} ariaLabel={`${t('Release')} · ${b.label}`} />
                )}
              </span>
            </div>
          ))}
        </Card>
      </div>

      <Card className={s.listCard}>
        <div className={s.headTop}>
          <div className={s.titleCol}>
            <CardTitle>{t('Payment milestones')}</CardTitle>
            <span className={s.subtitle}>{t('Contractual schedule · invoicing is tracked on the Billing page')}</span>
          </div>
          {add('milestone', 'Add payment milestone')}
        </div>
        <Table>
          <thead>
            <tr>
              <Th>{t('Milestone')}</Th>
              <Th align="right">{t('Share')}</Th>
              <Th align="right">{t('Amount')}</Th>
              <Th>{t('Contractual date')}</Th>
              <Th>{t('Condition')}</Th>
              {actions && <Th aria-label={t('Actions')} />}
            </tr>
          </thead>
          <tbody>
            {base.map(row)}
            <tr>
              <td className={s.totalCell}>{t(view.groups.length ? 'Base contract' : 'Total')}</td>
              <td className={cx(s.right, s.num, s.totalCell, !view.total.ok && s.alert)}>{view.total.share}</td>
              <td className={cx(s.right, s.num, s.totalCell)}>{view.groups.length ? view.baseTotal.amount : view.total.amount}</td>
              <td className={s.totalHint} />
              <td className={cx(s.totalHint, !view.total.ok && s.alert)}>{view.total.hint}</td>
              {actions && <td className={s.totalHint} />}
            </tr>
            {view.groups.map((g) => (
              <Fragment key={g.key}>
                <tr>
                  <td colSpan={cols} className={s.groupHead}>
                    <span className={s.pretty}>{g.label}</span> <span className={cx(g.tagClass, s.nowrap)}>{g.status}</span>
                    {g.note && <span className={s.meta}> · {g.note}</span>}
                  </td>
                </tr>
                {view.milestones.filter((m) => m.group === g.key).map(row)}
                <tr>
                  <td className={s.subtotalCell}>{t('Amendment total')}</td>
                  <td className={cx(s.right, s.num, s.subtotalCell, !g.ok && s.alert)}>{g.share}</td>
                  <td className={cx(s.right, s.num, s.subtotalCell)}>{g.amount}</td>
                  <td className={s.subtotalHint} />
                  <td className={cx(s.subtotalHint, !g.ok && s.alert)}>{g.hint}</td>
                  {actions && <td className={s.subtotalHint} />}
                </tr>
              </Fragment>
            ))}
            {view.groups.length > 0 && (
              <tr>
                <td className={s.totalCell}>{t('Total billable')}</td>
                <td className={s.totalCell} />
                <td className={cx(s.right, s.num, s.totalCell)}>{view.total.amount}</td>
                <td className={s.totalHint} />
                <td className={s.totalHint} />
                {actions && <td className={s.totalHint} />}
              </tr>
            )}
          </tbody>
        </Table>
      </Card>
    </Stack>
  );
}
