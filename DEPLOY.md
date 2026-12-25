# Putting a live copy online (for review)

The app is one Node server plus a PostgreSQL database. The Dockerfile builds the web pages and serves them from the same address as the API.

## Render (simplest)
1. Put this folder in a GitHub repository (private is fine).
2. On render.com choose New > Blueprint, pick the repository. `render.yaml` creates the web service and the database.
3. When asked, type a value for `ADMIN_PASSWORD` (the first sign-in is user `admin` with that password).
4. Wait for the build. Render shows the link, like `https://yarn-fabrics.onrender.com`.

## Any other host
Needs: Docker (or Node 22 and `npm run build` inside `web/`), PostgreSQL 14+ that allows `CREATE EXTENSION pg_trgm`, and these settings:
- `DATABASE_URL`: the database address
- `DATABASE_SSL=true` if the host requires SSL
- `JWT_SECRET`: a long random text (the server refuses to start in production without it)
- `ADMIN_PASSWORD`: the first Admin password
- `PORT`: set by most hosts

Tables are created automatically on start. The free Render plan sleeps when idle (first page load takes about a minute) and its free database expires after a while, so use it for review only.

## Before others use it
Open Settings and enter the real company details and mail settings; create the users and their ticks; change the Admin password.

## Android app (APK)
`mobile/` is a Capacitor shell that opens the live Render site, so every deploy appears in the app without a new install.
GitHub builds the APK (Actions -> "Android APK" -> Run workflow, or any push touching `mobile/`) and publishes `Byteslash.apk`
under Releases -> "android-latest". Rebuild only to change the icon, name or site address (`mobile/capacitor.config.json`).
