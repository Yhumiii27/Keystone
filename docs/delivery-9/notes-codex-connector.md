# Connecteur Codex aligné sur ce que Codex propose (audit du 1er décembre 2026)

L'audit des flux (1er décembre 2026) a relevé que le connecteur Codex de Keystone appelait des adresses que Codex n'a jamais
construites : `POST /api/documents/:numéro/approvals`, `…/circuit`, `…/deposit`, `GET /api/documents/state?numbers=…` et
`GET /api/documents?since=…`. C'étaient des propositions de Keystone (R-033, D-1). Codex offre, pour un autre outil
(`docs/api.md` de Codex) :

- **une écriture** : `POST /api/documents` (CX-03) — un document **nouveau** par appel, avec son fichier, né brouillon A.1,
  rejouable par `sourceRef` ; jeton `CODEX_DOCUMENTS_TOKEN` et / ou signature HMAC `CODEX_DOCUMENTS_SECRET` ;
- **des lectures** dans ses vues du serveur commun (CX-04, contrat D10 v1) : `codex.pub_documents`,
  `codex.pub_revisions_document`, `codex.pub_validations`.

## Ce qui change dans Keystone (aucune règle métier changée)

Mode du connecteur inchangé : `mock` sans `CODEX_API_URL`, `http` avec.

| Avant (adresse proposée) | Maintenant |
|---|---|
| `POST /api/documents/:n/deposit` (document généré, R-158 lot B) | `POST /api/documents` (`src/server/integrations/codex/deposit.ts`), `sourceRef` = `keystone:document/<numéro>/<révision>`, propriétaire par matricule (`ownerMatricule`), département `CODEX_DEPARTMENT`, empreinte `sha256`, rattachement `project` + `projectCode`. L'identifiant rendu par Codex est gardé (`documents.codex_id`, `codex_url`). |
| `GET /api/documents/state?numbers=…` | lecture des trois vues (`src/server/integrations/codex/views.ts`), même règle d'état (`applyCodexDocumentStates`). |
| `GET /api/documents?since=…[&project=…]` | lecture des trois vues : documents rattachés à un projet Keystone, et documents de l'entreprise (`attachment = 'none'`) d'un type que le registre de Keystone connaît (jamais recherche, CAPEX, dossier du personnel). Même règle d'index (`applyCodexIndex`). |
| `POST /api/documents/:n/approvals` (décision d'étape) | **plus d'appel** : l'entrée reste « en attente de synchronisation avec Codex » ; elle se ferme quand les vues de Codex montrent l'étape signée (décision prise dans Codex). |
| `POST /api/documents/:n/circuit` (lancement d'un circuit d'ingénierie) | **plus d'appel** : même chose. |

Vue illisible (absente, lien non accordé par Matrix, serveur indisponible) : `CodexUnavailableError`, « Codex unavailable »,
état de l'exécution (tâche `codex-index`, « Synchroniser » de la page Activité & intégrations), rien n'est écrit, aucune page
en erreur.

Correspondances lues dans les vues : statut `draft` → Brouillon, `in_review` / `approved` → Diffusion proposée, `in_force` →
Diffusé, `obsolete` / `archived` → Obsolète ; numéro Keystone = l'enregistrement déjà lié à l'identifiant Codex, sinon un ancien
identifiant (`aliases`) connu de Keystone, sinon l'identifiant Codex ; ce que Codex ne publie pas (public client / fournisseur,
destinataires, discipline hors codes de Keystone) reste celui de Keystone (`internal` et `pm` / `quality` pour un nouvel
enregistrement).

Les dates de Codex sont des jours : la lecture « depuis » la précédente reprend tous les documents changés ce jour-là. Pour ne
pas réappliquer un enregistrement inchangé par-dessus l'état propre de Keystone (Figer, décision pas encore reçue par Codex),
chaque lecture garde l'empreinte de ce qu'elle a lu (table `codex_index_fingerprints`, migration
`0088_codex_index_fingerprints`) et n'applique que ce qui a changé.

Variables nouvelles (`.env.example`, `src/server/config/parse.ts`) : `CODEX_DOCUMENTS_TOKEN`, `CODEX_DOCUMENTS_SECRET` (32
caractères au moins, comme Codex l'exige), `CODEX_DEPARTMENT` (code de département Codex, 3 lettres). Sans preuve ou sans
département, rien n'est déposé (les entrées restent en attente).

Liens Matrix nécessaires (lecture) : `keystone_app` → `codex.pub_documents`, `codex.pub_revisions_document`,
`codex.pub_validations` (déjà prévus par le contrat D10 v1 de Codex : lecteurs `keystone_app`, `vigie_app`, `matrix_app`).

## Points d'attention (à porter au propriétaire)

- Un document généré par Keystone et déposé naît **brouillon A.1** dans Codex : à la lecture suivante, l'index de Keystone
  le montre tel que Codex le tient (Brouillon, révision A), et non plus « Diffusé » comme Keystone le marquait jusqu'ici ; son
  propriétaire le soumet à un circuit dans Codex.
- Une nouvelle révision d'un document déjà déposé n'est pas envoyée (Codex créerait un autre document) : l'entrée reste en
  attente (demande CK-2 ci-dessous).
- Le propriétaire Codex d'un dépôt est la personne qui a généré le document, par son matricule : sans matricule, le dépôt échoue
  avec ce motif (visible sur l'entrée).

## Demande à Codex (BROUILLON — non envoyée, à présenter au propriétaire pour son « validé »)

Dépôt cible : `Yhumiii27/Codex`, `REQUESTS.md`. Demandeur : Keystone.

- **CK-1 — décisions d'étape et lancement de circuit depuis un autre outil.** Keystone enregistre la décision d'un
  approbateur nommé (approuvé / refusé, commentaire, horodatage) sur l'étape en cours du circuit d'un document, et le lancement
  du circuit d'un livrable d'ingénierie (« Valider la diffusion (CP) »). Demande : un point d'entrée authentifié et signé (par
  exemple `POST /api/documents/{id}/decisions` et `POST /api/documents/{id}/circuit`, ou une fonction
  `codex.pub_decider_etape` / `codex.pub_lancer_circuit` accordée par Matrix), qui applique les règles et le journal de Codex et
  rend l'état de l'étape. Raison : sans lui, une décision prise dans Keystone reste « en attente de synchronisation » jusqu'à ce
  que la personne décide aussi dans Codex. Sans réponse : les approbateurs décident dans Codex (lien profond `/documents/{id}`),
  Keystone ne fait que lire.
- **CK-2 — nouvelle révision d'un document déposé.** Un dépôt qui ajoute une révision (ou une version de travail) à un
  document existant que l'outil a déposé (`sourceRef` du premier dépôt). Raison : les documents d'expédition régénérés (R-158 lot
  B). Sans réponse : une régénération n'est pas déposée.
- **CK-3 — instant de modification.** Une colonne `maj_le timestamptz` en fin de `codex.pub_documents` (dernière modification du
  document, de ses révisions ou de son circuit). Raison : les dates publiées sont des jours ; Keystone garde des empreintes pour
  ne pas réappliquer ce qui n'a pas changé. Sans réponse : la lecture reste au jour près (fonctionne, plus lourde).
- **CK-4 — dépôt « en vigueur » d'un document généré sans circuit.** Pour un type dont le circuit n'a que le rédacteur (`SHP`,
  documents d'expédition), un dépôt directement en vigueur, comme les enregistrements de Cursus. Raison : ces documents sont
  produits et diffusés par Keystone. Sans réponse : ils restent brouillons dans Codex jusqu'à ce que leur propriétaire les
  soumette.
