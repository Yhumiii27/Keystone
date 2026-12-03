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
       max(e.maj_le)                         AS maj_le,
       ${conf()}                             AS confidentialite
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
GROUP BY p.code, p.confidentiality, pe.id, pe.matricule, pe.full_name, pe.short_name, pe.email, e.origine, e.activite, u.entra_object_id, e.role`;
}

/** Columns of pub_equipes_projets, in order (v1, then `confidentialite` at the end: audit of 1 Dec 2026). */
export const PUB_EQUIPES_PROJETS_COLUMNS = [
  'projet_code', 'matricule', 'personne_nom', 'email', 'origine', 'activite', 'personne_clavis_id', 'role', 'maj_le', 'confidentialite',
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
  // Contract taches-v1 (Norma 2.4): read by Matrix only, which unites every tool's pub_taches into matrix.pub_taches.
  pub_taches: ['matrix_app'],
} as const;

// ── Contract taches-v1 (Norma 2.4; owner's decisions TA-1 to TA-16 of 27 Nov 2026; docs/delivery-9/notes-pub-taches.md) ───────
// keystone.pub_taches: Keystone's open tasks and approvals (« My tasks », « My approvals ») and the tasks done within 30 days, one
// row per recipient, from the projection published_tasks (src/server/tasks/projection.ts). Only the recipients known to Clavis
// (`personne_id` = users.entra_object_id, set at their first sign-in) are published. Phase 1: no decision from another tool
// (`decision_a_distance` false: the deep link opens Keystone). A confidential project's rows are `sensible` (ING-29).

/** Columns of pub_taches, in the contract's order (taches-v1 § 2). */
export const PUB_TACHES_COLUMNS = [
  'outil', 'tache_id', 'nature', 'type', 'type_libelle', 'type_libelle_en', 'objet_ref', 'titre', 'personne_id', 'pour_le_compte_de', 'etat', 'resultat',
  'echeance', 'priorite', 'actions', 'decision_a_distance', 'sensible', 'projet', 'site', 'filiale', 'lien', 'version', 'cree_le', 'maj_le',
] as const;

export function pubTachesDefinition(schema = ''): string {
  const s = schema;
  return `SELECT 'keystone'::text       AS outil,
       t.task_id              AS tache_id,
       t.nature,
       t.type,
       t.type_label           AS type_libelle,
       t.type_label_en        AS type_libelle_en,
       t.object_ref           AS objet_ref,
       t.title                AS titre,
       t.person_id            AS personne_id,
       t.on_behalf_of         AS pour_le_compte_de,
       t.state                AS etat,
       NULL::text             AS resultat,
       t.due_on               AS echeance,
       t.priority             AS priorite,
       t.actions,
       false                  AS decision_a_distance,
       t.sensitive            AS sensible,
       t.project_code         AS projet,
       NULL::text             AS site,
       c.subsidiary_code      AS filiale,
       t.link                 AS lien,
       t.version,
       t.created_at           AS cree_le,
       t.updated_at           AS maj_le
FROM ${s}published_tasks t
LEFT JOIN ${s}projects p ON p.code = t.project_code
LEFT JOIN ${s}clients c  ON c.id = p.client_id
WHERE t.person_id IS NOT NULL`;
}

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

// ── Confidentiality of the projects on every project publication (audit of 1 Dec 2026; ING-29) ──────────────────────────────
// Until now only pub_projets carried `confidentialite`: a reader of a milestone, a deliverable, a lesson learned or the progress of
// a project had to join pub_projets to know the project was confidential, and nothing in those views said so. Each reference query
// below is the view's current definition (the migration named above it, column for column, unchanged) wrapped once, with
// `confidentialite` added AT THE END: 'normal' | 'confidentiel' from the project the row belongs to, null when the row has no
// Keystone project (journal lines outside a project, a machine whose project code Keystone does not know). Nothing is filtered:
// confidential projects stay published and the readers apply the level with the team (pub_equipes_projets), as for pub_projets.
// No migration changes: Matrix replaces the views (CREATE OR REPLACE VIEW accepts a column added at the end) — request
// docs/delivery-9/notes-confidentiality-share.md. Checked by definitions.test.ts against the migrated views (same rows).

/** The project's level, null when the row has no Keystone project (`kp` the outer join on projects). */
const confOrNull = (p: string) => `(CASE WHEN ${p}.id IS NULL THEN NULL WHEN ${p}.confidentiality = 'confidential' THEN 'confidentiel' ELSE 'normal' END)::text`;

interface ProjectShare {
  /** The view's column holding the project code. */
  projectColumn: string;
  /** The view's current definition (`s` = '' or 'keystone.'). */
  source: (s: string) => string;
}

/** Project publications defined by migrations before M-18, with their current definition (latest migration that defines each). */
export const PROJECT_SHARE_SOURCES: Record<string, ProjectShare> = {
  // 0035_share.sql
  pub_activites: { projectColumn: 'project_code', source: (s: string) => `SELECT p.code   AS project_code,
       a.code,
       a.name
