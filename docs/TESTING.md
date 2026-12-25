# Verification

## Production acceptance

**Passed on the [live application](https://thread-zz37.onrender.com/) after a fresh deployment of `0f01529`.** These observations describe one hosted run, separate from the 36 automated tests below. The AI calls used live responses with simulation disabled.

| Check | Observed result |
| --- | --- |
| Availability | Both `/healthz` and `/readyz` returned HTTP 200 before testing and again after cleanup. |
| Data Protection | The key ID in a fresh authentication cookie matched the only active key. Its embedded certificate matched the replacement fingerprint and the replacement private key successfully unwrapped it. The previous certificate did not match. I removed the temporary safeguard, rechecked the key and confirmed no temporary restrictions remained. |
| Accounts | Registration succeeded. A second registration with different casing and outer spaces was rejected. The original login still worked. Logout invalidated a previously issued cookie. |
| Access controls | Anonymous workspace access and a request missing its CSRF token were rejected. The authentication cookie had Secure, HttpOnly and SameSite=Strict. The browser received HSTS and Content Security Policy headers. |
| Task history and isolation | I created and edited a task, marked it complete in Chrome and signed out. After signing back in, the edited title, completion and both history entries remained. A stale update failed. A second account saw an empty workspace and could not change the first account’s task. |
| Session timing | The initial deadline was four hours away. Background requests left it unchanged. The activity endpoint extended it. The exact expiry boundary and two-tab warning flow were tested separately with a controlled clock. |
| Live AI | Analysis and transcription both returned HTTP 200. A transcription request without consent was rejected. See the [inputs and expected results](AI-EVALUATION.md#hosted-analysis-and-transcription). |
| Shared quota | With no prior usage in the measured window, the first account made two successful generation requests. A third request from the second account in the same minute returned HTTP 400 with the usage-limit message. Only two generation attempts were recorded. |
| Browser layout | Chrome showed zero horizontal overflow on the dashboard at 1360, 768, 390 and 320 pixels. During the browser flow I recorded no page exceptions, failed network requests or HTTP 5xx responses. |

**Cleanup.** I removed the two temporary accounts, their workspaces and test usage records. Neither account had a remaining session. A final query found zero matching accounts.

### Limits of the production run

- I deliberately left the daily limits unexhausted. The [configured limits](DEPLOYMENT.md#5-keep-ai-use-within-the-free-quota) are 10 requests across the service and 4 per account in a rolling 24 hours. Provider limits also apply.
- The voice input was a synthetic WAV uploaded to the live endpoint. This did not measure microphone quality, accents or background noise.
- Chrome viewport checks cover horizontal fit on the tested dashboard. Physical mobile devices, other browser engines, assistive technology and sustained load still need separate testing.
- The successful health checks describe the service at test time. Free hosting can introduce [cold starts and database pauses](../README.md#free-hosting-limits).

## Local production compatibility

The [production check](../tests/production.py) starts its own disposable PostgreSQL cluster. It needs Python 3.12, PostgreSQL 16 command-line tools, OpenSSL 3 and free ports 5197 and 55497. On Windows it checks the standard PostgreSQL 16 and Git for Windows paths. Run it on an isolated development machine after the UI build, from the repository root.

```powershell
dotnet publish api -c Release -o .local/prod/api -p:UseAppHost=false
python tests/production.py
```

It creates short-lived certificates, uses a non-admin database role, simulates Render HTTPS headers, checks cookies and CSRF, exercises the sample and generation paths, then restarts the process. It deliberately makes the workspace table unavailable to check readiness. The expected database error is in the ignored test log. No Supabase connection or live Gemini key is required. Follow the [deployment checks](DEPLOYMENT.md) separately for Docker, hosted TLS and microphone access.

## Original local assessment

I tested application revision `080d83a` in a separate checkout of the tracked files. This kept generated screenshots and test accounts out of the working app. The [README](../README.md#run-the-checks) gives the commands.

| Check | Final result |
| --- | --- |
| ASP.NET Core 8 build and xUnit | 27 passed, 0 failed, 0 skipped |
| TypeScript and Vite production build | Passed |
| Vitest | 9 passed, 0 failed |
| Chrome review, voice and account isolation | Passed using a synthetic microphone and simulated responses |
| Email registration and session restart checks | Passed with a controllable server clock |
| Live text extraction | Five sample responses and one targeted retry passed server validation. The first run misclassified Atlas. See the [evaluation](AI-EVALUATION.md). |
| Live speech recognition | Outside this local run. The later hosted check used one synthetic clip. |

## What the checks cover

- **xUnit** checks the five sample fixtures, quotation rejection, partial owner names, unsupported dates, missing information, dependency cycles, SQLite persistence and account migration. The HTTP tests use fakes for timeouts, malformed responses, rate limits and separation of instructions from notes.
- **Vitest** checks changed and completed commitments, title matching, the three-item focus limit, blocked work, deadlines and recording duration labels.
- **Chrome** approves sample notes, completes and reopens tasks, reviews the handover, checks evidence and deletes a manual task. Separate accounts test isolation, lockout, cookies and CSRF protection. The voice flow covers permission denial, a synthetic recording, transcript correction, approval and deletion. Generated audio files exercise WAV, MP3, OGG, OPUS, WebM and audio-only MP4. Browser checks also cover duplicate submissions, temporary file cleanup and narrow-screen overflow.
- **Session checks** restart the server, restore a remembered cookie, check the four-hour boundary, exercise the warning in two tabs and reject an expired cookie. They also race two registrations for the same address.

## Running the browser tests

Use Chrome, a localhost development certificate and the Debug API executable produced by the startup script. `Review.ps1` uses temporary workspaces on ports 5188 and 5192 and refreshes sample screenshots. Its simulated provider runs only in the isolated review process.

The first final browser run reached port 5188 before the server was ready and failed with `ERR_CONNECTION_REFUSED`. I reran the same two scripts, `ui/review.mjs` and `ui/sessions.mjs`, after waiting for the test homepage to return HTTP 200. The checks passed on the rerun. On a slow machine the standard script’s fixed startup delay may still be too short.

The live extraction calls and the replay of captured results were separate from the automated suite. No test here measures real microphone accuracy, general prompt-injection resistance or accessibility with a screen reader.
