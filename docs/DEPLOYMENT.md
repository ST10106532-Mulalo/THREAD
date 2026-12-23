# Deploy THREAD on Render with Supabase

Use this guide after approving publication of `codex/publication`. Keep the development branches private. The Blueprint creates a single free Docker web service. It does not provision a database, a paid disk or a worker. Stop if any screen asks for an upgrade or payment. A successful local test does not establish that the hosted service is live.

## 1. Database roles and TLS

The existing ThreadAI project has already completed steps 01–04. **Do not rerun the bootstrap scripts against it.** Use the read-only check below to inspect the runtime login. SQLite continues to migrate locally. No local accounts or notes are copied to Supabase.

For a new installation, use an empty Supabase Free project with the Data API disabled. From Connect, copy the [session pooler](https://supabase.com/docs/guides/database/connecting-to-postgres) host and project reference. Leave the private schema out of exposed schemas. No Supabase API key is required.

The [public CA](../database/supabase-root.crt) is Supabase Root 2021 CA. Its SHA-256 certificate fingerprint is `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`. Compare it with the [project certificate](https://supabase.com/docs/guides/database/psql) before setup. If the provider rotates the CA, verify the replacement independently and rebuild the image. Use the DNS name for hostname verification. Never pin a pooler IP or disable certificate checks.

Run these commands from the repository root in a fresh PowerShell window with PostgreSQL 16 on PATH. Replace HOST and REF. Each command prompts for the corresponding role password. Check the target project before proceeding.

```powershell
$pooler = 'HOST'
$ref = 'REF'
$env:PGSSLMODE = 'verify-full'
$env:PGSSLROOTCERT = (Resolve-Path database/supabase-root.crt).Path
$env:PGCONNECT_TIMEOUT = '30'
$env:PGGSSENCMODE = 'disable'
function Invoke-ThreadSql($role, $file) {
    psql -X -W -h $pooler -p 5432 -U "$role.$ref" -d postgres -v ON_ERROR_STOP=1 -f $file
    if ($LASTEXITCODE) { throw 'Stopped. Check the target, TLS, permissions and results.' }
}
# Fresh project only. Set two distinct passwords at the hidden prompts.
Invoke-ThreadSql postgres database/01-roles.sql
Invoke-ThreadSql thread_migrator database/02-migrate.sql

# Safe to repeat on an existing project.
Invoke-ThreadSql thread_app database/04-check.sql
```

The administrator creates the roles and private schema. The migration login owns the tables. The migration and grants run in one transaction, combining the original schema and permissions steps. The runtime login can save workspaces, manage sessions, record usage and append encrypted keys. It has read-only migration history and cannot create schema objects. Only the runtime password belongs in Render.

Hosted startup checks for pending EF migrations and stops if any are missing. For upgrades, generate the incremental SQL between the installed and target [PostgresStore migrations](../api/PostgresMigrations), review grants for new tables and sequences, back up the database, apply the reviewed changes as the migrator and repeat the runtime check. Never bootstrap an existing schema.

## 2. Render secrets and configuration

Set `THREAD_DATABASE` to this Npgsql connection string. Replace the uppercase placeholders. Double any embedded double quotes inside the quoted password.

```text
Host=HOST;Port=5432;Database=postgres;Username=thread_app.REF;Password="ROLE_PASSWORD";SSL Mode=VerifyFull
```

`THREAD_KEY_PFX` is the Base64 encoding of an RSA certificate and private key exported as a PFX with an empty export password. Keep it private and stable. A Windows installation can store the PFX bytes encrypted with current-user DPAPI at `%LOCALAPPDATA%\ThreadAI\key.dpapi`. The encrypted file itself cannot be used as a Render value. On the original PC, use PowerShell 7 under the same Windows account to transfer the secret only when deploying. Disable clipboard history and sync first. Save a second copy in a secure password manager before retiring the PC.

```powershell
$file = Join-Path $env:LOCALAPPDATA 'ThreadAI/key.dpapi'
$raw = [System.Security.Cryptography.ProtectedData]::Unprotect(
    [IO.File]::ReadAllBytes($file), $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
try { [Convert]::ToBase64String($raw) | Set-Clipboard }
finally { [Array]::Clear($raw, 0, $raw.Length) }
# After pasting into the secret field and password manager, clear the clipboard.
# Set-Clipboard -Value 'cleared'
```

For a separate new installation with no previous key ring, generate a new RSA 3072 self-signed certificate with a private key and export it in the format above. Never replace a deployed certificate without preserving old-key decryption. The certificate protects the key ring in PostgreSQL and is independent of the pooler's public CA. Plan rotation before expiration.

| Source | Variables |
| --- | --- |
| Required Blueprint secrets | `THREAD_DATABASE`, `THREAD_KEY_PFX` |
| Optional live AI | `GEMINI_API_KEY`, optional `GEMINI_MODEL` override |
| Blueprint defaults | `THREAD_AI_MINUTE`, `THREAD_AI_DAY`, `THREAD_AI_USER_DAY` |
| Dockerfile defaults | `THREAD_DATABASE_CA=/thread/certs/supabase-root.crt`, `THREAD_POSTGRES=true`, `ASPNETCORE_ENVIRONMENT=Production` |
| Render supplies | `PORT`, `RENDER_EXTERNAL_HOSTNAME`, `RENDER` |


## 3. Check the container before deployment

From the repository root on a Linux Docker host or Docker Desktop in Linux container mode, run `docker build --platform linux/amd64 -t thread:check .`. The [.dockerignore](../.dockerignore) allowlist excludes local databases, environment files, Git history, recordings and test artefacts. The runtime runs as the non-root app user and includes FFmpeg. Check the image without any credentials.

```powershell
docker run --rm --entrypoint sh thread:check -c 'test -s wwwroot/index.html && test -s ../certs/supabase-root.crt && test -s ../samples/notes.json && test -w ../.local/audio && ffmpeg -version && id'
```

## 4. Configure Render

1. After publication approval, connect only the THREAD repository to Render. Choose **New → Blueprint**, select `codex/publication` and the root [render.yaml](../render.yaml). The branch must exist by that name. Keep auto-deploy off. Choose a unique service name if necessary.
2. Confirm one **Free** web service and no paid resources. Supply `THREAD_DATABASE` and `THREAD_KEY_PFX` at the [Blueprint secret prompts](https://render.com/docs/blueprint-spec). Paste raw values without quotes. Keep `THREAD_TEST`, `THREAD_FAKE` and `THREAD_CLOCK` unset. Do not configure a public database password variable in Vite.
3. Apply the Blueprint. Render supplies `PORT` and `RENDER_EXTERNAL_HOSTNAME`. THREAD binds to `0.0.0.0` on that port. [Render terminates HTTPS](https://render.com/docs/web-services) and redirects public HTTP. THREAD requires the Render hostname and forwarded HTTPS for application requests. Keep this listener behind Render. It is unsuitable for direct public HTTP access. No custom domain is configured.
4. Check the deployment logs and open the assigned HTTPS URL. Use **Manual Deploy** for subsequent releases. Back up PostgreSQL and the key protection secret before migrations. Run only one migration deployment at a time. Rolling back the image does not reverse schema changes.

## 5. Keep AI use within the free quota

The initial deployment has no Gemini key. Sign in and use all five demo notes without a provider call. For live use, check the [actual project limits](https://ai.google.dev/gemini-api/docs/rate-limits) and [free model availability](https://ai.google.dev/gemini-api/docs/pricing) first. Use a dedicated unbilled project, restrict the key to the Gemini API and leave billing disabled. Add `GEMINI_API_KEY` only in the service's Environment settings and redeploy. The existing model default stays unchanged.

| Setting | Initial value | What counts |
| --- | ---: | --- |
| THREAD_AI_MINUTE | 2 | All users in the last 60 seconds |
| THREAD_AI_DAY | 10 | All users in the last 24 hours |
| THREAD_AI_USER_DAY | 4 | One account in the last 24 hours |

These are application limits. Lower them to fit the project's actual allowance. Set any cap to 0 to block generation. Every outbound generation attempt counts, including transcription, analysis, failures and retries. The two operations share a budget. A transcript followed by analysis typically uses two requests. Demo previews, cached transcripts and model availability checks do not consume generation slots. PostgreSQL serializes reservations and retains account IDs and timestamps across restarts. These caps cannot guarantee token quotas or account for other apps using the project. Keep sensitive material out of free-tier AI requests and review the [provider terms](https://ai.google.dev/gemini-api/terms).

## 6. Verify the hosted service

- Visit `/healthz` for process liveness and `/readyz` for database access. Expect HTTP 200 and `ok`. The [Render health check](https://render.com/docs/health-checks) uses readiness. A failed workspace query returns 503 without exposing database details.
- Confirm HTTP redirects to HTTPS. Register a test account, approve Sprint planning and verify the two Atlas tasks. Check a second account starts empty. Confirm duplicate email handling.
- With Remember me selected, redeploy the same commit and reopen the site within four hours. Verify sign-in and the saved tasks survive. In-memory drafts and transcript caches can disappear on restart. Use approved sample material for any hosted microphone check and confirm consent before sending.
- If PostgreSQL is unreachable at startup, inspect the pooler host, role, TLS and schema grants. Startup fails instead of writing to an ephemeral SQLite database.
- [Free Render services](https://render.com/docs/free) sleep after 15 idle minutes. [Free Supabase projects](https://supabase.com/docs/guides/deployment/going-into-prod) can pause after low activity over seven days. Resume a paused database first. Expect cold starts and keep independent backups. This setup is intended for assessment and light demonstrations.