FROM ${s}activities a
JOIN ${s}projects p ON p.id = a.project_id` },
  // 0035_share.sql
  pub_affectations: { projectColumn: 'projet_code', source: (s: string) => `SELECT 'rotation'::text      AS source,
       r.id                  AS affectation_id,
       pe.matricule,
       coalesce(pe.full_name, r.person_name) AS personne_nom,
       p.code                AS projet_code,
       p.name                AS projet_nom,
       c.name                AS client,
       NULL::text            AS activite_code,
       r.role_on_site        AS activite,
       r.from_on             AS du,
       r.to_on               AS au,
       coalesce(s.site_name, ps.city) AS lieu,
       coalesce(s.country, ps.country_name) AS pays,
       co.iso2               AS pays_iso2,
       NULL::numeric         AS heures_prevues
FROM ${s}site_rotations r
JOIN ${s}projects p            ON p.id = r.project_id
JOIN ${s}persons pe            ON pe.id = r.person_id
LEFT JOIN ${s}clients c        ON c.id = p.client_id
LEFT JOIN ${s}site_sheets s    ON s.project_id = r.project_id
LEFT JOIN ${s}project_sites ps ON ps.project_id = r.project_id
LEFT JOIN ${s}countries co     ON co.name = coalesce(s.country, ps.country_name)
WHERE pe.matricule IS NOT NULL
UNION ALL
SELECT 'planning', aa.id, pe.matricule, coalesce(pe.full_name, pe.short_name), p.code, p.name, c.name,
       a.code, a.name,
       coalesce(a.start_date, a.early_start_date), coalesce(a.finish_date, a.early_finish_date),
       ps.city, ps.country_name, co.iso2, aa.planned_hours
FROM ${s}activity_assignments aa
JOIN ${s}activities a          ON a.id = aa.activity_id
JOIN ${s}projects p            ON p.id = a.project_id
JOIN ${s}persons pe            ON pe.id = aa.person_id
LEFT JOIN ${s}clients c        ON c.id = p.client_id
LEFT JOIN ${s}project_sites ps ON ps.project_id = p.id
LEFT JOIN ${s}countries co     ON co.name = ps.country_name
WHERE pe.matricule IS NOT NULL
  AND coalesce(a.start_date, a.early_start_date) IS NOT NULL
  AND coalesce(a.finish_date, a.early_finish_date) IS NOT NULL` },
  // 0038_share_followup.sql
  pub_avancement_projets: { projectColumn: 'projet_code', source: (s: string) => `SELECT p.code              AS projet_code,
       sp.situation_on     AS date_situation,
       sp.progress_pct     AS avancement_physique_pct,
       sp.spi,
       coalesce((SELECT max(coalesce(a.finish_date, a.early_finish_date)) FROM ${s}activities a WHERE a.project_id = p.id),
                p.planned_finish_date) AS fin_prevue_le,
       CASE WHEN c.id IS NOT NULL THEN round(c.base_amount_keur * fx.rate, 3) ELSE bp.contract_value_keur END AS montant_contrat_keur,
       CASE WHEN c.id IS NOT NULL THEN round(coalesce(av.signed, 0) * fx.rate, 3) END AS montant_avenants_keur,
       CASE WHEN c.id IS NOT NULL OR bp.project_id IS NOT NULL THEN round(coalesce(inv.amount, 0) + coalesce(lg.amount, 0), 3) END AS facture_keur,
       greatest(p.updated_at, sp.updated_at, c.updated_at, bp.updated_at, av.changed, inv.changed, lg.changed) AS maj_le
