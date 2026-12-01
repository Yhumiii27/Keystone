// Reference queries of Keystone's publications asked of Matrix after M-18 (Matrix defines and applies every `pub_` view; no
// Keystone migration creates one — src/server/db/pub-views-owned-by-matrix.test.ts). Each query is written once here, run on a
// migrated, seeded database by src/server/publications/definitions.test.ts, and copied by Matrix into its deposit
// (data/publications-depot.json) with `schema = 'keystone.'`. A published column is never removed or renamed; new ones at the end.
//
// ING-29 (owner, 27 Nov 2026; docs/delivery-9/notes-confidentiality.md):
// - pub_projets: the definition of 0071_project_category_share, column for column, plus `confidentialite` at the end
//   ('normal' | 'confidentiel') — « c'est Keystone qui donnera le niveau de confidentialité à Ingenium et aux autres softs ».
// - pub_equipes_projets (new): who is on each project's team — the named team (R-041, origin 'equipe'), the people assigned to
//   its tasks or named on its planning activities ('affectation'), its stakeholders who are internal persons ('partie_prenante').
//   Confidential projects included: the readers filter on membership (a confidential project is shown only to its team).
//   Internal directory data only (matricule, name, professional e-mail, Clavis person id); never an external contact.

/** `schema` = '' (PGlite tests, search_path) or 'keystone.' (the shared server, Matrix's deposit). */
export function pubProjetsDefinition(schema = ''): string {
  const s = schema;
  return `SELECT p.code,
       p.number             AS numero,
       p.analytic_code      AS code_analytique,
       p.kind               AS nature,
       p.name               AS nom,
       p.client_id,
       c.name               AS client,
       c.code3              AS client_code3,
       p.stage              AS phase_code,
       ls.label             AS phase,
       (p.stage NOT IN ('clos', 'annule')) AS imputable,
       pm.matricule         AS chef_projet_matricule,
       coalesce(pm.full_name, pm.short_name) AS chef_projet_nom,
       ps.city              AS ville,
       ps.country_name      AS pays,
       (SELECT string_agg(DISTINCT su.name, ' · ' ORDER BY su.name)
          FROM ${s}purchase_orders po
          JOIN ${s}suppliers su ON su.id = po.supplier_id
         WHERE po.project_id = p.id AND po.status NOT IN ('draft', 'cancelled')) AS fournisseurs,
       p.updated_at         AS maj_le,
       p.capex_code,
       p.besoin_ref,
       coalesce(c.is_internal, false) AS client_interne,
       c.subsidiary_code    AS filiale_code,
       p.category           AS categorie,
       (CASE p.confidentiality WHEN 'confidential' THEN 'confidentiel' ELSE 'normal' END)::text AS confidentialite
FROM ${s}projects p
LEFT JOIN ${s}clients c           ON c.id = p.client_id
LEFT JOIN ${s}persons pm          ON pm.id = p.pm_person_id
LEFT JOIN ${s}lifecycle_stages ls ON ls.code = p.stage
LEFT JOIN ${s}project_sites ps    ON ps.project_id = p.id`;
}

/** Columns of pub_projets, in order (0071's + confidentialite). */
export const PUB_PROJETS_COLUMNS = [
  'code', 'numero', 'code_analytique', 'nature', 'nom', 'client_id', 'client', 'client_code3', 'phase_code', 'phase', 'imputable', 'chef_projet_matricule',
  'chef_projet_nom', 'ville', 'pays', 'fournisseurs', 'maj_le', 'capex_code', 'besoin_ref', 'client_interne', 'filiale_code', 'categorie', 'confidentialite',
] as const;

