# THREAD
**Never lose a commitment.**

When a deadline changes in a follow-up note, a second checklist can leave me with two copies of the same job. THREAD keeps both quotes on one commitment so I can see what changed and decide whether to update it.

![Daily focus and dependencies for the sample workspace](docs/dashboard.png)

**Developer** · Mulalo

## Try THREAD online

[Open THREAD](https://thread-zz37.onrender.com/) and create a test account. Choose **Try a sample** on the dashboard. Start with **Sprint planning**, then try **Sprint follow-up** to see how a deadline changes without losing the original evidence. Sample previews use no AI quota.

### What passed in production

I tested the deployed app with two temporary accounts. One account could complete a task and see its history after signing back in. The other account could neither see nor change it. A fresh sign-in used the replacement Data Protection certificate. The dashboard fit four Chrome viewport widths from 320 to 1360 pixels without horizontal overflow.

Live analysis turned “tomorrow” on 31 December into 1 January of the next year. Live transcription matched every word of one synthetic speech clip. A third AI request from the other account hit the shared two-request minute limit. The [production acceptance report](docs/TESTING.md#production-acceptance) explains how I checked those results and what remains untested.

### Free hosting limits

The first visit after 15 minutes of inactivity can take longer while [Render](https://render.com/docs/free) starts the service. [Supabase](https://supabase.com/docs/guides/deployment/going-into-prod) may pause projects with little activity over seven days. Live analysis and transcription share a budget. [Gemini project quotas](https://ai.google.dev/gemini-api/docs/rate-limits) can also limit availability.

## Hosting on Render

The [deployment guide](docs/DEPLOYMENT.md) covers the Docker build, Supabase PostgreSQL, cookie keys, AI limits and checks after deployment. A new deployment starts with an empty database. Running the app locally keeps your SQLite accounts and notes on your computer.

## Run it locally

Use Windows x64, the .NET 8 SDK and Node.js 24 with npm. The first run needs internet access to download dependencies. From the repository root in PowerShell, trust the local development certificate if you have not already done so, then start THREAD.

```powershell
dotnet dev-certs https --trust
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Start-Thread.ps1
```

Open [https://localhost:5180](https://localhost:5180) and choose **Create account**. Use a password of 10–128 characters with uppercase and lowercase letters, a number and a symbol. Keep PowerShell open while you work. After four hours of inactivity you’ll need to sign in again, even with **Remember me** selected. Press Ctrl+C to stop.

The script builds the React app and starts ASP.NET Core. EF Core creates or migrates `api/private.db`. No separate database server is needed. The default timezone is Africa/Johannesburg. If you’re upgrading an existing installation, stop THREAD and back up the database first. See the [migration notes](docs/ARCHITECTURE.md#email-registration).

### Try a deadline change without an API key

1. On Dashboard, choose **Try a sample**. Preview **Sprint planning** and approve both tasks. Mulalo owns the API review. The release checklist depends on that review, but the note leaves its owner open.
2. Complete the review. The checklist should now be available.
3. In Capture, select **Sprint follow-up**. Preview it, then select the matching existing task for each proposal under **On approval**.
4. Approve and open the review under **Commitments → All**. Check that the review is still complete and has both quotes. The deadline has moved, and Mulalo now owns the checklist too. If the review needs doing again, reopen it yourself.

The [five sample notes](samples/notes.json) include expected summaries and tasks. Demo mode plays back those answers. Approved samples stay in your workspace, so use a separate account if you want to keep them apart from your own notes.

### Optional live analysis and voice

Stop the server first. In PowerShell, enter your [Gemini key](https://aistudio.google.com/apikey) at the hidden prompt. Check [free-tier availability](https://ai.google.dev/gemini-api/docs/pricing) for your account before sending requests.

```powershell
$env:GEMINI_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'Gemini key' -AsSecureString)).Password
$env:GEMINI_MODEL = 'gemini-3.1-flash-lite'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Start-Thread.ps1
```

In **Capture**, choose **AI analysis** for pasted text. For a recording, get consent first, then choose **Record** or **Upload**. Confirm transcription, correct the transcript and analyse the edited text. Google’s Gemini API receives the audio for transcription and the text for analysis in separate requests. The evidence you see later comes from the edited transcript. Read the [privacy policy](ui/public/privacy.html) before using real meeting notes.

The default limit is five minutes or 16 MiB per clip. Set `THREAD_AUDIO_SECONDS` (1–420) or `THREAD_AUDIO_MB` (1–40) before startup to change it. THREAD uses FFmpeg for MP3, WAV, M4A, OGG, OPUS and WebM.

[Recording screen](docs/record.png) · [Mobile upload](docs/upload.png) · [Mobile dashboard](docs/mobile.png)

## Why THREAD works this way

- **Review before saving.** The server keeps the original note and evidence in a draft. It rejects a quote that is missing from the note. A real quote can still be misunderstood, so the person who took the note decides what changes.
- **A short daily list.** [The ranking code](ui/logic.ts) excludes completed and blocked tasks, then scores deadlines, priority and the work each task unlocks. When the API review blocks the checklist, that dependency helps bring the review forward. No extra AI call is needed to explain the result.
- **One local application.** Vite builds the React, TypeScript and Tailwind interface into the ASP.NET Core 8 project. One origin keeps cookie authentication simple. SQLite stores a versioned workspace per Identity account, so a note and its approved tasks can be saved together. This is convenient for a small local workspace but rewrites the board on every edit.

## How I used AI

OpenAI Codex helped write the C# and React code, build the tests, run the browser checks and revise the documentation. An early check accepted just the first few letters of a name as evidence for the owner. The [regression test](tests/ReviewTests.cs) now checks that the owner stays blank in that case.

Gemini has a separate job inside THREAD. It proposes commitments and transcribes recordings. I tested all five original notes before personalising the demo. The [recorded project fields](docs/live-extractions.json) come from that run. I then sent all five [current samples](samples/notes.json) through live analysis with Mulalo as the only named owner. The [six responses](docs/live-mulalo.json) include a retry of Sprint planning. Voice memo was a written transcript.

### When Atlas became Engineering

The first line of the original test note was `Atlas • Engineering stand-up`. The next two lines covered an API review and a release checklist. Gemini assigned both to `Engineering`. That was the meeting description. The project was `Atlas`, and looking under Atlas would have missed both tasks.

I changed only the heading to two lines, `Project: Atlas` and `Meeting: Engineering stand-up`. On the live retry, both tasks came back under Atlas. The owners, deadlines and dependency stayed the same.

I also replayed the original answers in Chrome and corrected **Project** before approval. After the follow-up and a reload, Atlas had two tasks, each with two source quotes. The review was still complete. On the Mulalo rerun, both headings gave me Atlas. I still check the project before saving. [See the full evaluation](docs/AI-EVALUATION.md).

The rerun also showed why I check dates separately. Gemini copied “next Friday” from the homepage note and left the question empty. On Thursday 31 December, that could mean 1 or 8 January. THREAD left the date blank and asked “Confirm deadline: next Friday?”

## Run the checks

After the first launch, stop THREAD and run these commands from the repository root. The last command needs Google Chrome and refreshes the sample screenshots.

```powershell
$env:DOTNET_CLI_HOME = "$PWD/.local"
$env:NUGET_PACKAGES = "$PWD/.local/packages"
dotnet test tests
npm.cmd --prefix ui test
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Review.ps1
```

## Current limits and what I’d improve

| Where THREAD can fall short | What I’d work on next |
| --- | --- |
| “Review the API contract” and “Check the endpoint agreement” share few words. The title matcher may miss the handover. | Collect pairs of real paraphrases and unrelated tasks. Compare matching rules against both before changing the threshold. |
| “Next Friday” is left blank. A follow-up may change a deadline without mentioning the owner. | Show the possible calendar dates beside the quote and test follow-ups that omit previously agreed details. Keep the final choice with the user. |
| Two runs of five related examples are too few to estimate accuracy. Voice tests used synthetic audio. | Start with consented South African English and multilingual clips. Track wrong names, omitted actions and deadline errors separately, since they need different fixes. |
| On a local installation, SQLite and temporary files are accessible to anyone with sufficient filesystem access. There is no password recovery. | Add a tested backup and recovery process before using THREAD as the only record of important commitments. |

[Architecture](docs/ARCHITECTURE.md) · [Test coverage](docs/TESTING.md) · [Development log](docs/DEVELOPMENT-LOG.md)
