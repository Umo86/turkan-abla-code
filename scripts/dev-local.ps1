$ErrorActionPreference = "Stop"

# Local dev with the contact-verification gates disabled (no real email/SMS
# needed to sign up). Talks to the real Supabase project from .env.local -
# the Firebase emulators this script used to boot are gone with the migration.
$env:LOCAL_DISABLE_CONTACT_VERIFICATION = "true"

npm.cmd run dev
