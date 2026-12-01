# Livraison 9 — lot « K-4 / DK-3 » (clients lus dans Modulus, numéros du chrono réservés)

Statut : construit sur la branche `claude/k4-dk3` (depuis `main`) le 30 nov. 2026. Deux demandes de `REQUESTS.md`, validées par le
propriétaire le 30 nov. 2026 (« validé pour traiter les demandes dans chaque outil ») :

- **K-4** (Modulus) — « Lire les clients dans `modulus.pub_clients` » : réponse D-16 du propriétaire, « Modulus doit être notre CRM ».
- **DK-3** (Vector) — « Réserver un numéro du chrono des projets sans créer de projet » : réponse D-3 du propriétaire (pièces de
  rechange vendues par une offre de Modulus).

## 1. K-4 — les clients de Keystone, miroir de Modulus

Contrat : requête de référence `PUB_CLIENTS` de Modulus (`src/server/publications/definitions.ts`), spec `docs/spec/07-crm.md` § 5
et § 6 de Modulus. Une seule source par objet : **Keystone tant que `MODULUS_SOURCE=off` (défaut)**, Modulus ensuite — le
propriétaire bascule la variable une fois la reprise unique des clients de Keystone faite par Modulus (§ 6, étape 2).

| Élément | Où |
|---|---|
| Colonnes du miroir | `clients.modulus_id`, `modulus_code`, `modulus_status`, `modulus_archived_at`, `modulus_synced_at`, `modulus_missing_since` (migration générée `0087`), contraintes de forme, de domaine et de cohérence |
| Règles pures | `src/domain/modulus-clients.ts` : lecture d’une ligne, plan d’une lecture, refus du choix d’un client |
| Connecteur | `src/server/integrations/modulus/clients.ts` (lecture `select to_jsonb(v) from modulus.pub_clients v`), `simulation.ts`, `links.ts` |
| Configuration | `MODULUS_SOURCE` (`server` \| `simulation` \| `off`, défaut `off`), `MODULUS_URL` (liens, défaut `http://localhost:3800`) |
| Tâche planifiée | `modulus-clients`, toutes les heures |
| Écran | carte « Client » de l’écran Contrat : en lecture seule hors `off`, lien « Ouvrir dans Modulus », « Lire Modulus maintenant » (directeur) ; assistant « Nouveau projet » : liste des clients publiés par Modulus à la place de la saisie libre, lien vers le registre de Modulus |

Règles d’une lecture (`planClientMirror`) :

- un client publié est rapproché d’un client de Keystone par son identifiant Modulus (déjà lié), puis par `code3`, puis par nom ;
- un client publié sans correspondant est **ajouté** ; un client rapproché prend le nom, le `code3` (gardé quand Modulus n’en a
  pas), le code de filiale et le caractère interne (`type = filiale` ou `filiale_code`) de Modulus, avec son statut et son
  archivage ;
- un client de Keystone que Modulus ne publie pas est **signalé** (`modulus_missing_since`), **jamais supprimé** : ses projets le
  gardent ;
- un client publié dont le nom, le `code3` ou le code de filiale serait celui d’un autre client est **ignoré et compté**
  (avertissement au journal) ;
- chaque ajout, changement ou signalement est journalisé (acteur « Modulus ») dans la transaction de la lecture ; les projets d’un
  client dont le nom ou les codes changent avancent leur `updated_at` (`pub_projets.maj_le`) ;
- une lecture en échec (vue absente, droit manquant, serveur arrêté) est un état (« Modulus est indisponible »), rien ne change.

Hors `off` : un projet (assistant, import de planning, création simple) ne prend qu’un client publié par Modulus et non archivé ;
un nouveau client se crée dans Modulus ; l’éditeur « client interne » (R-190) est refusé et `markNeedSubsidiaryClient` (R-187)
ne change plus rien. **`keystone.pub_clients` est inchangée** (contrat D16 v1 + `filiale_code`) tant que ses lecteurs n’ont pas
basculé sur `modulus.pub_clients`.

Reste hors de ce lot : « à la commande, le projet prend le client de la configuration vendue »
(`modulus.pub_configurations_vendues`), qui suppose la lecture des configurations vendues (transition du catalogue, spec 05 § 4
de Modulus).

