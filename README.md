# Car Rental

## Supabase setup

1. In the Supabase project, open **SQL Editor**, create a query, paste in `supabase/schema.sql`, and run it.
2. In **Project Settings → API Keys**, copy the project URL and a server-side secret key. Never put the secret key in `app.js` or share it publicly.
3. In the Vercel project, add these environment variables for Production (and Preview if needed):
   - `SUPABASE_URL` — the Supabase project URL
   - `SUPABASE_SECRET_KEY` — the Supabase secret key. The legacy `service_role` key can also be supplied as `SUPABASE_SERVICE_ROLE_KEY`.
   - `OWNER_EMAIL` — the email used for the owner dashboard
   - `OWNER_PASSWORD` — a strong password for the owner dashboard
4. Redeploy from Vercel.
5. Open `/api/health`. A healthy setup returns `{"status":"healthy","database":"connected"}`.
6. Open `/api/bootstrap` and confirm it returns the vehicle list. The initial vehicles are inserted automatically if the vehicles table is empty.

The public website is served from the project root. Vercel API functions in `api/` handle bookings and owner operations using Supabase. Public availability responses omit customer contact details.

## Local development

1. Run `npm install`, then `npm start`.
2. Open `http://localhost:4173`.
3. The local server uses `thapallem-drive.db` and does not need Supabase environment variables. The database is ignored by Git.
4. The local demo owner login is `owner@thapallemdrive.demo` / `demo-access-2026`.

Local SQLite data and demo credentials are for development only. Vercel uses Supabase and the environment variables above.