FROM ${s}projects p
LEFT JOIN ${s}share_project_progress sp ON sp.project_id = p.id
LEFT JOIN ${s}contracts c               ON c.project_id = p.id
LEFT JOIN ${s}billing_plans bp          ON bp.project_id = p.id
CROSS JOIN LATERAL (
  SELECT CASE WHEN coalesce(c.currency, 'EUR') = 'EUR' THEN 1::numeric
              WHEN c.currency = p.currency AND p.budget_rate > 0 THEN p.budget_rate
              ELSE 1::numeric END AS rate
) fx
CROSS JOIN LATERAL (
  SELECT sum(am.amount_keur) FILTER (WHERE am.status = 'signed') AS signed, max(am.updated_at) AS changed
  FROM ${s}contract_amendments am WHERE am.contract_id = c.id
) av
CROSS JOIN LATERAL (
  SELECT sum(ci.amount_keur * CASE WHEN coalesce(ci.currency, 'EUR') = 'EUR' THEN 1::numeric
                                   WHEN ci.currency = p.currency AND p.budget_rate > 0 THEN p.budget_rate
                                   ELSE 1::numeric END) AS amount,
         max(ci.created_at) AS changed
  FROM ${s}customer_invoices ci JOIN ${s}payment_milestones pm ON pm.id = ci.payment_milestone_id
  WHERE pm.project_id = p.id
) inv
CROSS JOIN LATERAL (
  SELECT sum(pm.amount_keur) FILTER (WHERE pm.status <> 'planned') AS amount, max(pm.updated_at) AS changed
  FROM ${s}payment_milestones pm WHERE pm.project_id = p.id AND pm.contract_id IS NULL
) lg` },
  // 0038_share_followup.sql
  pub_avenants: { projectColumn: 'projet_code', source: (s: string) => `SELECT p.code              AS projet_code,
       'AV-' || lpad((a.position + 1)::text, 2, '0') AS numero,
       a.subject           AS objet,
       round(a.amount_keur * CASE WHEN coalesce(c.currency, 'EUR') = 'EUR' THEN 1::numeric
                                  WHEN c.currency = p.currency AND p.budget_rate > 0 THEN p.budget_rate
                                  ELSE 1::numeric END, 3) AS montant_keur,
       cr.schedule_days    AS delai_jours,
       CASE WHEN a.status = 'signed' THEN 'signe'
            WHEN cr.status = 'rejected' THEN 'refuse'
            ELSE 'propose' END AS statut,
       a.signed_on         AS signe_le,
       greatest(a.updated_at, cr.updated_at) AS maj_le
FROM ${s}contract_amendments a
JOIN ${s}contracts c             ON c.id = a.contract_id
JOIN ${s}projects p              ON p.id = c.project_id
LEFT JOIN ${s}change_requests cr ON cr.id = a.change_request_id
WHERE a.status <> 'draft'` },
  // 0035_share.sql
  pub_chantiers: { projectColumn: 'projet_code', source: (s: string) => `SELECT p.code               AS projet_code,
       p.name               AS projet_nom,
       c.name               AS client,
       s.site_name          AS lieu,
       ps.city              AS ville,
       s.country            AS pays,
       co.iso2              AS pays_iso2,
       s.start_on           AS debut,
       s.end_on             AS fin,
       pm.matricule         AS chef_projet_matricule,
       coalesce(pm.full_name, pm.short_name) AS chef_projet_nom,
       s.updated_at         AS maj_le
