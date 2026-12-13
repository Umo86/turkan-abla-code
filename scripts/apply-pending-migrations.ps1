# Applies the pending Supabase migrations (0008-0014) to the linked project
# (exampleprojectref) in order, stamping each as applied, then pushes the
# branded auth email templates (supabase/config.toml + templates/).
#
# Safe to re-run: every file uses IF NOT EXISTS / OR REPLACE guards, and
# `migration repair` is idempotent. Stops at the first failure so a broken
# migration is never stamped as applied.
#
# Run from the repo root:  powershell -ExecutionPolicy Bypass -File scripts\apply-pending-migrations.ps1

$ErrorActionPreference = "Stop"

# Only migrations NOT yet applied. 0008-0014 were applied 2026-08-02; check
# with `npx supabase migration list --linked` before adding to this list.
$pending = @(
  "0015_realtime_and_giftcard_ledger",
  "0016_staff_time_off",
  "0017_subscription_plans"
)

foreach ($name in $pending) {
  $file = "supabase\migrations\$name.sql"
  if (-not (Test-Path $file)) { throw "Missing migration file: $file" }

  Write-Host "`n=== Applying $name ===" -ForegroundColor Cyan
  npx supabase db query --linked -f $file
  if ($LASTEXITCODE -ne 0) { throw "$name FAILED - stopping. Nothing after it was applied or stamped." }

  $version = $name.Substring(0, 4)
  npx supabase migration repair --status applied $version
  if ($LASTEXITCODE -ne 0) { throw "repair for $version failed - stopping." }
}

Write-Host "`n=== Verifying ===" -ForegroundColor Cyan
npx supabase migration list --linked

Write-Host "`nAll done. Check https://turkanabla.com/api/health still says ok:true." -ForegroundColor Green
