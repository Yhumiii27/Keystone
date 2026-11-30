// Contract — /projects/[code]/contract (docs/spec/04 §3, template 814–840, logic 4869–4889). Contract value and
// terms, the editable contract sheet, amendments, bonds & guarantees and the contractual payment schedule, read from
// the Contract DAL. Header primary "Add amendment" (AF `amendment`) for viewers who may edit the project's contract
// (hidden when the screen is outside their workspace, the project is read-only for them, or there is no contract).
// Breadcrumb extra = the contract reference as stored (it follows sheet edits).
// Delivery 7: amounts in the contract's currency and the project's "Currency & budget rate" (C-9, R-075 — set by the
// portfolio director and, since R-044, Finance; also on a project without contract), the payment rule (R-076), the amendments' signature cycle and own
// milestones, the guarantees' release (R-079). Delivery 9 (R-185): the project's "Equipment" card (equipment lines); R-190: the
// "Client" card (external client or group subsidiary — the director sets it). R-158: the "Incoterm" card (the contract's Incoterm and
// named place, the contract editors set it; the Shipments screen organises the transport from it). R-196: the "Project category" card
// (client project or R&D project — the director and the project's leads change it). K-4: with MODULUS_SOURCE not `off`, the
// "Client" card is read-only (the clients are Modulus's), with a link to the customer's sheet in Modulus.
import { EmptyState } from '@/components/app/EmptyState';
import { Stack } from '@/components/app/SectionCard';
import { PageHeader } from '@/components/app/shell/page-header';
import { CapexLinkCard, ContractScreen, CurrencyCard, ProjectClientCard } from '@/features/contract/contract-view';
import { FormButton } from '@/features/contract/form-button';
import {
  amendmentFormDef, bondFormDef, contractView, currencyView, editMilestoneFormDef, milestoneFormDef, releaseFormDef, signFormDef,
} from '@/features/contract/model';
import { EquipmentCard } from '@/features/contract/equipment-card';
import { IncotermCard } from '@/features/contract/incoterm-card';
import { ProjectCategoryCard } from '@/features/contract/category-card';
import { canSetProjectCategory } from '@/domain/project-category';
import { getProjectCategory } from '@/server/dal/project-category';
import { getContractIncoterm, listIncoterms } from '@/server/dal/incoterms';
import { canSetInternalClient } from '@/domain/internal-client';
import { canSeeFxExposure, canSetBudgetRate, canSetCapexLink, canSetProjectEquipment } from '@/domain/rights';
import { FxExposureCard } from '@/features/fx/fx-exposure-card';
import { businessToday } from '@/server/clock';
import { getProjectFxExposure } from '@/server/dal/fx';
import { listCatalogueChoices } from '@/server/dal/machine-catalogue';
import { listMachineTypeOptions } from '@/server/dal/mtypes';
import { listProjectEquipments } from '@/server/dal/project-equipment';
import { getCapexLink } from '@/server/dal/capex-link';
import { getProjectClient, listSubsidiaries } from '@/server/dal/internal-client';
import { clientsFromModulus, modulusUrl } from '@/server/integrations/modulus/clients';
import { modulusCustomerHref, modulusCustomersHref } from '@/server/integrations/modulus/links';
import { getContract } from '@/server/dal/contract';
import { getProjectFx } from '@/server/dal/currency';
import { getProjectContext } from '@/server/project-context';
import { getI18n } from '@/server/session';
import { projectLabelText } from '@/i18n/data-text';