FROM ${s}site_sheets s
JOIN ${s}projects p            ON p.id = s.project_id
LEFT JOIN ${s}clients c        ON c.id = p.client_id
LEFT JOIN ${s}persons pm       ON pm.id = p.pm_person_id
LEFT JOIN ${s}project_sites ps ON ps.project_id = p.id
LEFT JOIN ${s}countries co     ON co.name = s.country` },
  // 0064_shipments_share.sql
  pub_expeditions: { projectColumn: 'projet_code', source: (s: string) => `SELECT p.code              AS projet_code,
       s.ref               AS expedition_ref,
       (SELECT string_agg(pe.ref || ' · ' || CASE WHEN pe.quantity > 1 THEN pe.quantity::text || ' × ' ELSE '' END || pe.machine_type_code, ', ' ORDER BY pe.position, pe.ref)
          FROM ${s}shipment_equipments se JOIN ${s}project_equipments pe ON pe.id = se.equipment_id
         WHERE se.shipment_id = s.id) AS equipements,
       s.status            AS statut,
       s.mode,
       i.code              AS incoterm,
       c.incoterm_place    AS incoterm_lieu,
       s.origin            AS origine,
       s.destination,
       s.etd,
       s.eta,
       s.atd               AS depart_reel_le,
       s.ata               AS arrivee_reelle_le,
       s.received_on       AS receptionnee_le,
       (SELECT count(*)::int FROM ${s}shipment_loads sl WHERE sl.shipment_id = s.id) AS nb_chargements,
       (SELECT count(*)::int FROM ${s}shipment_punch_items sp JOIN ${s}punch_items pi ON pi.id = sp.punch_item_id
         WHERE sp.shipment_id = s.id AND pi.status <> 'closed') AS nb_reserves_ouvertes,
       s.updated_at        AS maj_le
FROM ${s}shipments s
JOIN ${s}projects p          ON p.id = s.project_id
LEFT JOIN ${s}contracts c    ON c.project_id = p.id
LEFT JOIN ${s}incoterms i    ON i.id = c.incoterm_id` },
  // 0038_share_followup.sql
  pub_jalons: { projectColumn: 'projet_code', source: (s: string) => `SELECT p.code               AS projet_code,
       m.id                 AS jalon_id,
       m.name               AS nom,
       m.position,
       m.baseline_month     AS mois_reference,
       m.forecast_month     AS mois_prevu,
       m.status             AS statut,
       a.code               AS activite_code,
       a.finish_date        AS date_fin_activite,
       greatest(m.updated_at, a.updated_at, a.scheduled_at) AS maj_le
FROM ${s}milestones m
JOIN ${s}projects p        ON p.id = m.project_id
LEFT JOIN ${s}activities a ON a.id = m.activity_id` },
  // 0064_shipments_share.sql
  pub_jalons_projets: { projectColumn: 'projet_code', source: (s: string) => `WITH standing AS (
  SELECT t.project_id, s.seq, t.effective_on, t.created_at
  FROM ${s}stage_transitions t
  JOIN ${s}lifecycle_stages s ON s.code = t.to_stage
  WHERE t.mode <> 'revert'
    AND t.validation_status IS DISTINCT FROM 'rejected'
    AND s.seq IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM ${s}stage_transitions r WHERE r.reverts_transition_id = t.id)
)
SELECT p.code              AS projet_code,
       j.jalon_code,
       coalesce(j.prevu, cm.prevu, j.ship_prevu, CASE WHEN j.ship_decides THEN j.ship_reel ELSE coalesce(j.ship_reel, j.reel, cm.reel) END) AS prevu_le,
       cm.reference        AS reference_le,
       CASE WHEN j.ship_decides THEN j.ship_reel ELSE coalesce(j.ship_reel, j.reel, cm.reel) END AS reel_le,
       greatest(p.updated_at, e.changed, j.changed, cm.changed, shp.changed) AS maj_le
