# Tâches et approbations publiées pour la suite (`keystone.pub_taches`, contrat taches-v1)

Décision du propriétaire du 27 novembre 2026 (TA-1 à TA-16, Norma 2.4) : chaque outil publie ses tâches et approbations ouvertes
dans `<outil>.pub_taches` (contrat `contrats/taches-v1.md` du dépôt Norma), que Matrix réunit dans `matrix.pub_taches`. Phase 1 :
lecture et lien profond seulement ; aucune décision depuis un autre outil (`decision_a_distance` = faux).

## Ce que Keystone publie

Aucune règle nouvelle : une ligne existe parce que Keystone montre déjà la tâche ou la décision à cette personne.

| Nature | Type (`type`) | Source dans Keystone | Destinataire |
| --- | --- | --- | --- |
| `tache` | `task` (« Tâche ») | « Mes tâches » : tâches affectées (`tasks.assignee_person_id`), ouvertes ou terminées depuis moins de 30 jours | la personne affectée |
| `approbation` | `request`, `po`, `eco`, `delivery`, `stage`, `cr`, `contingency`, `deliverable`, `rfq`, `invoice`, `ncr`, `doc` | « Mes approbations » : registre des fournisseurs `src/server/approvals` (demandes de ressources, commandes d'achat, clés d'ECO, contrôle qualité d'une réception, changements de phase forcés, étapes de demande de modification, tirages de provision, réception de livrables, attributions d'AO, factures, vérification de NC, étapes de circuit de Codex) | chaque compte actif interne, tel que sa propre file le calcule ; R-051 : le suppléant reçoit aussi les approbations du titulaire (`pour_le_compte_de` = titulaire) |

- États : `todo` → `a_faire`, `doing` → `en_cours`, `review` → `en_attente`, `done` → `faite` (gardée 30 jours) ; une approbation
  est `a_faire` tant qu'elle est dans la file, puis retirée (l'historique reste dans le journal de Keystone).
- Identifiant stable : `task:T-2314`, `po:PO-1082`, `cr:HLT-026:CR-008:pm` (projet pour les numéros comptés par projet, étape
  attendue pour un circuit), `eco:ECO-2026-015:pm`.
- Titre neutre : celui de la tâche (tel que saisi) ou la ligne de « Mes approbations » en français ; un document de Codex par son
  seul numéro (un titre de document peut être confidentiel). Projet confidentiel (ING-29) : `sensible` = vrai, la ligne n'est
  montrée ailleurs que par son type. Une approbation n'est calculée que sur les projets que le destinataire peut voir.
- `personne_id` = identifiant Clavis (`users.entra_object_id`, posé à la première connexion) : un destinataire qui ne s'est
  jamais connecté n'est pas publié. `filiale` = filiale du client interne du projet (`clients.subsidiary_code`), `site` nul.
- `lien` : adresse absolue (`KEYSTONE_PUBLIC_URL`) de la fiche de la tâche (`/my/tasks/T-2314`) ou de la page de l'objet à
  décider, sinon « Mes approbations » filtrée sur le type.

## Comment

- Table de projection `published_tasks` (migration `0089_published_tasks`, contraintes de format), écrite seulement par
  `src/server/tasks/projection.ts` (`rebuildPublishedTasks`) ; règles pures `src/domain/published-tasks.ts`.
- Réécriture après chaque transaction validée du serveur (`onCommitted` de `src/server/db/write-generation.ts`, regroupée sur
  1,5 s, activée par `src/instrumentation.ts`) : les fournisseurs d'approbations lisent par la connexion du processus, la
  réécriture suit donc la validation au lieu d'être dans la transaction même. Et par la tâche planifiée `tasks-projection`
  toutes les 15 minutes (échéances, écritures d'un autre processus, `npm run worker`). Une ligne inchangée garde son `maj_le`.
- Requête de référence : `pubTachesDefinition()` et `PUB_TACHES_COLUMNS` de `src/server/publications/definitions.ts`, jouée par
  `src/server/tasks/projection.test.ts` (colonnes du contrat dans l'ordre, `rowProblems` de la charte sur chaque ligne).
  Aucune migration ne crée la vue (M-18).

## Demande à Matrix (BROUILLON — non envoyée, à présenter au propriétaire pour son « validé »)

Dépôt cible : `Yhumiii27/Matrix` (`REQUESTS.md`, dépôt `data/publications-depot.json`). Demandeur : Keystone.

1. **Publication** : créer la vue `keystone.pub_taches` avec la requête de référence de Keystone
   (`pubTachesDefinition('keystone.')`, `src/server/publications/definitions.ts`), colonnes du contrat taches-v1 § 2 dans
   l'ordre (`outil` … `maj_le`). Elle lit `keystone.published_tasks`, `keystone.projects`, `keystone.clients`.
2. **Lien** : lecteur `matrix_app`, objet `keystone.pub_taches`, nature `lecture`, raison : réunion dans `matrix.pub_taches`
   (contrat taches-v1 § 4, Matrix#119).
3. Ajouter `keystone.pub_taches` à la réunion `matrix.pub_taches` / `matrix.pub_taches_sources` une fois la vue appliquée.

Sans réponse : « Mes tâches » et « Mes approbations » des autres outils ne montrent pas les éléments de Keystone ; Keystone
garde ses propres écrans inchangés.

## Reste

- Phase 2 (fiche `GET /api/v1/taches/{id}` et décision `POST …/decision`) : attend l'échange de jeton de Clavis.
- Lecture de `matrix.pub_taches` dans « Mes tâches » / « Mes approbations » de Keystone (tronc commun) : lot distinct.