export default async function ContractPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const ctx = await getProjectContext(code, 'contract');
  const projectCode = ctx.project.code;
  const canSetClient = canSetInternalClient(ctx.viewer.role) && ctx.canEdit('contract');
  const [{ t, lang }, contract, capexLink, equipment, types, catalogue, client, subsidiaries, category] = await Promise.all([
    getI18n(), getContract(projectCode), getCapexLink(projectCode), listProjectEquipments(projectCode), listMachineTypeOptions(), listCatalogueChoices(),
    getProjectClient(projectCode), canSetClient ? listSubsidiaries() : Promise.resolve(null), getProjectCategory(projectCode),
  ]);
  // C-9: the portfolio director and Finance (R-044) set the project's currency and budget rate.
  const canSetRate = canSetBudgetRate(ctx.viewer.role) && ctx.canEdit('contract');
  // R-190: the director and the project's leads set its CAPEX link (also on a project without contract).
  // R-196: client project or R&D project; the director and the project's leads change it (also on a project without contract).
  const categoryCard = <ProjectCategoryCard category={category} code={projectCode} canEdit={canSetProjectCategory(ctx.viewer.role, ctx.access) && ctx.canEdit('contract')} t={t} />;
  const capexCard = <CapexLinkCard link={capexLink} code={projectCode} canEdit={canSetCapexLink(ctx.viewer.role, ctx.access) && ctx.canEdit('contract')} t={t} />;
  // R-190: the project's client, external or a group subsidiary; the director sets it (also on a project without contract), among
  // Matrix's subsidiaries (D21; the CAPEX mirror's while Matrix publishes none).
  const clientCard = (
    <ProjectClientCard
      client={client} code={projectCode} canEdit={canSetClient} subsidiaries={subsidiaries?.list ?? []} subsidiarySource={subsidiaries?.source ?? 'matrix'}
      modulus={clientsFromModulus() ? { href: client?.modulusCode ? modulusCustomerHref(modulusUrl(), client.modulusCode) : modulusCustomersHref(modulusUrl()) } : null}
      t={t} lang={lang}
    />
  );
  // R-185: the project's equipment lines; the director and the project's leads edit them (also on a project without contract).
  const equipmentCard = (
    <EquipmentCard
      lines={equipment} code={projectCode} canEdit={canSetProjectEquipment(ctx.viewer.role, ctx.access) && ctx.canEdit('contract')} types={types} catalogue={catalogue}
      context={projectLabelText(ctx.project, lang)} t={t} lang={lang}
    />
  );

  // R-162 (P4): the project's FX exposure (contract to collect, open orders to pay, per currency other than the euro) — Finance and
  // the director read it.
  const fx = canSeeFxExposure(ctx.viewer.role) ? await getProjectFxExposure(projectCode, await businessToday()) : null;
  const fxCard = fx ? <FxExposureCard lines={[fx]} thresholds={fx.thresholds} t={t} lang={lang} /> : null;

  if (!contract)
    return (
      <>
        <PageHeader screen="contract" projectCode={projectCode} crumbExtra="" />
        <Stack>
          <EmptyState variant="boxed">{t('No contract registered for this project')}</EmptyState>
          <CurrencyCard fx={currencyView(await getProjectFx(projectCode), lang)} code={projectCode} canSetRate={canSetRate} t={t} />
          {fxCard}
          {equipmentCard}
          {categoryCard}
          {capexCard}
          {clientCard}
        </Stack>
      </>
    );

  const canEdit = ctx.canEdit('contract');
  const context = projectLabelText(ctx.project, lang);
  const currency = contract.sheet.currency;
  const [incoterm, incoterms] = await Promise.all([getContractIncoterm(projectCode), canEdit ? listIncoterms() : Promise.resolve([])]);
  const incotermCard = <IncotermCard value={incoterm} list={incoterms} code={projectCode} canEdit={canEdit} context={context} t={t} lang={lang} />;
  const forms = {
    amendment: amendmentFormDef(t, currency),
    bond: bondFormDef(t, currency),
    milestone: milestoneFormDef(t, contract.amendments, lang),
    sign: (doc: string | null) => signFormDef(t, contract.today, doc),
    release: releaseFormDef(t, contract.today),
    // Delivery 8 (R-077, C-7a): correcting a planned milestone (its basis stays).
    editMilestone: (onAmendment: boolean) => editMilestoneFormDef(t, onAmendment),
  };
  const primary = canEdit ? (
    <FormButton kind="amendment" code={projectCode} context={context} form={forms.amendment} label={t('Add amendment')} variant="primary" />
  ) : undefined;

  return (
    <>
      <PageHeader screen="contract" projectCode={projectCode} primary={primary} crumbExtra={contract.sheet.reference} />
      <ContractScreen view={contractView(contract, t, lang)} code={projectCode} canEdit={canEdit} canSetRate={canSetRate} context={context} forms={forms} t={t} capexCard={<>{fxCard}{incotermCard}{equipmentCard}{categoryCard}{capexCard}{clientCard}</>} />
    </>
  );
}