FROM ${s}projects p
LEFT JOIN ${s}contracts c    ON c.project_id = p.id
LEFT JOIN ${s}site_sheets ss ON ss.project_id = p.id
CROSS JOIN LATERAL (
  SELECT min(st.effective_on) FILTER (WHERE st.seq >= 4)  AS etudes,
         min(st.effective_on) FILTER (WHERE st.seq >= 5)  AS approvisionnements,
         min(st.effective_on) FILTER (WHERE st.seq >= 8)  AS expedition,
         min(st.effective_on) FILTER (WHERE st.seq >= 9)  AS chantier,
         min(st.effective_on) FILTER (WHERE st.seq >= 12) AS clos,
         max(st.created_at) AS changed
  FROM standing st WHERE st.project_id = p.id
) e
CROSS JOIN LATERAL (
  SELECT max(i.planned_on) AS planned, max(i.updated_at) AS changed
  FROM ${s}itp_plans ip JOIN ${s}itp_inspections i ON i.plan_id = ip.id
  WHERE ip.project_id = p.id AND i.stage = 'fat'
) fat
CROSS JOIN LATERAL (
  SELECT max(cs.date_on) AS planned,
         CASE WHEN count(*) > 0 AND bool_and(cs.status = 'done') THEN max(cs.date_on) END AS done
  FROM ${s}commissioning_systems sy JOIN ${s}commissioning_steps cs ON cs.system_id = sy.id
  WHERE sy.project_id = p.id AND cs.step = 'sat'
) sat
CROSS JOIN LATERAL (
  SELECT max(sp.planned_on) AS planned, max(sp.created_at) AS changed FROM ${s}sat_plans sp WHERE sp.project_id = p.id
) satp
CROSS JOIN LATERAL (
  SELECT max(d.due_on) AS due,
         CASE WHEN count(*) > 0 AND bool_and(d.status = 'accepted') THEN max(d.accepted_on) END AS accepted,
         max(d.updated_at) AS changed
  FROM ${s}deliverables d WHERE d.project_id = p.id AND d.deliverable_type = 'client_acceptance'
) pv
CROSS JOIN LATERAL (
  SELECT max(coalesce(mc.extended_until, mc.warranty_end_on)) AS ends, max(mc.updated_at) AS changed
  FROM ${s}machines mc WHERE mc.project_id = p.id
) w
CROSS JOIN LATERAL (
  SELECT min(sh.atd) AS depart, min(sh.etd) AS etd, max(sh.eta) AS eta,
         count(*) FILTER (WHERE sh.status <> 'draft') AS sent,
         CASE WHEN count(*) FILTER (WHERE sh.status <> 'draft') > 0 AND bool_and(sh.ata IS NOT NULL) FILTER (WHERE sh.status <> 'draft')
              THEN max(sh.ata) FILTER (WHERE sh.status <> 'draft') END AS arrivee,
         max(sh.updated_at) AS changed
  FROM ${s}shipments sh WHERE sh.project_id = p.id
) shp
CROSS JOIN LATERAL (VALUES
  ('commande',     NULL::date,                         coalesce(c.signed_on, e.etudes), c.updated_at,       NULL::date, NULL::date,  false),
  ('fin_etudes',   NULL::date,                         e.approvisionnements,            NULL::timestamptz, NULL::date, NULL::date,  false),
  ('fat',          fat.planned,                        e.expedition,                    fat.changed,       NULL::date, NULL::date,  false),
  ('expedition',   NULL::date,                         e.expedition,                    NULL::timestamptz, shp.etd,    shp.depart,  false),
  ('arrivee_site', ss.start_on,                        e.chantier,                      ss.updated_at,     shp.eta,    shp.arrivee, shp.sent > 0),
  ('sat',          coalesce(sat.planned, satp.planned), sat.done,                       satp.changed,      NULL::date, NULL::date,  false),
  ('pv_reception', pv.due,                             pv.accepted,                     pv.changed,        NULL::date, NULL::date,  false),
  ('fin_garantie', w.ends,                             e.clos,                          w.changed,         NULL::date, NULL::date,  false)
) AS j(jalon_code, prevu, reel, changed, ship_prevu, ship_reel, ship_decides)
LEFT JOIN LATERAL (
  SELECT CASE WHEN a.id IS NOT NULL THEN a.finish_date
              ELSE fm.d0 + (least(greatest(1, fm.day), extract(day FROM fm.d0 + interval '1 month - 1 day')::int) - 1) END AS prevu,
         CASE WHEN a.id IS NOT NULL THEN CASE WHEN a.finish_actual OR a.percent_complete >= 100 THEN a.finish_date END
              WHEN m.status = 'done' THEN fm.d0 + (least(greatest(1, fm.day), extract(day FROM fm.d0 + interval '1 month - 1 day')::int) - 1) END AS reel,
         CASE WHEN bl1.id IS NULL THEN NULL
              WHEN a.id IS NOT NULL THEN bla.finish_date
              ELSE bm.d0 + (least(greatest(1, bm.day), extract(day FROM bm.d0 + interval '1 month - 1 day')::int) - 1) END AS reference,
         greatest(m.updated_at, a.updated_at, a.scheduled_at, bl1.updated_at) AS changed
  FROM ${s}milestones m
  LEFT JOIN ${s}activities a ON a.id = m.activity_id
  LEFT JOIN ${s}baselines bl1 ON bl1.project_id = m.project_id AND bl1.code = 'BL1' AND bl1.state <> 'proposed'
  LEFT JOIN LATERAL (
    SELECT ba.finish_date FROM ${s}baseline_activities ba
    WHERE ba.baseline_id = bl1.id AND (ba.activity_id = a.id OR ba.activity_code = a.code)
    ORDER BY (ba.activity_id = a.id) DESC NULLS LAST
    LIMIT 1
  ) bla ON true
  LEFT JOIN ${s}project_controls pc ON pc.project_id = m.project_id
  LEFT JOIN LATERAL (
    SELECT make_date((floor(v.x)::int + 1200) / 12 + 1926, (floor(v.x)::int + 1200) % 12 + 1, 1) AS d0,
           floor((v.x - floor(v.x)) * 30 + 0.5)::int AS day
    FROM (SELECT pc.start_month + m.baseline_month AS x) v
  ) bm ON true
  LEFT JOIN LATERAL (
    SELECT make_date((floor(v.x)::int + 1200) / 12 + 1926, (floor(v.x)::int + 1200) % 12 + 1, 1) AS d0,
           floor((v.x - floor(v.x)) * 30 + 0.5)::int AS day
    FROM (SELECT pc.start_month + m.forecast_month AS x) v
  ) fm ON true
  WHERE m.project_id = p.id AND m.capex_milestone_code = j.jalon_code
) cm ON true` },
  // 0035_share.sql
  pub_journal: { projectColumn: 'projet', source: (s: string) => `SELECT 'audit_entries:' || a.id::text AS ref_source,
       'audit'::text           AS nature,
       a.occurred_at           AS quand,
       a.actor_name            AS qui,
       a.actor_person_id::text AS qui_ref,
       NULL::text              AS qui_role,
       a.area                  AS action,
       a.object_ref            AS objet,
       a.change                AS detail,
       p.code                  AS projet,
       pe.matricule            AS qui_matricule
