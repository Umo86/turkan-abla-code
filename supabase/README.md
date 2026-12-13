# History only

The app runs on **Neon** (database + managed auth) - see `neon/MIGRATION.md`
for what was migrated and why. This directory is kept as reference:

- `migrations/` is the schema history, and REMAINS THE PLACE new migrations
  are authored (they are applied to Neon by hand at deploy time - list the
  SQL in the PR and run it against the Neon branch).
- `config.toml` and `templates/` configured Supabase Auth and no longer
  apply: Neon Auth sends its own emails.
- `.mcp.json` points at the old Supabase project.

Nothing in `src/` talks to Supabase at runtime.
