# Livraison 9 — lot « DI-K2 / DI-K3 » (vues de reprise pour Ingenium, équipements des projets)

Statut : construit sur la branche `claude/di-k2-k3` (depuis `main`) le 1er déc. 2026. Deux demandes d’Ingenium, validées par le
propriétaire le 1er déc. 2026 (« validé pour DI-K2, DI-K3 et DI-M2 ») ; leur texte est dans `docs/DEMANDES.md` d’Ingenium
(§ DI-K2, § DI-K3) et la transition dans `docs/spec/06-transition.md` d’Ingenium.

Keystone **n’écrit aucune vue** (M-18, garde-fou `src/server/db/pub-views-owned-by-matrix.test.ts`) : il fournit les **requêtes de
référence** (`src/server/publications/definitions.ts`), testées sur une base migrée et remplie
(`src/server/publications/reprise.test.ts`) ; Matrix les définit et les applique (demande DI-M2 d’Ingenium, entrée dans le
`REQUESTS.md` de Matrix) avec les liens de lecture `ingenium_app`. Aucune migration, aucun changement de table.

## 1. Vues de reprise (DI-K2) — temporaires, un seul lecteur `ingenium_app`

Forme commune (demandée par Ingenium) : une ligne par objet, colonnes `nature`, `projet_code` (nul hors projet), `keystone_id`
(identifiant technique de Keystone en texte, pour le journal de reprise d’Ingenium seulement), `donnees` (jsonb, clés en français
lues par les plans de reprise d’Ingenium), puis **`confidentialite`** (niveau du projet, `normal` | `confidentiel`, nul hors
projet). Les projets confidentiels (ING-29) sont publiés, comme dans `pub_equipes_projets` : Ingenium filtre sur l’équipe publiée
(`pub_equipes_projets`) et le directeur de portefeuille. Jamais de prix ; aucune personne au-delà des noms que Keystone affiche
déjà (auteurs, vérificateurs, responsables) et de l’e-mail professionnel du responsable d’une interface (personne interne).

| Vue | Natures (`donnees`) | Tables lues |
|---|---|---|
| `pub_reprise_registre_ingenierie` | `regle` (`code`, `libelle`, `position`) ; `entree` (`consommateur`, `document`, `revision`, `confirmee`, `confirmee_le`, `fournisseur` — la discipline d’un document interne, sinon le fournisseur externe, `client` par défaut comme l’écran —, `titre`, `position`) ; `livrable` (`numero`, `titre`, `type`, `discipline`, `revision`, `etat`, `date`, `auteur`, `destinataires`, `equipement` nul) — les fiches Codex d’une discipline du projet diffusées à d’autres, comme l’écran ; `liste` (`numero`, `discipline`, `nom`, `destinataires`, `source`, `document_source` nul, `etat_keystone`, `genere_le`, `genere_par`, `format`, `revision_source` nulle) ; `controle` (`numero`, `regle`, `gravite`, `titre`, `detail`, `discipline`, `etat`, `note`, `ferme_par`, `ferme_le`) ; `changement` (`date`, `texte`, `destinataires`, `ordre`) | `eng_consistency_rules`, `eng_inputs`, `documents`, `eng_outputs`, `eng_checks`, `eng_changes` |
| `pub_reprise_pid` | `feuille` (`numero`, `titre`, `revision`, `date`, `folios`, `auteur`, `verificateur`, `etat`) ; `repere` (`feuille`, `repere`, `description`, `type`, `perimetre` — `keystone` = ingénierie du groupe —, `article`, `note`, `activite`, `automate`, `retour_etat`, `role` — `ctrl` de Keystone —, `folio`, `equipement` nul, `rattache_par`, `rattache_le`, `position`) ; `etape` (`feuille`, `position` 0 à 4, `libelle`, `etat`, `date`, `qui`) | `pid_sheets`, `pid_tags`, `pid_validation_steps`, `documents` |
| `pub_reprise_articles` | `article` (`ref`, `name`, `revision`, `status`, `part_type`, `make_buy`, `unit`, `hs_code`, `hs_non_applicable`, `export_restriction`, `controle_export`, `export_verifie`, `fabricant`, `ref_fabricant`, `delai_semaines`, `usure_rechange`, `valide_le`, `position`) — toutes les colonnes de `parts` sauf le prix ; `equivalent` (`article`, `equivalent`, `type` = `equivalent`, `position`) ; `structure` (`parent`, `enfant`, `quantite`, `position` comptée à partir de 1) ; `rechange` (`systeme`, `article`, `type` PU / PR, `quantite_par_systeme`, `note`, `position`) | `parts`, `suppliers` (nom du fabricant), `part_equivalents`, `assembly_links`, `spare_list_lines` |
| `pub_reprise_nomenclatures` | `ligne` (`article`, `quantite` — total du projet —, `perimetre`, `activite`, `equipement` EQ-nn, `note`, `parent` nul, `position`) ; `racine` (`article`, `quantite`, `position`) ; `comparaison` (nulle hors projet : `assemblage`, `de`, `a`, `date`, `eco`, `lignes` [`chemin`, `libelle`, `quantite_de`, `quantite_a`, `type`]) | `project_bom_lines`, `project_assembly_roots`, `revision_diffs`, `revision_diff_lines`, `activities`, `project_equipments` |
| `pub_reprise_plans` | `plan` (`numero`, `titre`, `article`, `revision`, `etat`, `chemin`, `depose_par`, `depose_le`, `eco`, `formats`, `pdm_id`) — `projet_code` nul : les plans de Keystone sont ceux du coffre liés aux articles, sans projet ; `revision` (révisions passées : `plan`, `revision`, `etat` = `obsolete`, `depose_le`, `eco`) | `drawings`, `drawing_revisions`, `parts` |
| `pub_reprise_pack` | `liste_type` (`type_machine`, `famille`, `poids`, `minimum`) ; `equipement` (`equipement`, `type_machine`, `quantite`, `position`) ; `type_document` (`type`, `famille`) | `machine_type_pack_families`, `project_equipments`, `document_types.pack_family` |
| `pub_reprise_interfaces` | `interface` (`numero`, `titre`, `cote`, `autre_partie`, `donnee_attendue`, `date_besoin`, `recue_le`, `etat`, `responsable`, `email_responsable`, `equipement` nul, `livrables` vide, `position`) | `project_interfaces`, `persons` |
| `pub_reprise_ce` | `exigence` (entrées actives des listes de référence : `liste` ehsr / techfile, `code`, `titre`, `position`, `par_defaut`) ; `dossier` (`equipement`, `regime`, `categorie`, `procedure`, `normes`, `analyse_risques`, `notice`, `declaration`, `signataire`, `declaration_le`, `marquage_le`, `mise_sur_le_marche_le` nulle, `exigences` code → statut, `rubriques` clé → { `statut`, `document_codex`, `livrable_keystone` }) | `ce_checklist_items`, `ce_files`, `project_equipments` |