export function pubEquipesProjetsDefinition(schema = ''): string {
  const s = schema;
  return `SELECT p.code                                AS projet_code,
       pe.matricule,
       coalesce(pe.full_name, pe.short_name) AS personne_nom,
       pe.email,
       e.origine,
       e.activite,
       u.entra_object_id                     AS personne_clavis_id,
       e.role,
       max(e.maj_le)                         AS maj_le
FROM (SELECT p0.id AS project_id, p0.pm_person_id AS person_id, 'equipe'::text AS origine, NULL::text AS activite, 'pm'::text AS role, p0.updated_at AS maj_le
        FROM ${s}projects p0
       WHERE p0.pm_person_id IS NOT NULL
      UNION ALL
      SELECT m.project_id, m.person_id, 'equipe', NULL, m.project_role, p1.updated_at
        FROM ${s}project_members m
        JOIN ${s}projects p1 ON p1.id = m.project_id
      UNION ALL
      SELECT t.project_id, t.assignee_person_id, 'affectation', coalesce(a.name, t.title), NULL, t.updated_at
        FROM ${s}tasks t
        LEFT JOIN ${s}activities a ON a.id = t.activity_id
       WHERE t.assignee_person_id IS NOT NULL
      UNION ALL
      SELECT a2.project_id, aa.person_id, 'affectation', a2.name, NULL, p2.updated_at
        FROM ${s}activity_assignments aa
        JOIN ${s}activities a2 ON a2.id = aa.activity_id
        JOIN ${s}projects p2   ON p2.id = a2.project_id
       WHERE aa.person_id IS NOT NULL
      UNION ALL
      SELECT st.project_id, st.person_id, 'partie_prenante', NULL, st.role, st.updated_at
        FROM ${s}stakeholders st
       WHERE st.person_id IS NOT NULL) e
JOIN ${s}projects p   ON p.id = e.project_id
JOIN ${s}persons pe   ON pe.id = e.person_id
LEFT JOIN ${s}users u ON u.person_id = pe.id
WHERE pe.client_id IS NULL
  AND NOT pe.is_contract_role
GROUP BY p.code, pe.id, pe.matricule, pe.full_name, pe.short_name, pe.email, e.origine, e.activite, u.entra_object_id, e.role`;
}

/** Columns of pub_equipes_projets, in order. */
export const PUB_EQUIPES_PROJETS_COLUMNS = [
  'projet_code', 'matricule', 'personne_nom', 'email', 'origine', 'activite', 'personne_clavis_id', 'role', 'maj_le',
] as const;

/**
 * DK-3 (Vector, owner's answer D-3 of 30 Nov 2026): pub_numeros_projets (new) — the numbers of the project chrono reserved without
 * a project by another tool (POST /api/v1/project-numbers): a spare part sold by a Modulus offer carries one. One row per
 * reservation; never a person. A reserved number is never a project's (`pub_projets.numero`), nor the reverse.
 */
export function pubNumerosProjetsDefinition(schema = ''): string {
  const s = schema;
  return `SELECT r.number       AS numero,
       r.code,
       r.client_code3,
       r.client_name  AS client,
       r.tool         AS outil,
       r.reference,
       r.purpose      AS objet,
       r.reserved_at  AS reserve_le
FROM ${s}project_number_reservations r`;
}

/** Columns of pub_numeros_projets, in order. */
export const PUB_NUMEROS_PROJETS_COLUMNS = ['numero', 'code', 'client_code3', 'client', 'outil', 'reference', 'objet', 'reserve_le'] as const;

/** Readers to grant (Matrix links, `lecture`). */
export const PUBLICATION_READERS = {
  pub_projets: ['codex_app', 'cursus_app', 'vigie_app', 'matrix_app', 'arche_app', 'crucible_app', 'ingenium_app', 'vector_app', 'modulus_app'],
  pub_equipes_projets: ['ingenium_app', 'codex_app', 'crucible_app', 'vigie_app', 'arche_app', 'vector_app', 'modulus_app', 'matrix_app'],
  pub_numeros_projets: ['vector_app', 'modulus_app', 'matrix_app'],
} as const;

