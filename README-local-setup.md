# Pancham Records websites

This folder contains the customer website (`PR User.html`) and the admin panel (`PR Admin.html`). The customer page is also served at `/`, and both pages use the same Supabase product catalog.

## Open locally

1. Install Node.js LTS if it is not already installed.
2. Run `start-local.ps1` from this folder.
3. Open `http://localhost:5173/` for PR User or `http://localhost:5173/PR%20Admin.html` for PR Admin.

You can also open either HTML file directly, but the local server is recommended so both pages can connect to Supabase.

## First admin sign-in

The admin panel uses Supabase email and password sign-in. The database currently has no admin users, so first:

1. In Supabase, open **Authentication → Users** and create your admin account.
2. In the Supabase SQL Editor, replace the email below with that account's email and run:

   ```sql
   insert into public.admin_users (user_id)
   select id from auth.users where lower(email) = lower('your-admin-email@example.com')
   on conflict (user_id) do nothing;
   ```

3. Sign in at PR Admin with that email and password.

The existing Row Level Security rules allow the public website to read active products and allow only accounts in `admin_users` to add or update records. Do not put a Supabase secret or service-role key in browser code. The key in `pancham-supabase.js` is the project's public publishable key.

## Product publishing

Add or update a product in PR Admin. Set its status to **Active** to make it visible on PR User. The storefront listens for Supabase product changes and updates automatically. Images should be supplied as a public image URL in the Cover image URL field.

## Files

- `PR User.html` — customer website
- `PR Admin.html` — admin dashboard
- `pancham-supabase.js` — shared Supabase client
- `pancham-catalog.js` — storefront catalog display and live refresh
- `pancham-admin.js` — admin sign-in, product editor, and catalog management
- `server.mjs` and `start-local.ps1` — local launcher
- `vercel.json` — serves PR User at the domain root
