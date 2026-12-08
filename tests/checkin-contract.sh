#!/usr/bin/env bash
# Preuves F1-F24 contre les mocks Prism : checkin (4010) et bookings (4012).
#   npx @stoplight/prism-cli mock -p 4010 docs/openapi/checkin.openapi.json
#   npx @stoplight/prism-cli mock -p 4012 docs/openapi/bookings.openapi.json
# Usage : bash tests/checkin-contract.sh > docs/rapports/checkin-contract.txt
set -u

U=${U:-http://127.0.0.1:4010}
B=${B:-http://127.0.0.1:4012}
ID=6f1c2a9e-4b7d-4e2a-9c3f-1d8e5b7a2c40
R=0b7e4d21-8c3a-4f6e-a1d5-7e9c2b4f6a18
K=0b8e4a52-6c1d-4f3a-9e27-5d1c8f0a3b64
CODE='{"code":"K7QM3XWP9TDA"}'
COOKIE="Cookie: cineslot_session=test"
ACCEPT="Accept: application/json, application/problem+json"
JSON="Content-Type: application/json"

step() { printf '\n===== %s =====\n' "$*"; }
# -i garde les en-têtes (sl-violations, Retry-After)
get()  { curl -s -i -H "$COOKIE" -H "$ACCEPT" "$@"; echo; }
post() { curl -s -i -X POST -H "$COOKIE" -H "$ACCEPT" -H "$JSON" "$@"; echo; }

step "F1 /me -> manager"
get "$U/api/checkin/me"
step "F1 /me Prefer example=agent -> agent"
get -H "Prefer: example=agent" "$U/api/checkin/me"

step "F2 lookup code valide -> 200 standard"
post -d "$CODE" "$U/api/checkin/lookup"
step "F3 lookup avec champ en trop -> 400 additionalProperties"
post -d '{"code":"K7QM3XWP9TDA","status":"ENTERED"}' "$U/api/checkin/lookup"
step "F4 lookup code a 4 chiffres -> 400 pattern"
post -d '{"code":"4821"}' "$U/api/checkin/lookup"

step "F5 entries -> 200 full"
post -H "Idempotency-Key: $K" -d "$CODE" "$U/api/checkin/bookings/$ID/entries"
step "F5 entries id sequentiel -> 400 format uuid"
post -H "Idempotency-Key: $K" -d "$CODE" "$U/api/checkin/bookings/3187/entries"
step "F5 entries corps vide -> 400 required"
post -H "Idempotency-Key: $K" -d '{}' "$U/api/checkin/bookings/$ID/entries"
step "F5 entries sans Idempotency-Key -> 400"
post -d "$CODE" "$U/api/checkin/bookings/$ID/entries"

step "F6 validation-requests -> 202"
post -d "$CODE" "$U/api/checkin/bookings/$ID/validation-requests"

step "F7 GET /api/checkin/bookings (aucune liste) -> 404"
get "$U/api/checkin/bookings"

step "F8 lookup sans cookie -> 401"
curl -s -i -X POST -H "$ACCEPT" -H "$JSON" -d "$CODE" "$U/api/checkin/lookup"; echo

step "F9 lookup Prefer code=404 -> notFound"
post -H "Prefer: code=404" -d "$CODE" "$U/api/checkin/lookup"
step "F9 lookup Prefer code=410 -> expired (1er exemple)"
post -H "Prefer: code=410" -d "$CODE" "$U/api/checkin/lookup"
step "F9 lookup Prefer code=429 -> tooMany + Retry-After"
post -H "Prefer: code=429" -d "$CODE" "$U/api/checkin/lookup"
step "F9 entries Prefer code=409 -> alreadyUsed (1er exemple)"
post -H "Prefer: code=409" -H "Idempotency-Key: $K" -d "$CODE" "$U/api/checkin/bookings/$ID/entries"
step "F9 entries Prefer code=403 -> forbidden"
post -H "Prefer: code=403" -H "Idempotency-Key: $K" -d "$CODE" "$U/api/checkin/bookings/$ID/entries"

step "F20 lookup Prefer example=group -> group"
post -H "Prefer: example=group" -d "$CODE" "$U/api/checkin/lookup"
step "F20 entries groupe Prefer example=partial -> partial"
post -H "Prefer: example=partial" -H "Idempotency-Key: $K" -d "$CODE" "$U/api/checkin/bookings/$R/entries"
step "F20 entries Prefer code=409, example=tooEarly -> tooEarly"
post -H "Prefer: code=409, example=tooEarly" -H "Idempotency-Key: $K" -d "$CODE" "$U/api/checkin/bookings/$R/entries"

step "F21 entries Prefer code=410, example=cancelled -> cancelled"
post -H "Prefer: code=410, example=cancelled" -H "Idempotency-Key: $K" -d "$CODE" "$U/api/checkin/bookings/$ID/entries"
step "F21 entries Prefer code=410, example=expired -> expired"
post -H "Prefer: code=410, example=expired" -H "Idempotency-Key: $K" -d "$CODE" "$U/api/checkin/bookings/$ID/entries"
step "F21 validation-requests Prefer code=410, example=cancelled -> cancelled"
post -H "Prefer: code=410, example=cancelled" -d "$CODE" "$U/api/checkin/bookings/$ID/validation-requests"

# F24 : contrat bookings de Dev 3 (Prism 4012)
if curl -s -o /dev/null "$B"; then
  step "F24 annulation avec motif -> 200"
  post -d '{"reason":"CHANGE_OF_PLANS"}' "$B/api/bookings/$ID/cancellation"
  step "F24 annulation Prefer code=409, example=alreadyUsed -> alreadyUsed"
  post -H "Prefer: code=409, example=alreadyUsed" -d '{"reason":"CHANGE_OF_PLANS"}' "$B/api/bookings/$ID/cancellation"
  step "F24 annulation motif hors liste -> 400"
  post -d '{"reason":"BORED"}' "$B/api/bookings/$ID/cancellation"
else
  step "F24 ignore : aucun mock sur $B (contrat bookings de Dev 3)"
fi