// ── DI-K2 / DI-K3 (Ingenium, validated by the owner on 1 Dec 2026; docs/delivery-9/notes-di-k2-k3.md) ─────────────────────
// Takeover views (`pub_reprise_*`): TEMPORARY, one reader (`ingenium_app`), withdrawn by Matrix once Ingenium has imported the
// object (docs/spec/06-transition.md of Ingenium). Shape asked by Ingenium: one row per object — `nature`, `projet_code` (null for
// an object outside a project), `keystone_id` (Keystone's technical id as text, for Ingenium's transfer journal only), `donnees`
// (jsonb, French keys read by Ingenium's transfer plans) — plus `confidentialite` at the end (the project's level, null outside a
// project): confidential projects are published, the reader filters on membership (pub_equipes_projets), as for pub_projets.
// Business identifiers only; never a price (parts), never a person beyond the names Keystone already shows (authors, owners).

const conf = (p = 'p') => `(CASE ${p}.confidentiality WHEN 'confidential' THEN 'confidentiel' ELSE 'normal' END)::text`;

/** Columns of every pub_reprise_* view, in order. */
export const PUB_REPRISE_COLUMNS = ['nature', 'projet_code', 'keystone_id', 'donnees', 'confidentialite'] as const;

/** Engineering register: rules, inputs, deliverables (discipline records of Codex's index distributed to others), lists, checks, changes. */
export function pubRepriseRegistreIngenierieDefinition(schema = ''): string {
  const s = schema;
  return `SELECT 'regle'::text AS nature,
       NULL::text AS projet_code,
       r.pair AS keystone_id,
       jsonb_build_object('code', r.pair, 'libelle', r.label, 'position', r.position) AS donnees,
       NULL::text AS confidentialite
FROM ${s}eng_consistency_rules r
UNION ALL
SELECT 'entree', p.code, i.id::text,
       jsonb_build_object(
         'consommateur', i.consumer,
         'document', i.document_number,
         'revision', i.revision_in_use,
         'confirmee', i.acknowledged,
         'confirmee_le', i.acknowledged_at,
         'fournisseur', CASE WHEN d.service IN ('process', 'meca', 'elec', 'auto') THEN d.service ELSE coalesce(i.provider_party, 'client') END,
         'titre', coalesce(d.title, i.external_title, i.document_number),
         'position', i.position),
       ${conf()}
FROM ${s}eng_inputs i
JOIN ${s}projects p       ON p.id = i.project_id
LEFT JOIN ${s}documents d ON d.number = i.document_number
UNION ALL
SELECT 'livrable', p.code, d.id::text,
       jsonb_build_object(
         'numero', d.number,
         'titre', d.title,
         'type', d.type_code,
         'discipline', d.service,
         'revision', d.current_revision,
         'etat', d.status,
         'date', d.issued_on,
         'auteur', d.author_name,
         'destinataires', to_jsonb(d.recipients),
         'equipement', NULL),
       ${conf()}
FROM ${s}documents d
JOIN ${s}projects p ON p.id = d.project_id
WHERE d.service IN ('process', 'meca', 'elec', 'auto') AND cardinality(d.recipients) > 0
UNION ALL
SELECT 'liste', p.code, o.id::text,
       jsonb_build_object(
         'numero', o.number,
         'discipline', o.discipline,
         'nom', o.name,
         'destinataires', to_jsonb(o.recipients),
         'source', o.source,
         'document_source', NULL,
         'etat_keystone', o.state,
         'genere_le', o.generated_at,
         'genere_par', o.generated_by_name,
         'format', o.generated_format,
         'revision_source', NULL),
       ${conf()}
FROM ${s}eng_outputs o
JOIN ${s}projects p ON p.id = o.project_id
UNION ALL
SELECT 'controle', p.code, c.id::text,
       jsonb_build_object(
         'numero', c.number,
         'regle', c.rule_pair,
         'gravite', c.severity,
         'titre', c.title,
         'detail', nullif(c.detail, ''),
         'discipline', c.owner,
         'etat', c.status,
         'note', nullif(c.resolution_note, ''),
         'ferme_par', c.resolved_by_name,
         'ferme_le', c.resolved_at),
       ${conf()}
FROM ${s}eng_checks c
JOIN ${s}projects p ON p.id = c.project_id
UNION ALL
SELECT 'changement', p.code, ch.id::text,
       jsonb_build_object('date', ch.changed_on, 'texte', ch.text, 'destinataires', to_jsonb(ch.recipients), 'ordre', ch.sort_order),
       ${conf()}
FROM ${s}eng_changes ch
JOIN ${s}projects p ON p.id = ch.project_id`;
}