FROM ${s}audit_entries a
LEFT JOIN ${s}projects p ON p.id = a.project_id
LEFT JOIN ${s}persons pe ON pe.id = a.actor_person_id
UNION ALL
SELECT 'activity_events:' || e.id::text, 'activite', e.occurred_at, e.actor_name, e.actor_person_id::text, NULL,
       'activity.' || e.kind, NULL, e.text, p.code, pe.matricule
FROM ${s}activity_events e
LEFT JOIN ${s}projects p ON p.id = e.project_id
LEFT JOIN ${s}persons pe ON pe.id = e.actor_person_id` },
  // 0038_share_followup.sql
  pub_livrables: { projectColumn: 'project_code', source: (s: string) => `SELECT p.code   AS project_code,
       d.number,
       d.title,
       d.status,
       d.deliverable_type AS type,
       d.accepted_on      AS accepte_le,
       d.updated_at       AS maj_le
FROM ${s}deliverables d
JOIN ${s}projects p ON p.id = d.project_id` },
  // 0035_share.sql
  pub_nomenclatures: { projectColumn: 'project_code', source: (s: string) => `SELECT p.code             AS project_code,
       p.stage,
       pa.ref             AS part_ref,
       sum(b.quantity)    AS quantity
FROM ${s}project_bom_lines b
JOIN ${s}projects p ON p.id = b.project_id
JOIN ${s}parts pa   ON pa.id = b.part_id
GROUP BY p.code, p.stage, pa.ref` },
  // 0060_engineering_pack_share.sql
  pub_pack_ingenierie: { projectColumn: 'projet_code', source: (s: string) => `WITH lines AS (
  SELECT e.project_id, e.machine_type_code, e.position, e.updated_at
  FROM ${s}project_equipments e
  UNION ALL
  SELECT p.id, p.machine_type_code, -1, p.updated_at
  FROM ${s}projects p
  WHERE p.machine_type_code IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${s}project_equipments e WHERE e.project_id = p.id)
),
weighed AS (
  SELECT l.project_id, f.family, f.weight, f.min_expected, greatest(f.updated_at, l.updated_at) AS updated_at,
         row_number() OVER (PARTITION BY l.project_id, f.family ORDER BY l.position) AS rank_in_project
  FROM lines l
  JOIN ${s}machine_type_pack_families f ON f.machine_type_code = l.machine_type_code AND f.weight > 0
),
standard AS (
  SELECT project_id, family, max(weight) FILTER (WHERE rank_in_project = 1) AS weight, max(min_expected) AS min_expected,
         max(updated_at) AS updated_at
  FROM weighed
  GROUP BY project_id, family
),
docs AS (
  SELECT d.project_id, t.pack_family AS family,
         count(*) FILTER (WHERE d.status <> 'obsolete') AS indexed,
         count(*) FILTER (WHERE d.status = 'released') AS released,
         max(d.updated_at) AS updated_at
  FROM ${s}documents d
  JOIN ${s}document_types t ON t.code = d.type_code
  WHERE d.project_id IS NOT NULL AND t.pack_family IS NOT NULL
  GROUP BY d.project_id, t.pack_family
),
fam AS (
  SELECT s.project_id, s.family, s.weight,
         greatest(s.min_expected, coalesce(dc.indexed, 0))::int AS expected,
         coalesce(dc.released, 0)::int AS validated,
         greatest(s.updated_at, dc.updated_at) AS updated_at
  FROM standard s
  LEFT JOIN docs dc ON dc.project_id = s.project_id AND dc.family = s.family
)
SELECT p.code                                AS projet_code,
       r.family                              AS famille,
       r.expected                            AS attendues,
       r.validated                           AS validees,
       r.weight::numeric                     AS poids,
       coalesce(round(100 * sum(CASE WHEN r.expected > 0 THEN r.weight * r.validated::numeric / r.expected END) OVER w
                      / nullif(sum(CASE WHEN r.expected > 0 THEN r.weight END) OVER w, 0), 1), 0)::numeric AS pct_pondere,
       greatest(p.updated_at, max(r.updated_at) OVER w) AS maj_le