Lien Matrix : lecteur `keystone_app`, objet `modulus.pub_clients`, nature `lecture` — demandé par Modulus le 30 nov. 2026 (M-3),
en cours chez Matrix. Inventaire : `docs/delivery-9/notes-m17-m18.md` § 2.

## 2. DK-3 — réservation d’un numéro du chrono

Le chrono vit dans Keystone (`projects.number` « #nnn », code « ABC-nnn »). Choix retenu : **une API** (les écritures que les autres
outils font chez Keystone passent par son API, comme les événements de Cursus), pas de fonction `pub_`.

`POST /api/v1/project-numbers` (`src/app/api/v1/project-numbers/route.ts`, traitement `src/server/api/project-numbers.ts`) :

- authentification : `Authorization: Bearer <clé>` (ou `X-Api-Key`), clé propre à chaque outil dans `PROJECT_NUMBERS_KEYS`
  (`vector=<clé>,modulus=<clé>`, 16 caractères au moins) ; la clé nomme l’outil ; sans session (chemin dans `INBOUND_API_PATHS`) ;
- corps : `{ "code_client": "ABC", "objet": "Pièces de rechange — …", "reference": "<référence de l’outil>", "client": "…" }`
  (ou `clientCode3`, `purpose`, `reference`, `clientName`) ;
- réponses : `201 { ok, reservation }` ; `200 { ok, duplicate: true, reservation }` pour une référence déjà réservée par l’outil
  (nouvel essai) ; `409` si cette référence tient déjà un numéro pour un autre code client ; `400` corps invalide ; `401` clé ;
  `413` corps de plus de 8 Ko ; `429` trop d’appels ; `503` clés non posées ou base indisponible (`Retry-After: 60`).
  `reservation` = `{ number, code, clientCode3, clientName, tool, reference, purpose, reservedAt }`.

`GET /api/v1/project-numbers[?tool=vector|modulus]` : les numéros réservés, du plus récent au plus ancien.

Table `project_number_reservations` (migration `0087`) : numéro et code uniques, code = code client + chiffres du numéro
(contrainte), outil (`vector` \| `modulus`), référence et objet non vides, une réservation par outil et référence ; jamais
modifiée ni supprimée ; chaque réservation journalisée (acteur « Vector » ou « Modulus »).

Le numéro est pris par `allocateProjectIdentity` sur les numéros et codes **des projets et des réservations**
(`takenProjectIdentities`, `src/server/dal/project-numbers.ts`), dans une transaction d’écriture (verrou d’écriture de Keystone,
R-010) ; la création d’un projet (assistant, import de planning, `nextProjectNumber`) prend aussi les réservations : un projet créé
ensuite passe au-delà, une réservation passe au-delà des projets.

Publication : requête de référence `pubNumerosProjetsDefinition` (`pub_numeros_projets` : `numero`, `code`, `client_code3`, `client`,
`outil`, `reference`, `objet`, `reserve_le` ; lecteurs `vector_app`, `modulus_app`, `matrix_app`), à appliquer par Matrix (M-18 :
aucune migration de Keystone ne crée de vue `pub_`).

## 3. Reste à faire (hors dépôt)

- Exploitation : poser `PROJECT_NUMBERS_KEYS` (et donner sa clé à Vector, à Modulus) ; basculer `MODULUS_SOURCE=server` (et
  `MODULUS_URL`) une fois `modulus.pub_clients` publiée par Matrix, le lien `keystone_app` accordé et la reprise de Modulus faite.
- Matrix : publier `keystone.pub_numeros_projets` d’après la requête de référence — **demande envoyée le 1er déc. 2026**
  (« validé » du propriétaire du même jour) : entrée OUVERTE du `REQUESTS.md` de Matrix, https://github.com/Yhumiii27/Matrix/pull/115 ;
  lien `modulus.pub_clients` → `keystone_app` (M-3 de Modulus, en cours).
- Vector (et Modulus selon DMO-1) : appeler `POST /api/v1/project-numbers` à la création d’une demande de pièce de rechange.
