# Architecture

React renders seven views of a private workspace. Vite produces api/wwwroot. ASP.NET Core serves static files and same-origin JSON on loopback. No separate frontend process or CORS configuration is needed.

- GET /api returns the signed-in user's board, revision, sample texts, audio limits and a flag indicating whether a key is configured. The key and model identifier stay on the server. GET /api/voice-status checks the decoder and model metadata without sending a note or recording.
- POST /api/analyse accepts a note and calendar reference date. Analyst calls Gemini or looks up an exact sample, validates the result and caches a draft for 30 minutes. No database mutation occurs here.
- POST /api applies a command with a revision. Approval takes quotes and original text from the cached draft. New dependency indices resolve to persistent IDs. The server traverses the final graph to reject missing nodes and cycles before SaveChanges. Completion is independent of approval.

SQLite locally and PostgreSQL on Render each hold one versioned JSON aggregate per owner through EF Core. This keeps note approval atomic and lets a stale browser tab fail safely. It rewrites the workspace on every change. A large or shared deployment should use normalised tables, indexed queries and paginated reads.

The browser ranks only unfinished, unblocked work. Deadline points are 100 overdue, 75 today, 40 within three days, 15 within seven. Each direct open dependent adds 20 up to 60. High adds 30 and medium adds 10. Ties preserve creation order. Similarity uses the Dice coefficient over unique title words with a 0.66 threshold. Recommendations never cause writes.

## Privacy boundary

The PrivateAccounts migration creates Identity tables and a unique workspace owner index in private.db. The old thread.db stays untouched. Back up both while stopped. Any future import must establish who owns the legacy content first.

Identity handles hashing, lockout and Secure, HttpOnly, Strict cookies over HTTPS. A security stamp check on every request allows logout to invalidate existing tickets. Registration and login share 15 attempts per minute per local process. The session endpoint supplies an antiforgery token held in JavaScript memory. POST requests require this token. All /api routes require authentication. Owner selection uses the authenticated subject for workspace queries, cached proposals and audio duplicate checks. Projects, statistics, history, zone and theme come from the private workspace.

## Audio

Microphone access starts on click. Tracks stop on page hide or unmount. The server bounds raw body length, verifies signatures and forces a matching FFmpeg demuxer on a generated temporary path. No client filename or shell command is used. Conversion is time-limited with two concurrent jobs and a decoded duration cap. Temporary input is deleted in a finally block before Gemini receives mono 16 kHz WAV. After a crash check .local/audio with the server stopped.

A per-owner digest prevents simultaneous duplicates. Successful responses are reused from process memory for two minutes. No raw audio is stored in SQLite. Only the explicitly approved text persists. Transcript deletion removes the associated evidence quotes. Task fields and audit history are independent. Database deletion is logical and does not securely erase storage media.

## Session lifetime

Each successful sign-in creates a separate SQLite Sessions row. Identity protects its opaque identifier in the authentication ticket. Every authenticated request checks the security stamp, owner and server UTC timestamp. At or after four hours the row is invalid and is conditionally deleted. A missing row never authenticates. An ordinary read, including GET /session, cannot update the timestamp. The seven-day outer ticket is renewed only during active use. Remember me controls cookie persistence only. Logout revokes all sessions for the account.

The browser reports trusted input to authenticated, antiforgery-protected POST /activity. The server uses its own clock and a guarded update that cannot revive an expired row. The API receives no input contents or client timestamp. The browser can distinguish trusted input from scripted DOM events. As with other browser applications, a client that already controls both the session and its CSRF token could deliberately emulate these requests.

SessionGuard schedules the five-minute warning and workspace lock from server times. BroadcastChannel prompts other tabs to recheck the server. Visibility, focus and periodic checks only read state. Browser suspension may delay the warning until resume. API expiry remains enforced while the UI is asleep. The file-based test clock is restricted to an isolated review database and cannot be controlled by HTTP.

## Email registration

The migration checks existing trimmed, normalized email values before creating a unique EmailIndex on AspNetUsers.NormalizedEmail. Identity RequireUniqueEmail remains enabled. Registration trims on both sides, uses Identity normalization, and creates the account and workspace in a transaction. Duplicate Identity results and SQLite or PostgreSQL uniqueness conflicts return the same sign-in guidance. Registration never updates an existing user.
