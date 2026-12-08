# Contrôle d'entrée (TP PharmaRelais appliqué à CinéSlot)

Chaque réservation (`Booking`) reçoit un code d'entrée de 12 caractères, placé seul dans le QR code du billet. Au contrôle, un scan fait entrer une personne. Le code est infalsifiable (environ 60 bits, vérifié côté serveur). Il est révocable par l'annulation et ne sert que `totalQuantity` fois.

Contrats : `docs/openapi/checkin.openapi.json` (Prism 4010), `docs/openapi/ticketing-partner.openapi.json` (4011), `docs/openapi/bookings.openapi.json` (4012). Rapports : `docs/rapports/`.

## 1. Correspondance avec l'énoncé

| Énoncé | CinéSlot |
|---|---|
| Ordonnance | `Booking` (une commande de N places) |
| Comptoir `/api/comptoir/*` | Contrôle d'entrée `/api/checkin/*`, sur l'hôte du cinéma `<slug>.cineslot.localhost` |
| Pharmacien / Préparateur | `CINEMA_ADMIN` (responsable) / `CINEMA_AGENT` (agent d'accueil, nouveau rôle) |
| Exemples `pharmacien` / `preparateur` | Exemples `manager` / `agent` |
| Délivrer | Enregistrer une entrée : `POST /api/checkin/bookings/{id}/entries` |
| Demande de validation (202) | `POST /api/checkin/bookings/{id}/validation-requests` (202) |
| Ordonnance simple / à renouveler (`example=renouvelable`) | Billet 1 place (`standard`) / billet de groupe (`example=group`) |
| Renouvellement `{total, effectuees, prochaineDes}` | `entries {total, used, doorsOpenAt}` |
| 409 `deja-delivree` / `trop-tot` | 409 `/errors/already-used` / `/errors/too-early` |
| 410 `expiree` / `annulee` | 410 `/errors/expired` / `/errors/cancelled` |
| Annulation par le médecin (écran 5, motif fermé) | Annulation par le spectateur (motif fermé) |
| Cookie `SESSION` | Cookie `cineslot_session`, celui du projet |
| `pharmacienRpps` | `staffId` |
| API partenaire MediSlot | API partenaire CinéSlot : bornes ou prestataires de contrôle, avec OAuth par cinéma |
| `medislot-partenaire` / `medislot-medecin` | `ticketing-partner` / `bookings` |

**Écarts assumés**

- **Délai d'attente.** Dans l'énoncé, seule la première délivrance est immédiate et les renouvellements attendent. Ici, toutes les entrées attendent l'ouverture des portes (`doorsOpenAt = startsAt - 30 min`, sinon 409 `too-early`). Après `startsAt + 30 min`, la réponse est 410 `expired`.
- **Architecture.** Il n'y a pas de BFF séparé : le back CinéSlot est à la fois le BFF du contrôle et le propriétaire des données. Le contrat partenaire OAuth décrit l'accès d'un tiers ; comme dans l'énoncé, il n'est pas exécuté.
## 2. Défauts de sécurité des maquettes et endroit où chacun est fermé

| # | Défaut | Fermé dans |
|---|---|---|
| 1 | Code à 4 chiffres, devinable | contrat (motif `^[A-HJ-NP-Z2-9]{12}$`, preuve F4) + back (12 caractères, environ 60 bits) |
| 2 | Identifiant séquentiel dans l'URL (écrans 2 et 4) | UUID + code redonné dans le corps (contrat, preuve F5 : `3187` donne 400) ; URL sans id (front) |
| 3 | Liste « En attente à Lyon » | aucune route de liste (contrat, preuve F7 : 404) ; écran sans liste (front) |
| 4 | Téléphone et motif de consultation au comptoir | `CheckinBooking` fermé, sans email, `ownerId`, montant, téléphone ni motif (contrat + projection back) ; écran 4 (front) |
| 5 | Recherche sans limite d'essais | 429 + `Retry-After` sur les échecs des 3 routes POST (back, preuve F9 sur le mock) ; décompte (front) |
| 6 | « Délivrer » offert à tous les rôles | `/me` et bouton conditionnel (front) ; 403 pour l'agent sur un tarif réduit (back) |
| 7 | Double clic qui compte deux délivrances | `Idempotency-Key` obligatoire (contrat, preuve F5 : sans clé, 400) + mémoire des clés (back) ; même clé renvoyée après une coupure, et double lecture du même QR ignorée pendant 2 s (front) |
| 8 | Annulation et délivrance simultanées | mise à jour conditionnelle et atomique dans les deux sens (back) |
| 9 | Prescripteur choisi dans une liste (écran 1) | identité prise dans la session : `reserveSlot` lit d'abord `sessionUser.name` (`backend/src/services/slotService.js:344`), et la route exige une session |
| 10 | Annulation sans motif encadré, ou sur la réservation d'un autre | motif en liste fermée, corps fermé, 404 si la réservation n'est pas la sienne (contrat `bookings` + back) |
| 11 | Le statut côté spectateur révèlerait le lieu ou l'agent | `my-bookings` ne renvoie que les compteurs et le statut |
| 12 | QR du projet contenant le `bookingId` brut | QR contenant le code dérivé (back, `ticketPdfRenderer.js`) |
| 13 | Polices externes et CSP permissive (schéma p.4) | polices locales `@fontsource` (Inter, Playfair Display) importées dans `frontend/src/style.css`, plus aucune référence à Google dans le front ni dans `dist` ; CSP restreinte dans `frontend/nginx/security-headers*.conf` : `font-src 'self' data:`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'` (B8) |

## 3. Preuves

### 3.1 Lint des contrats

```
npx @redocly/cli lint docs/openapi/<contrat>.openapi.json
```

| Contrat | Erreurs | Warnings |
|---|---|---|
| `checkin.openapi.json` | 0 | 1 `no-server-example.com` |
| `bookings.openapi.json` | 0 | 2 `no-server-example.com` |
| `ticketing-partner.openapi.json` | 0 | 0 |

Les 3 warnings `no-server-example.com` sont voulus : Redocly refuse toute URL de serveur en `localhost`, alors que ces URL sont les hôtes de développement du projet (le front et le back tournent sous `*.cineslot.localhost`).

- `checkin` : `http://{cinema}.cineslot.localhost:3001`, l'hôte de chaque cinéma, où se fait le contrôle.
- `bookings`, serveur global : `http://cineslot.localhost:3001`, le portail principal, qui sert `GET /api/my-bookings` pour tous les cinémas.
- `bookings`, route `POST /api/bookings/{id}/cancellation` : `http://{cinema}.cineslot.localhost:3001`. L'annulation se fait sur l'hôte du cinéma qui possède la réservation, d'où ce serveur propre à la route. Elle est refusée après une entrée (409 `already-used`) ou plus de 30 min après le début de la séance (410 `expired`).

`ticketing-partner` n'a aucun warning, car son serveur est `https://partner.cineslot.test` : c'est une API fictive, qui n'est pas exécutée.

### 3.2 Preuves curl contre Prism (F1 à F24)

Script : `tests/checkin-contract.sh` (et `.ps1`). Sortie complète, en-têtes compris : `docs/rapports/checkin-contract.txt`.

| F | Appel | Attendu | Obtenu |
|---|---|---|---|
| F1 | `GET /me` | `manager` | 200 Sophie Bernard, `CINEMA_ADMIN` |
| F1 | `/me` + `Prefer: example=agent` | `agent` | 200 Léo Garcia, `CINEMA_AGENT` |
| F2 | lookup, code valide | 200 `standard` | 200 Camille Leroy |
| F3 | lookup + `"status":"ENTERED"` | 400 `additionalProperties` | 400, `sl-violations` `additionalProperties` |
| F4 | lookup `{"code":"4821"}` | 400 `pattern` | 400, `sl-violations` `minLength` + `pattern` |
| F5 | entries sur `$ID` | 200 `full` | 200 `FULLY_ENTERED`, `remaining:0` |
| F5 | entries sur `3187` | 400 `format uuid` | 400, `sl-violations` `format` |
| F5 | entries, corps `{}` | 400 `required` | 400, `sl-violations` `required` |
| F5 | entries sans `Idempotency-Key` | 400 | 400, `sl-violations` `required` (`idempotency-key`) |
| F6 | validation-requests | 202 | 202 sans corps |
| F7 | `GET /api/checkin/bookings` | 404 | 404 `NO_PATH_MATCHED_ERROR` |
| F8 | lookup sans cookie | 401 | 401 `/errors/session` |
| F9 | lookup `code=404` / `410` / `429` | `notFound` / `expired` / `tooMany` | 404 / 410 `expired` / 429 + `Retry-After: 60` |
| F9 | entries `code=409` / `403` | `alreadyUsed` / `forbidden` | 409 `already-used` / 403 `forbidden` |
| F20 | lookup `example=group` | `group` | 200 Hugo Martin, 4 places |
| F20 | entries sur `$R`, `example=partial` | `partial` | 200 `PARTIALLY_ENTERED`, `entryNumber:2`, `remaining:2` |
| F20 | entries `code=409, example=tooEarly` | `tooEarly` | 409 `too-early` + `detail` |
| F21 | entries `code=410, example=cancelled` / `expired` | `cancelled` / `expired` | 410 `cancelled` + `detail` / 410 `expired` |
| F21 | validation-requests `code=410, example=cancelled` | `cancelled` | 410 `cancelled` |
| F24 | contrat `bookings` (4012) : annulation, `alreadyUsed`, motif hors liste | 200 / 409 / 400 | 200 `CANCELLED` / 409 `already-used` / 400, `sl-violations` `enum` sur `reason` |

Prism accepte `Accept: application/json, application/problem+json` avec `Prefer: code=409` : il renvoie bien `application/problem+json`.

### 3.3 OWASP ZAP (F25)

Rapport : `docs/rapports/rapport_zap.html`. Sortie console : `docs/rapports/zap-sortie.txt`.
Résultat : **0 échec, 2 avertissements, 118 règles passées.**

| Alerte | Cause | Vrai back |
|---|---|---|
| `X-Content-Type-Options Header Missing` [10021] (×2) | Prism n'envoie pas cet en-tête (le contrat ne décrit pas les en-têtes de sécurité). | `securityHeaders` envoie `X-Content-Type-Options: nosniff` sur toutes les réponses (`backend/src/utils/securityMiddleware.js:4`), et nginx l'ajoute aussi (`frontend/nginx/security-headers.conf:2`). |
| `Cross-Domain Misconfiguration` [10098] (×2) | Prism répond `Access-Control-Allow-Origin: *`. | Le CORS n'autorise que les origines de `CORS_ALLOWED_ORIGINS` (`backend/src/server.js:57`), et `createCrossOriginWriteGuard` refuse les écritures venant d'une autre origine. |

Prism est sans état : ZAP ne peut donc vérifier ni les rôles (403 de l'agent sur un tarif réduit), ni la limite d'essais (429 réel), ni la double entrée (`Idempotency-Key`). Ces trois points sont testés par les tests du back (B4) et pendant la recette (section 6 du plan).

### 3.4 gitleaks (F26)

Exercice fait **hors du dépôt**, dans une copie de `frontend/` (`~/Travail/Ynov/essai-fuite`, l'équivalent de `d:\YNOV\essai-fuite`), avec gitleaks 8.30.1. Toutes les sorties sont prises avec `--redact`. La valeur `mslt_...` n'est copiée nulle part dans ce dépôt. Sorties complètes : `docs/rapports/gitleaks-essai-fuite.txt`.

| Étape | Scan | Résultat |
|---|---|---|
| 3 | recherche de `mslt_` dans `dist/assets/*.js` | le secret apparaît en clair dans le bundle |
| 4 | `.env`, règles par défaut | **1 fuite** (`generic-api-key`) |
| 4 | `dist`, règles par défaut | **0 fuite** |
| 5 | `dist` avec `.gitleaks.toml` (`mslt_[A-Za-z0-9]{32}`) | **1 fuite** (`medislot-partner-secret`) |
| 6 | `git rm --cached .env`, puis scan de l'historique | **1 fuite** : le secret reste dans le commit qui l'a ajouté |
| 7 | en-tête retiré, rebuild, scan de `dist` | **0 fuite** |

**Réponse à l'étape 4.** Dans `dist`, le secret n'est plus qu'une chaîne minifiée, sans le nom de variable autour : `VITE_MEDISLOT_SECRET` a été remplacée par sa valeur au build. La règle générique cherche un mot-clé (`secret`, `key`, `token`, etc.) suivi d'une affectation : sans ce contexte, elle ne voit rien. Il faut une règle qui reconnaît la forme du secret lui-même (préfixe `mslt_`). Il faut aussi retenir que toute variable `VITE_*` finit dans le navigateur : un secret partenaire n'a rien à faire côté front.

**Leçon de l'étape 6.** `git rm --cached` retire le fichier des commits suivants, pas de l'historique. Un secret poussé est compromis : on le révoque chez le partenaire, puis on le remplace.

**Sur le vrai dépôt**, avec `.gitleaks.toml` (copié à la racine) : sortie dans `docs/rapports/gitleaks-depot.txt`.

- `frontend/dist`, reconstruit après B8 (polices locales, `feat/checkin-backend` `827efc4`) : **0 fuite** (environ 748 Ko scannés).
- Historique : 0 fuite pour la règle `mslt_`. Les seules alertes `generic-api-key` étaient des faux positifs : les mots de passe fictifs des tests (`nouveau-mdp-12`, `ancien-mdp-12`, etc.) dans `backend/test/sessionAuth.test.js`. `.gitleaks.toml` les écarte par une exception limitée à cette règle et à ce fichier ; un secret placé ailleurs, ou d'une autre forme dans ce fichier, reste détecté. Historique de `develop` après l'exception : **0 fuite**.
- Le workflow `.github/workflows/checks.yml` relance à chaque push et pull request vers `develop` ou `main` : gitleaks sur l'historique, lint Redocly des 3 contrats, tests et lint du back, tests et build du front.

### 3.5 Écrans du contrôle et du spectateur (F13 à F24)

Captures : `docs/rapports/captures/`.

| Écran | Comportement | Capture |
|---|---|---|
| 3, saisie | Code en 3 groupes de 4, envoyé dès le 12e caractère (certaines douchettes n'envoient pas Entrée). « Scanner le QR code » met le champ en attente de la douchette ; pas de caméra, la politique `camera=()` reste stricte. | `ecran3-saisie.png` |
| 3, billet valide | Plein tarif, portes ouvertes : l'entrée est enregistrée tout de suite, écran vert 1,5 s, puis le champ est prêt pour la personne suivante. Billet de groupe : une personne par scan, pastilles à jour. | `verdict-valide.png`, `verdict-valide-groupe.png` |
| 3, refus | Croix rouge avec un libellé lu dans le `type` problem+json : code inconnu, billet annulé, séance terminée, déjà utilisé. | `verdict-invalide.png` |
| 3, trop tôt | Sablier et heure d'ouverture des portes. | `verdict-trop-tot.png` |
| 3, 429 | Écran bloqué avec décompte du `Retry-After` ; aucun envoi pendant le décompte. | `verdict-bloque.png` |
| 4, tarif réduit | Avertissement, détail du billet sans identifiant. Le responsable valide ; l'agent est invité à appeler un responsable et peut le signaler (202, trace d'audit). | `ecran4-agent.png`, `ecran4-responsable.png` |
| 5, mes réservations | Filtres Toutes, À venir, Entrées, Passées, Annulées ; badge de statut et pastilles d'entrées ; « Annuler » remplacé par la raison après une entrée ou une fois la séance passée. | `ecran5-reservations.png` |

Une réponse 401 renvoie vers la connexion en gardant la page demandée (`frontend/src/services/apiClient.ts`, test `sessionRedirect.test.ts`).

## 4. Limites connues

- La limite d'essais est gardée en mémoire, par worker du cluster : avec N workers, un attaquant dispose au pire de N fois la limite.
- Il n'y a pas de transaction Mongo (instance seule) : on utilise des mises à jour conditionnelles atomiques.
- Changer `ENTRY_CODE_KEY` invalide tous les codes déjà émis.
- Les commandes créées avant la fonctionnalité n'ont pas de code : il faut lancer une fois le rattrapage, `docker compose exec -T backend node scripts/backfill-entry-codes.js` (`backend/scripts/backfill-entry-codes.js`, testé par `backend/test/entryCodeBackfill.test.js`).
- Un rejeu (même `Idempotency-Key`) renvoie la réponse d'origine (200), même si le billet a été annulé ou a expiré depuis : il décrit une entrée déjà faite, il n'en crée pas.
- Si l'audit échoue après une entrée comptée, l'entrée reste valide et la réponse est 200 : l'échec est seulement journalisé côté serveur.
- Les mocks Prism ne vérifient ni la valeur du cookie, ni l'état : n'importe quel `cineslot_session` passe.