FROM fam r
JOIN ${s}projects p ON p.id = r.project_id
WINDOW w AS (PARTITION BY r.project_id)` },
  // 0040_share_installed_base.sql
  pub_parc_machines: { projectColumn: 'project_code', source: (s: string) => `SELECT m.number,
       m.name,
       m.client_name,
       m.site_text,
       coalesce(p.code, m.project_code) AS project_code,
       m.warranty_status,
       r.part_ref,
       r.revision           AS fitted_revision,
       m.machine_type_code  AS type_machine_code,
       m.delivered_on       AS livree_le,
       m.updated_at         AS maj_le
FROM ${s}machines m
LEFT JOIN ${s}projects p ON p.id = m.project_id
LEFT JOIN ${s}machine_part_revisions r ON r.machine_id = m.id` },
  // 0050_capex_needs_share.sql
  pub_reponses_besoins: { projectColumn: 'projet_code', source: (s: string) => `SELECT a.need_ref                   AS besoin_ref,
       a.capex_code,
       a.number                     AS numero,
       a.nature,
       a.qualification,
       a.reason                     AS motif,
       a.estimate_class             AS classe_estimation,
       a.central_keur               AS montant_central_keur,
       a.low_keur                   AS montant_bas_keur,
       a.high_keur                  AS montant_haut_keur,
       a.lead_time_weeks            AS delai_semaines,
       a.valid_until                AS valide_jusqu_au,
       a.document_ref,
       p.code                       AS projet_code,
       a.status                     AS statut,
       a.answered_at                AS repondu_le,
       a.updated_at                 AS maj_le