/** P&ID validation: the sheet of each project (one in Keystone), its tags and its five validation steps. */
export function pubReprisePidDefinition(schema = ''): string {
  const s = schema;
  return `SELECT 'feuille'::text AS nature,
       p.code AS projet_code,
       sh.id::text AS keystone_id,
       jsonb_build_object(
         'numero', sh.document_number,
         'titre', coalesce(d.title, 'P&ID'),
         'revision', sh.revision,
         'date', sh.issued_on,
         'folios', sh.sheet_count,
         'auteur', sh.author_name,
         'verificateur', sh.checker_name,
         'etat', sh.status) AS donnees,
       ${conf()} AS confidentialite
FROM ${s}pid_sheets sh
JOIN ${s}projects p       ON p.id = sh.project_id
LEFT JOIN ${s}documents d ON d.id = sh.document_id
UNION ALL
SELECT 'repere', p.code, t.id::text,
       jsonb_build_object(
         'feuille', sh.document_number,
         'repere', t.tag,
         'description', t.description,
         'type', t.kind,
         'perimetre', t.scope,
         'article', t.part_ref,
         'note', nullif(t.note, ''),
         'activite', nullif(t.activity_code, ''),
         'automate', t.plc_type,
         'retour_etat', nullif(t.state_feedback, ''),
         'role', t.role,
         'folio', t.sheet,
         'equipement', NULL,
         'rattache_par', t.mapped_by_name,
         'rattache_le', t.mapped_at,
         'position', t.position),
       ${conf()}
FROM ${s}pid_tags t
JOIN ${s}projects p        ON p.id = t.project_id
LEFT JOIN ${s}pid_sheets sh ON sh.project_id = t.project_id
UNION ALL
SELECT 'etape', p.code, NULL::text,
       jsonb_build_object(
         'feuille', sh.document_number,
         'position', st.position,
         'libelle', st.label,
         'etat', st.state,
         'date', st.date_on,
         'qui', nullif(st.who, '')),
       ${conf()}
FROM ${s}pid_validation_steps st
JOIN ${s}projects p        ON p.id = st.project_id
LEFT JOIN ${s}pid_sheets sh ON sh.project_id = st.project_id`;
}

/**
 * Technical reference of the parts: every column of `parts` but the prices, equivalents, assembly links (`position` counted from 1,
 * as Ingenium reads it; Keystone's drawing order), the recommended wear & spare lists of the systems (`rechange`).
 */
