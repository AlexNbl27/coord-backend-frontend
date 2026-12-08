# Preuves F1-F24 contre les mocks Prism : checkin (4010) et bookings (4012).
#   npx @stoplight/prism-cli mock -p 4010 docs/openapi/checkin.openapi.json
#   npx @stoplight/prism-cli mock -p 4012 docs/openapi/bookings.openapi.json
# Usage : pwsh tests/checkin-contract.ps1 > docs/rapports/checkin-contract.txt
# curl.exe (et non l'alias Invoke-WebRequest) pour garder -i et les memes sorties que le .sh.

$U = if ($env:U) { $env:U } else { 'http://127.0.0.1:4010' }
$B = if ($env:B) { $env:B } else { 'http://127.0.0.1:4012' }
$ID = '6f1c2a9e-4b7d-4e2a-9c3f-1d8e5b7a2c40'
$R = '0b7e4d21-8c3a-4f6e-a1d5-7e9c2b4f6a18'
$K = '0b8e4a52-6c1d-4f3a-9e27-5d1c8f0a3b64'
$CodeFile = New-TemporaryFile
# Corps passes par fichier : PowerShell 5 casse les guillemets des arguments natifs.
function Body($json) { Set-Content -Path $CodeFile -Value $json -NoNewline -Encoding ascii; "@$CodeFile" }
$CODE = '{"code":"K7QM3XWP9TDA"}'
$Base = @('-s', '-i', '-H', 'Cookie: cineslot_session=test', '-H', 'Accept: application/json, application/problem+json')

function Step($t) { Write-Output "`n===== $t =====" }
function Get-Api { param([string[]]$Extra) curl.exe @Base @Extra; Write-Output '' }
function Post-Api { param([string]$Json, [string[]]$Extra)
  curl.exe @Base -X POST -H 'Content-Type: application/json' --data-binary (Body $Json) @Extra; Write-Output '' }

Step 'F1 /me -> manager'
Get-Api "$U/api/checkin/me"
Step 'F1 /me Prefer example=agent -> agent'
Get-Api '-H', 'Prefer: example=agent', "$U/api/checkin/me"

Step 'F2 lookup code valide -> 200 standard'
Post-Api $CODE "$U/api/checkin/lookup"
Step 'F3 lookup avec champ en trop -> 400 additionalProperties'
Post-Api '{"code":"K7QM3XWP9TDA","status":"ENTERED"}' "$U/api/checkin/lookup"
Step 'F4 lookup code a 4 chiffres -> 400 pattern'
Post-Api '{"code":"4821"}' "$U/api/checkin/lookup"

$Idem = @('-H', "Idempotency-Key: $K")
Step 'F5 entries -> 200 full'
Post-Api $CODE ($Idem + "$U/api/checkin/bookings/$ID/entries")
Step 'F5 entries id sequentiel -> 400 format uuid'
Post-Api $CODE ($Idem + "$U/api/checkin/bookings/3187/entries")
Step 'F5 entries corps vide -> 400 required'
Post-Api '{}' ($Idem + "$U/api/checkin/bookings/$ID/entries")
Step 'F5 entries sans Idempotency-Key -> 400'
Post-Api $CODE "$U/api/checkin/bookings/$ID/entries"

Step 'F6 validation-requests -> 202'
Post-Api $CODE "$U/api/checkin/bookings/$ID/validation-requests"

Step 'F7 GET /api/checkin/bookings (aucune liste) -> 404'
Get-Api "$U/api/checkin/bookings"

Step 'F8 lookup sans cookie -> 401'
curl.exe -s -i -X POST -H 'Accept: application/json, application/problem+json' -H 'Content-Type: application/json' --data-binary (Body $CODE) "$U/api/checkin/lookup"; Write-Output ''

Step 'F9 lookup Prefer code=404 -> notFound'
Post-Api $CODE '-H', 'Prefer: code=404', "$U/api/checkin/lookup"
Step 'F9 lookup Prefer code=410 -> expired (1er exemple)'
Post-Api $CODE '-H', 'Prefer: code=410', "$U/api/checkin/lookup"
Step 'F9 lookup Prefer code=429 -> tooMany + Retry-After'
Post-Api $CODE '-H', 'Prefer: code=429', "$U/api/checkin/lookup"
Step 'F9 entries Prefer code=409 -> alreadyUsed (1er exemple)'
Post-Api $CODE ($Idem + '-H', 'Prefer: code=409', "$U/api/checkin/bookings/$ID/entries")
Step 'F9 entries Prefer code=403 -> forbidden'
Post-Api $CODE ($Idem + '-H', 'Prefer: code=403', "$U/api/checkin/bookings/$ID/entries")

Step 'F20 lookup Prefer example=group -> group'
Post-Api $CODE '-H', 'Prefer: example=group', "$U/api/checkin/lookup"
Step 'F20 entries groupe Prefer example=partial -> partial'
Post-Api $CODE ($Idem + '-H', 'Prefer: example=partial', "$U/api/checkin/bookings/$R/entries")
Step 'F20 entries Prefer code=409, example=tooEarly -> tooEarly'
Post-Api $CODE ($Idem + '-H', 'Prefer: code=409, example=tooEarly', "$U/api/checkin/bookings/$R/entries")

Step 'F21 entries Prefer code=410, example=cancelled -> cancelled'
Post-Api $CODE ($Idem + '-H', 'Prefer: code=410, example=cancelled', "$U/api/checkin/bookings/$ID/entries")
Step 'F21 entries Prefer code=410, example=expired -> expired'
Post-Api $CODE ($Idem + '-H', 'Prefer: code=410, example=expired', "$U/api/checkin/bookings/$ID/entries")
Step 'F21 validation-requests Prefer code=410, example=cancelled -> cancelled'
Post-Api $CODE '-H', 'Prefer: code=410, example=cancelled', "$U/api/checkin/bookings/$ID/validation-requests"

# F24 : contrat bookings de Dev 3 (Prism 4012)
curl.exe -s -o NUL $B
if ($LASTEXITCODE -eq 0) {
  Step 'F24 annulation avec motif -> 200'
  Post-Api '{"reason":"CHANGE_OF_PLANS"}' "$B/api/bookings/$ID/cancellation"
  Step 'F24 annulation Prefer code=409, example=alreadyUsed -> alreadyUsed'
  Post-Api '{"reason":"CHANGE_OF_PLANS"}' '-H', 'Prefer: code=409, example=alreadyUsed', "$B/api/bookings/$ID/cancellation"
  Step 'F24 annulation motif hors liste -> 400'
  Post-Api '{"reason":"BORED"}' "$B/api/bookings/$ID/cancellation"
} else {
  Step "F24 ignore : aucun mock sur $B (contrat bookings de Dev 3)"
}
Remove-Item $CodeFile