Vérification croisée (1er déc. 2026) : les lignes du jeu de démonstration passées dans les plans de reprise d’Ingenium (branche
`main` d’Ingenium pour le registre, le P&ID et les plans ; travaux en cours des livraisons 3 et 4 d’Ingenium pour les articles, la
nomenclature, le pack, les interfaces et le CE) : aucun refus pour le registre (51 lignes), le P&ID (30), le pack (38), les
interfaces (7), le CE (32), les lignes de nomenclature (59) et les articles, équivalences et structures ; refus attendus, signalés à
Ingenium (§ 3) : un numéro de plan, les natures `rechange`, `racine` et `comparaison`. Formes de `pub_reprise_articles`,
`pub_reprise_nomenclatures` et colonnes de `pub_equipements_projet` (dont `code_catalogue`, ING-53) : celles de
`docs/DEMANDES.md` de la livraison 3 d’Ingenium (PR Ingenium#10). Formes de `pub_reprise_pack`, `pub_reprise_interfaces`
et `pub_reprise_ce` : § 4 de `docs/DELIVERY-4.md` de la livraison 4 d’Ingenium (PR Ingenium#11), vérifiées sur sa branche
`claude/delivery-4` (aucun refus).

## 2. Vue durable `pub_equipements_projet` (DI-K3, R-185)

Une ligne par ligne d’équipement d’un projet (`project_equipments`). Colonnes, dans l’ordre : `projet_code`, `ref` (EQ-01…),
`type_machine`, `quantite`, `libelle` (texte saisi), `position` (0 = ligne principale), `code_catalogue`, `maj_le`, puis
`version_catalogue`, `besoin_ref` (besoin d’Arche à l’origine de la ligne), `confidentialite`. Lecteur : `ingenium_app` (d’autres
outils pourront la lire par un lien de Matrix, Vigie par exemple). Colonne publiée jamais retirée ni renommée ; nouvelles en fin.

## 3. Écarts avec ce qu’Ingenium attend

- **Équipement d’un livrable, d’un repère, d’une interface** : Keystone ne rattache à un équipement que les lignes de nomenclature
  et les dossiers CE ; `equipement` est nul ailleurs (Ingenium le saisit à la reprise).
- **Plans sans projet** : `drawings` n’a pas de projet dans Keystone ; `projet_code` est toujours nul (plans standard).
- **Numéros de plan** : `DWG-MC-0031-2` (jeu de démonstration) sort du format de numéro de document d’Ingenium (dernier segment
  d’un caractère) : refusé à la reprise tant qu’Ingenium n’élargit pas son format. L’identifiant n’est pas changé.
- **Listes générées** : pas de fiche source (`document_source`) ni de révision source dans Keystone : seulement le texte `source`.
- **Interfaces** : pas de points de discussion (`point`), ni de livrables liés dans Keystone.
- **CE** : le livrable d’une rubrique est un livrable contractuel de Keystone (« D-021 »), pas un numéro Codex : publié dans
  `livrable_keystone`, jamais dans `livrable` ; pas de date de mise sur le marché.
- **Articles** : ni famille, ni matière, ni masse, ni note technique dans Keystone ; les équivalences sont toutes de type
  `equivalent` (une ligne par sens, comme le catalogue).
- **Natures en plus** : `rechange` (listes de rechange), `racine` et `comparaison` (nomenclature) sont publiées comme DI-K2 les
  demande ; les plans de reprise d’Ingenium en cours de construction les refusent encore (« Unknown nature »).
- **Registre** : `eng_imports` (historique des imports de l’assistant) et `eng_disciplines` (référents) ne sont pas publiés : la
  forme attendue par Ingenium ne les prend pas. À ajouter comme natures nouvelles si Ingenium les demande.

## 4. Retrait

Les vues `pub_reprise_*` sont **temporaires** : Matrix les retire à la demande d’Ingenium après l’import de chaque objet. Les
tables d’ingénierie de Keystone restent en place ; leur retrait éventuel passera par une nouvelle migration, après le retrait de la
vue qui les lit (phase 4 de la transition).