export function pubRepriseArticlesDefinition(schema = ''): string {
  const s = schema;
  return `SELECT 'article'::text AS nature,
       NULL::text AS projet_code,
       pa.id::text AS keystone_id,
       jsonb_build_object(
         'ref', pa.ref,
         'name', pa.name,
         'revision', pa.revision,
         'status', pa.status,
         'part_type', pa.part_type,
         'make_buy', pa.make_buy,
         'unit', pa.unit,
         'hs_code', pa.hs_code,
         'hs_non_applicable', pa.hs_not_applicable,
         'export_restriction', pa.export_restriction,
         'controle_export', pa.export_control,
         'export_verifie', pa.export_reviewed,
         'fabricant', su.name,
         'ref_fabricant', pa.manufacturer_ref,
         'delai_semaines', pa.lead_weeks,
         'usure_rechange', pa.wear_spare,
         'valide_le', pa.validated_at,
         'position', pa.position) AS donnees,
       NULL::text AS confidentialite
FROM ${s}parts pa
LEFT JOIN ${s}suppliers su ON su.id = pa.manufacturer_id
UNION ALL
SELECT 'equivalent', NULL, e.part_id::text || '/' || e.equivalent_part_id::text,
       jsonb_build_object('article', a.ref, 'equivalent', b.ref, 'type', 'equivalent', 'position', e.position),
       NULL
FROM ${s}part_equivalents e
JOIN ${s}parts a ON a.id = e.part_id
JOIN ${s}parts b ON b.id = e.equivalent_part_id
UNION ALL
SELECT 'structure', NULL, l.id::text,
       jsonb_build_object('parent', a.ref, 'enfant', b.ref, 'quantite', l.quantity, 'position', l.position + 1),
       NULL
FROM ${s}assembly_links l
JOIN ${s}parts a ON a.id = l.parent_part_id
JOIN ${s}parts b ON b.id = l.child_part_id
UNION ALL
SELECT 'rechange', NULL, sl.id::text,
       jsonb_build_object('systeme', a.ref, 'article', b.ref, 'type', sl.kind, 'quantite_par_systeme', sl.qty_per_system, 'note', sl.note, 'position', sl.position),
       NULL
FROM ${s}spare_list_lines sl
JOIN ${s}parts a ON a.id = sl.system_part_id
JOIN ${s}parts b ON b.id = sl.part_id`;
}

/** Engineering BOM: project lines (scope, activity, equipment R-185, note), root assemblies, revision comparisons. */
export function pubRepriseNomenclaturesDefinition(schema = ''): string {
  const s = schema;
  return `SELECT 'ligne'::text AS nature,
       p.code AS projet_code,
       l.id::text AS keystone_id,
       jsonb_build_object(
         'article', pa.ref,
         'quantite', l.quantity,
         'perimetre', l.scope,
         'activite', a.code,
         'equipement', eq.ref,
         'note', l.note,
         'parent', NULL,
         'position', l.position) AS donnees,
       ${conf()} AS confidentialite
FROM ${s}project_bom_lines l
JOIN ${s}projects p               ON p.id = l.project_id
JOIN ${s}parts pa                 ON pa.id = l.part_id
LEFT JOIN ${s}activities a        ON a.id = l.activity_id
LEFT JOIN ${s}project_equipments eq ON eq.id = l.equipment_id
UNION ALL
SELECT 'racine', p.code, r.id::text,
       jsonb_build_object('article', pa.ref, 'quantite', r.quantity, 'position', r.position),
       ${conf()}
FROM ${s}project_assembly_roots r
JOIN ${s}projects p ON p.id = r.project_id
JOIN ${s}parts pa   ON pa.id = r.root_part_id
UNION ALL
SELECT 'comparaison', NULL, rd.id::text,
       jsonb_build_object(
         'assemblage', pa.ref,
         'de', rd.from_revision,
         'a', rd.to_revision,
         'date', rd.diff_date,
         'eco', rd.eco_number,
         'lignes', coalesce((SELECT jsonb_agg(jsonb_build_object('chemin', dl.path, 'libelle', dl.name, 'quantite_de', dl.qty_from, 'quantite_a', dl.qty_to, 'type', dl.kind) ORDER BY dl.position)
                               FROM ${s}revision_diff_lines dl WHERE dl.diff_id = rd.id), '[]'::jsonb)),
       NULL
FROM ${s}revision_diffs rd
JOIN ${s}parts pa ON pa.id = rd.assembly_part_id`;
}