FROM ${s}need_answers a
LEFT JOIN ${s}projects p ON p.id = a.project_id` },
  // 0038_share_followup.sql
  pub_reserves: { projectColumn: 'projet_code', source: (s: string) => `SELECT p.code              AS projet_code,
       pi.number           AS numero,
       pi.category         AS categorie,
       pi.register         AS origine,
       pi.status           AS statut,
       pi.owner_party      AS responsable,
       (pi.created_at AT TIME ZONE 'Europe/Paris')::date AS ouverte_le,
       pi.closed_on        AS levee_le,
       pi.updated_at       AS maj_le
FROM ${s}punch_items pi
JOIN ${s}projects p ON p.id = pi.project_id` },
  // 0054_matrix_rex_clients_share.sql
  pub_rex: { projectColumn: 'projet_code', source: (s: string) => `SELECT 'lessons_learned:' || l.id::text AS ref_source,
       'keystone'::text                 AS outil,
       p.code                           AS projet_code,
       p.capex_code,
       l.number                         AS numero,
       l.theme                          AS categorie,
       l.number || ' · ' || CASE
         WHEN char_length(regexp_replace(btrim(l.what_happened), '\\s+', ' ', 'g')) <= 80 THEN regexp_replace(btrim(l.what_happened), '\\s+', ' ', 'g')
         ELSE left(regexp_replace(btrim(l.what_happened), '\\s+', ' ', 'g'), 79) || '…'
       END                              AS titre,
       l.what_happened                  AS constat,
       l.impact,
       l.recommendation                 AS recommandation,
       l.applies_to                     AS portee,
       l.status                         AS statut,
       l.raised_by_name                 AS auteur,
       l.created_at                     AS cree_le,
       l.updated_at                     AS maj_le
FROM ${s}lessons_learned l
JOIN ${s}projects p ON p.id = l.project_id
WHERE l.status IN ('validated', 'applied')` },
  // 0035_share.sql
  pub_taches_jours: { projectColumn: 'projet_code', source: (s: string) => `SELECT t.number              AS tache_numero,
       pe.matricule,
       p.code                AS projet_code,
       p.name                AS projet_nom,
       p.kind                AS projet_nature,
       a.code                AS activite_code,
       t.title               AS titre,
       t.status              AS statut,
       g.jour::date          AS jour,
       date_trunc('week', g.jour)::date AS semaine,
       round(t.estimate_h / nullif(n.jours, 0), 2) AS heures_prevues
FROM ${s}tasks t
JOIN ${s}projects p   ON p.id = t.project_id
JOIN ${s}persons pe   ON pe.id = t.assignee_person_id
LEFT JOIN ${s}activities a ON a.id = t.activity_id
CROSS JOIN LATERAL (
  SELECT count(*) AS jours
  FROM generate_series(t.start_date, t.due_date, interval '1 day') AS d(x)
  WHERE extract(isodow FROM d.x) < 6
) n
CROSS JOIN LATERAL generate_series(t.start_date, t.due_date, interval '1 day') AS g(jour)
WHERE pe.matricule IS NOT NULL
  AND extract(isodow FROM g.jour) < 6` },
};

/** Reference query of a project publication with `confidentialite` at the end (`schema` = '' or 'keystone.'). */
export function withConfidentialityDefinition(view: keyof typeof PROJECT_SHARE_SOURCES, schema = ''): string {
  const s = schema;
  const v = PROJECT_SHARE_SOURCES[view];
  if (!v) throw new Error(`Unknown project publication ${view}`);
  return `SELECT src.*,
       ${confOrNull('kp')} AS confidentialite
FROM (
${v.source(s)}
) src
LEFT JOIN ${s}projects kp ON kp.code = src.${v.projectColumn}`;
}
