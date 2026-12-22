# Development log

- Inspected an empty Git workspace, .NET 8 and 11, Node 24 and npm 11. Selected the .NET 8 SDK with global.json.
- Built the API first. Kept draft evidence on the server to prevent altered approval requests from substituting quotes. Chose explicit update targets and preserved completion status.
- Added sample playback, seven React views and deterministic focus. Separated the model adapter from output checks so tests need no credentials.
- Sandbox package access failed initially. Overlapping retries left npm packages incomplete, including the font. A clean npm ci and a build with access to the Vite configuration resolved this. Annotated validation to clear compiler warnings.
- Starting the API before the first frontend build left static hosting unavailable. Startup now builds first. Browser review uses a separate process-specific database.

## Private workspaces and voice

- Confirmed a clean baseline and stopped only the matching THREAD process. Preserved thread.db in place because the old aggregate had no ownership metadata. Applied Identity in a separate migration-managed database with unique workspace ownership.
- Switched to localhost HTTPS, scoped server drafts to users, added antiforgery and sign-out revocation. Replaced the shared browser theme preference with a per-workspace setting.
- Added microphone and file capture. The browser sends raw bytes after explicit consent. The API converts bounded recordings locally before requesting a transcript. The review provider uses deterministic replies only in the isolated test process.
- A decoder package install exhausted disk space. Cleared only project-generated caches and outputs and pinned the smaller Windows FFmpeg 9.0.2 binary. A piped WAV fixture had unfinished lengths and failed strict decoding. Changed the generator to finalise the container on disk, then verified all six formats and temporary file removal.
- AI tools assisted implementation, debugging, test authoring and documentation. The voice workflow used generated audio and scripted responses.

## Inactivity and unique email upgrade

- Checked aggregate account information before migration. One account and one workspace were present, with no duplicate groups or inconsistent normalized addresses. Created an ignored SQLite backup and checked its integrity.
- Replaced fixed short and remembered lifetimes with a durable four-hour idle deadline per login. Retained the security stamp check and made renewal an explicit CSRF-protected operation.
- Added a unique Identity email index, concurrent registration coverage, an isolated clock and a browser test spanning a process restart. Refreshing the anonymous CSRF token before signing in again prevents reuse of a token issued to a now-expired identity.
- Applied the migration to private.db. SQLite integrity returned ok, the email index was unique and every existing Identity and workspace row matched the backup. The full browser run passed, including sign-in after expiry.

## Assessment review

- Tested all five texts through Analyst.Live with gemini-3.1-flash-lite and a fixed reference date of 31 December 2026. The planning note was filed under Engineering and the follow-up under Atlas. Labelling the project and meeting separately corrected both project fields on one live retry.
- Replayed the captured answers in a disposable workspace to verify that editing the project before approval preserved the two commitments, their evidence and the dependency after the handover. The [evaluation](AI-EVALUATION.md) separates those checks from the live calls.
- Reproduced the partial-name validation issue using source from two commits. The current code rejects the partial name. No application features were changed during this review.
- Personalised the demo notes and tests for Mulalo. Historical results are shown as excerpts so the old run remains distinct from the new examples.
