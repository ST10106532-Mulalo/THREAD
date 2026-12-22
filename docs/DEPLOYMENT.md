# Deploy THREAD on Render with Supabase

Use this guide after approving publication of `codex/publication`. Keep the development branches private. The Blueprint creates a single free Docker web service. It does not provision a database, a paid disk or a worker. Stop if any screen asks for an upgrade or payment. A successful local test does not establish that the hosted service is live.

## 1. Prepare an empty Supabase project

1. In a **Free** organisation, choose **New project**. Pick a region close to the Render service. Save the generated database password in a password manager. This password is for administration only.
2. Open **Connect** and select **Session pooler**. Copy the host and project reference exactly. Use port 5432, database `postgres` and the session pooler hostname, including its region and numeric prefix. The [shared session pooler](https://supabase.com/docs/guides/database/connecting-to-postgres) supports IPv4. Avoid the transaction pooler for this configuration.
3. Use SQL Editor in this new project to run the following once. The application owns its own schema. Leave `thread` out of the Data API exposed schemas. THREAD needs neither an anon key nor a service role key.

```sql
create role thread_app login nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
grant thread_app to postgres;
create schema thread authorization thread_app;
revoke all on schema thread from public, anon, authenticated;
grant connect on database postgres to thread_app;
```

4. Generate a unique 48-character random alphanumeric password in a password manager for `thread_app`. To avoid putting the password in SQL history, open PostgreSQL 16 or newer's `psql` from PowerShell. Replace HOST and REF below. The first prompt takes the admin password. The next two take the new role password. For Windows clients without system trust support, supply the appropriate trusted CA bundle via `sslrootcert`. Keep hostname verification enabled.

```powershell
psql "host=HOST port=5432 dbname=postgres user=postgres.REF sslmode=verify-full sslrootcert=system" -W
```

```text
\password thread_app
\q
```

5. Prepare this Npgsql value for `THREAD_DATABASE`. Substitute HOST, REF and the **role** password. Keep it in the secret manager. Do not paste it into source files or a Docker build argument.

```text
Host=HOST;Port=5432;Database=postgres;Username=thread_app.REF;Password=ROLE_PASSWORD;SSL Mode=VerifyFull
```

THREAD enforces VerifyFull and limits its pool to five connections. The container includes system CA certificates. If verification fails, check the session pooler hostname and certificate chain. Never disable verification. The first startup applies [PostgreSQL migrations](../api/PostgresMigrations) to the private schema using the application role. No SQLite accounts or notes are uploaded. Keep the original SQLite migrations for local use.

## 2. Make a permanent cookie protection secret

Run once in PowerShell 7 on a trusted computer. This creates a certificate in memory, independent of the public HTTPS certificate. The clipboard will contain a private key. Disable clipboard syncing, save the value in a password manager under `THREAD_KEY_PFX`, then clear the clipboard.

```powershell
$rsa = [System.Security.Cryptography.RSA]::Create(3072)
$req = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new(
  'CN=THREAD key encryption', $rsa, [System.Security.Cryptography.HashAlgorithmName]::SHA256,
  [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
$now = [DateTimeOffset]::UtcNow
$cert = $req.CreateSelfSigned($now.AddMinutes(-5), $now.AddYears(5))
[Convert]::ToBase64String($cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Pfx, '')) | Set-Clipboard
$cert.Dispose()
$rsa.Dispose()
```

After saving, run `Set-Clipboard -Value 'cleared'`. The Base64 PFX has an empty export password. Treat the entire value as a secret. The database stores the ASP.NET Data Protection key ring encrypted with this certificate. Keep a separate secure backup of the PFX. Reuse it across restarts, deployments and database restores. Losing or replacing it can break authentication and CSRF protection for existing sessions. Schedule a rotation with old-key decryption support before five years. The app rejects an expired certificate at startup.

## 3. Check the container before deployment

From the repository root on a Linux Docker host or Docker Desktop in Linux container mode, run `docker build --platform linux/amd64 -t thread:check .`. The [.dockerignore](../.dockerignore) allowlist excludes local databases, environment files, Git history, recordings and test artefacts. The runtime runs as the non-root app user and includes FFmpeg. Check the image without any credentials.

```powershell
docker run --rm --entrypoint sh thread:check -c 'test -s wwwroot/index.html && test -s ../samples/notes.json && test -w ../.local/audio && ffmpeg -version && id'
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
