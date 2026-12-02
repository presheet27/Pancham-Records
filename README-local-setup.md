# Pancham Records local setup

This folder contains a local launcher for the admin panel and customer website. The launcher serves the original files and adds a shared Supabase browser client in memory; it does not edit either website folder.

## Start locally
1. Install Node.js LTS.
2. Run `start-local.ps1`. The first run creates `.env` from the sample and opens it in Notepad.
3. Add your Supabase project URL and **publishable** key from Project Settings → API Keys. Save and run `start-local.ps1` again.
4. Use http://localhost:5173 to open the admin page or customer website. Keep the PowerShell window open while using the sites; press Ctrl+C to stop the server.

The shared client is available as `window.panchamSupabase`; code that uses it should await `window.panchamSupabaseReady`. Do not use a secret or service-role key in browser code. Apply suitable Supabase Row Level Security policies.

## Database and current site behavior
Upload or run your PostgreSQL `.sql` file in Supabase, then enter that project's URL and publishable key in `.env`. The supplied HTML pages contain hardcoded content and currently make no database requests. This setup makes the Supabase client available to both pages, but does not yet load or save site data. Mapping the site features to Postgres needs the SQL schema and changes to website code; the source folders are left untouched as requested.

Created files: `server.mjs` (local server), `pancham-supabase.js` (shared client loader), `.env.example` (settings template), `start-local.ps1` (launcher), and `.gitignore` (keeps local credentials out of Git).