/** Drawings of the PDM vault mirrored by Keystone (standard drawings: no project) and their superseded revisions. */
export function pubReprisePlansDefinition(schema = ''): string {
  const s = schema;
  return `SELECT 'plan'::text AS nature,
       NULL::text AS projet_code,
       dw.id::text AS keystone_id,
       jsonb_build_object(
         'numero', dw.number,
         'titre', dw.title,
         'article', pa.ref,
         'revision', dw.revision,
         'etat', dw.state,
         'chemin', dw.vault_path,
         'depose_par', dw.checked_in_by_name,
         'depose_le', dw.checked_in_on,
         'eco', dw.eco_number,
         'formats', dw.formats,
         'pdm_id', dw.pdm_id) AS donnees,
       NULL::text AS confidentialite
FROM ${s}drawings dw
LEFT JOIN ${s}parts pa ON pa.id = dw.part_id
UNION ALL
SELECT 'revision', NULL, dw.id::text || '/' || r.revision,
       jsonb_build_object('plan', dw.number, 'revision', r.revision, 'etat', 'obsolete', 'depose_le', r.checked_in_on, 'eco', r.eco_number),
       NULL
FROM ${s}drawing_revisions r
JOIN ${s}drawings dw ON dw.id = r.drawing_id
WHERE NOT r.is_current`;
}

/** Engineering pack (R-191): the standard list of each machine type, the projects' equipments, the document types counted. */
export function pubReprisePackDefinition(schema = ''): string {
  const s = schema;
  return `SELECT 'liste_type'::text AS nature,
       NULL::text AS projet_code,
       f.machine_type_code || '/' || f.family AS keystone_id,
       jsonb_build_object('type_machine', f.machine_type_code, 'famille', f.family, 'poids', f.weight, 'minimum', f.min_expected) AS donnees,
       NULL::text AS confidentialite
FROM ${s}machine_type_pack_families f
UNION ALL
SELECT 'equipement', p.code, eq.id::text,
       jsonb_build_object('equipement', eq.ref, 'type_machine', eq.machine_type_code, 'quantite', eq.quantity, 'position', eq.position),
       ${conf()}
FROM ${s}project_equipments eq
JOIN ${s}projects p ON p.id = eq.project_id
UNION ALL
SELECT 'type_document', NULL, dt.code,
       jsonb_build_object('type', dt.code, 'famille', dt.pack_family),
       NULL
FROM ${s}document_types dt
WHERE dt.pack_family IS NOT NULL`;
}

/** Interfaces owed by the client or third parties (no discussion points, equipment or deliverables in Keystone). */
export function pubRepriseInterfacesDefinition(schema = ''): string {
  const s = schema;
  return `SELECT 'interface'::text AS nature,
       p.code AS projet_code,
       i.id::text AS keystone_id,
       jsonb_build_object(
         'numero', i.number,
         'titre', i.title,
         'cote', i.keystone_side,
         'autre_partie', i.other_party,
         'donnee_attendue', i.data_expected,
         'date_besoin', i.needed_by,
         'recue_le', i.provided_on,
         'etat', i.status,
         'responsable', i.owner_name,
         'email_responsable', pe.email,
         'equipement', NULL,
         'livrables', '[]'::jsonb,
         'position', i.position) AS donnees,
       ${conf()} AS confidentialite
FROM ${s}project_interfaces i
JOIN ${s}projects p      ON p.id = i.project_id
LEFT JOIN ${s}persons pe ON pe.id = i.owner_person_id AND pe.client_id IS NULL`;
}

