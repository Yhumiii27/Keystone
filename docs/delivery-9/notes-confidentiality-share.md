# Confidentialité des projets sur toutes les publications de projet (audit du 1er décembre 2026)

Suite d'ING-29 (`notes-confidentiality.md`). L'audit des flux a relevé que seule `keystone.pub_projets` portait
`confidentialite` : un lecteur des jalons, des livrables, des REX ou de l'avancement ne voyait pas qu'un projet était
confidentiel sans joindre `pub_projets` lui-même. Aucune règle métier ne change : rien n'est filtré, les projets confidentiels
restent publiés et le lecteur applique le niveau avec l'équipe (`pub_equipes_projets`), comme pour `pub_projets`.

Requêtes de référence : `src/server/publications/definitions.ts` (`PROJECT_SHARE_SOURCES`, `withConfidentialityDefinition`,
`pubEquipesProjetsDefinition`), exécutées par `src/server/publications/definitions.test.ts` sur une base migrée et semée : chaque
requête rend exactement les lignes de la vue créée par les migrations, plus `confidentialite`. Forme serveur avec `keystone.`.
Aucune migration ne change (M-18).

## Demande à Matrix (BROUILLON — non envoyée, à présenter au propriétaire pour son « validé »)

Dépôt cible : `Yhumiii27/Matrix` (`REQUESTS.md`, dépôt `data/publications-depot.json`). Demandeur : Keystone.

Réappliquer les vues ci-dessous avec la requête de référence de Keystone (`withConfidentialityDefinition('<vue>', 'keystone.')`) :
la définition actuelle, colonne pour colonne, puis **une colonne en fin de vue**, `confidentialite text` : `'normal'` |
`'confidentiel'` (niveau du projet de la ligne), nulle quand la ligne n'a pas de projet Keystone. Aucune colonne retirée ni
renommée ; `CREATE OR REPLACE VIEW` l'accepte. Lecteurs inchangés.

| Vue | Colonne du projet | Origine de la définition |
|---|---|---|
| `keystone.pub_activites` | `project_code` | 0035 |
| `keystone.pub_affectations` | `projet_code` | 0035 |
| `keystone.pub_avancement_projets` | `projet_code` | 0038 |
| `keystone.pub_avenants` | `projet_code` | 0038 |
| `keystone.pub_chantiers` | `projet_code` | 0035 |
| `keystone.pub_expeditions` | `projet_code` | 0064 |
| `keystone.pub_jalons` | `projet_code` | 0038 |
| `keystone.pub_jalons_projets` | `projet_code` | 0064 |
| `keystone.pub_journal` | `projet` (nul hors projet) | 0035 |
| `keystone.pub_livrables` | `project_code` | 0038 |
| `keystone.pub_nomenclatures` | `project_code` | 0035 |
| `keystone.pub_pack_ingenierie` | `projet_code` | 0060 |
| `keystone.pub_parc_machines` | `project_code` (nul si le projet n'est pas dans Keystone) | 0040 |
| `keystone.pub_reponses_besoins` | `projet_code` (nul sans projet) | 0050 |
| `keystone.pub_reserves` | `projet_code` | 0038 |
| `keystone.pub_rex` | `projet_code` | 0054 |
| `keystone.pub_taches_jours` | `projet_code` | 0035 |
| `keystone.pub_equipes_projets` | `projet_code` | requête de référence d'ING-29 (v1 + `confidentialite`) |

Points à signaler aux lecteurs :

- `pub_rex` suit le contrat REX commun de Matrix (15 colonnes, comme `arche.pub_rex_v2`) : la 16e colonne est propre à Keystone ;
  `matrix.rex_unifie` qui nomme ses colonnes n'est pas touchée.
- `pub_nomenclatures` est reprise par Ingenium colonne pour colonne (`ingenium.pub_nomenclatures`) : Ingenium ajoutera
  `confidentialite` en fin s'il le souhaite.
- Inchangées : `pub_projets` (porte déjà la colonne), `pub_articles`, `pub_catalogue_machines`, `pub_clients`,
  `pub_fournisseurs`, `pub_numeros_projets` (pas de projet), les vues de reprise et `pub_equipements_projet` (déjà dotées).

Sans réponse : les lecteurs continuent de joindre `pub_projets` pour connaître le niveau d'un projet.