/** CE technical file (R-160): the reference checklists (active entries) and one file per equipment line. */
export function pubRepriseCeDefinition(schema = ''): string {
  const s = schema;
  return `SELECT 'exigence'::text AS nature,
       NULL::text AS projet_code,
       ci.id::text AS keystone_id,
       jsonb_build_object('liste', ci.kind, 'code', ci.code, 'titre', ci.title, 'position', ci.position, 'par_defaut', ci.is_default) AS donnees,
       NULL::text AS confidentialite
FROM ${s}ce_checklist_items ci
WHERE ci.active
UNION ALL
SELECT 'dossier', p.code, cf.id::text,
       jsonb_build_object(
         'equipement', eq.ref,
         'regime', cf.regime,
         'categorie', cf.category,
         'procedure', cf.route,
         'normes', cf.standards,
         'analyse_risques', cf.risk_assessment_ref,
         'notice', cf.instructions_ref,
         'declaration', cf.declaration_ref,
         'signataire', cf.declaration_signatory,
         'declaration_le', cf.declaration_on,
         'marquage_le', cf.ce_marking_on,
         'mise_sur_le_marche_le', NULL,
         'exigences', cf.ehsr,
         'rubriques', coalesce((SELECT jsonb_object_agg(k.key, jsonb_build_object(
                                         'statut', k.value->>'status',
                                         'document_codex', k.value->>'codexRef',
                                         'livrable_keystone', k.value->>'deliverable'))
                                  FROM jsonb_each(cf.tech_file) k), '{}'::jsonb)),
       ${conf()}
FROM ${s}ce_files cf
JOIN ${s}projects p            ON p.id = cf.project_id
JOIN ${s}project_equipments eq ON eq.id = cf.equipment_id`;
}

/**
 * DI-K3 (durable view, R-185): the equipments a project supplies — one row per equipment line (EQ-01…), machine type, quantity,
 * typed label, position, catalogue entry (code and version, Modulus's codes once the catalogue moves there), Arche need, update.
 */
export function pubEquipementsProjetDefinition(schema = ''): string {
  const s = schema;
  return `SELECT p.code              AS projet_code,
       eq.ref,
       eq.machine_type_code AS type_machine,
       eq.quantity          AS quantite,
       eq.label             AS libelle,
       eq.position,
       eq.catalogue_code    AS code_catalogue,
       eq.updated_at        AS maj_le,
       eq.catalogue_version AS version_catalogue,
       eq.besoin_ref,
       ${conf()}            AS confidentialite
FROM ${s}project_equipments eq
JOIN ${s}projects p ON p.id = eq.project_id`;
}

/** Columns of pub_equipements_projet, in order. */
export const PUB_EQUIPEMENTS_PROJET_COLUMNS = [
  'projet_code', 'ref', 'type_machine', 'quantite', 'libelle', 'position', 'code_catalogue', 'maj_le', 'version_catalogue', 'besoin_ref', 'confidentialite',
] as const;

/** The takeover views (DI-K2) by name, with their reference query. */
export const REPRISE_DEFINITIONS = {
  pub_reprise_registre_ingenierie: pubRepriseRegistreIngenierieDefinition,
  pub_reprise_pid: pubReprisePidDefinition,
  pub_reprise_articles: pubRepriseArticlesDefinition,
  pub_reprise_nomenclatures: pubRepriseNomenclaturesDefinition,
  pub_reprise_plans: pubReprisePlansDefinition,
  pub_reprise_pack: pubReprisePackDefinition,
  pub_reprise_interfaces: pubRepriseInterfacesDefinition,
  pub_reprise_ce: pubRepriseCeDefinition,
} as const;

/** Readers of the DI-K2 / DI-K3 publications (Matrix links, `lecture`). The takeover views have one reader, temporarily. */
export const INGENIUM_PUBLICATION_READERS: Record<keyof typeof REPRISE_DEFINITIONS | 'pub_equipements_projet', readonly string[]> = {
  pub_reprise_registre_ingenierie: ['ingenium_app'],
  pub_reprise_pid: ['ingenium_app'],
  pub_reprise_articles: ['ingenium_app'],
  pub_reprise_nomenclatures: ['ingenium_app'],
  pub_reprise_plans: ['ingenium_app'],
  pub_reprise_pack: ['ingenium_app'],
  pub_reprise_interfaces: ['ingenium_app'],
  pub_reprise_ce: ['ingenium_app'],
  pub_equipements_projet: ['ingenium_app'],
};
