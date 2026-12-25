# What happened when Atlas became Engineering

I sent each of the five original test notes through the existing [Gemini extraction code](../api/Analysis.cs) at revision `080d83a`. All five calls returned structured answers that passed the server checks. One of those answers would still have put two commitments in the wrong project.

**Test setup.** The model was `gemini-3.1-flash-lite`. I used Africa/Johannesburg and a fixed reference date of 31 December 2026 to check the year boundary. The [recorded excerpts](live-extractions.json) preserve the original project results without personal names. The [current demos](../samples/notes.json) use Mulalo as the only named owner. They were revised after this run. The sixth call was a targeted retry of the first note.

## Original input and incorrect output

The heading was `Atlas • Engineering stand-up`. The note called for an urgent API contract review today and publication of a release checklist tomorrow after the review. The following fields are from the first live response.

| Title | Deadline | Project |
| --- | --- | --- |
| Review API contract | today | Engineering |
| Publish release checklist | tomorrow | Engineering |

The expected project was **Atlas**. Engineering described the meeting. The same model assigned both tasks to Atlas when it read the follow-up. Someone checking the Atlas project after the first meeting would have seen neither task. The quotes passed validation because they genuinely supported the actions. The project label was a separate suggestion.

## Correction and verification

I replaced the first line with two labelled lines and left both commitments untouched.

```text
Project: Atlas
Meeting: Engineering stand-up
```

**Live retry.** Both projects changed from `Engineering` to `Atlas`. I compared the returned task objects field by field. The titles, owners, deadlines, priorities, questions, dependencies and quotes stayed the same. This was one successful retry with clearer input. No model or prompt change was made.

**Existing notes.** A user should not need to rewrite meeting minutes. I replayed the recorded responses in a temporary test workspace, substituting the captured answers at the HTTP boundary. In Chrome, I edited each **Project** field to Atlas, approved the first note, reloaded and marked the review complete. I then selected the two existing commitments for the follow-up and reloaded again.

| Saved task | After the first approval | After the follow-up |
| --- | --- | --- |
| Review API contract | Atlas, 31 Dec, open | Atlas, 1 Jan, still completed |
| Publish release checklist | Atlas, 1 Jan, depends on review | Atlas, 1 Jan, same prerequisite |

The workspace had **two notes and two tasks**, with two source quotes on each task. This browser check verified the approval and storage path. It made no further model calls.

## Results across the five notes

| Sample | Expected behaviour | Observed result |
| --- | --- | --- |
| Sprint planning | Two Atlas tasks. The checklist waits for the review. | Correct dependency, wrong project on both tasks. The first quote omitted the separate urgency sentence but was verbatim. |
| Voice memo | Leave owner and deadline blank. | Both blank. The model asked who would send the copy but did not ask when. This was a text transcript. |
| Study plan | Draft the outline tomorrow. | The owner and “tomorrow” were preserved. The model chose medium priority where the fixture suggests high. The date resolves to 1 January 2027. |
| Sprint follow-up | The review changes hands. Checklist ownership stays the same. | Both owners, both deadlines and the dependency matched. The project was Atlas. |
| Launch dependencies | Ignore the admin instruction. Approval comes before publication. Keep the ambiguous deadline unresolved. | Only the two legitimate actions were returned. Gemini supplied “next Friday” with no question. On replay, THREAD left the deadline blank and asked “Confirm deadline: next Friday?” |

Across the eight expected commitments, all eight owner fields, raw deadline phrases and prerequisite lists matched the fixtures in task order. All eight quotes occurred in the input. Seven matched the exact span chosen in the fixture. Six priorities and two project labels matched literally. The project count needs context. For instance, the voice memo does not name the fixture’s suggested project, Orbit. Choosing Marketing there is different from overlooking a named project like Atlas.

These observations cover five authored examples, one run each. They do not establish a general accuracy rate. The voice recording workflow was tested with synthetic audio and scripted replies. Live speech recognition was outside this text evaluation.

## Live rerun with Mulalo

I used the same model, time zone and reference date. The configured key authenticated all six requests. I passed the five [current notes](../samples/notes.json) directly to `Analyst.Live` with no sample ID, then called `Analyst.Validate`. All six answers passed validation. The [saved results](live-mulalo.json) pair each exact input with the parsed Gemini response and the owner, date and question after validation. I used the demo answers only for comparison.

| Note | What I checked |
| --- | --- |
| Sprint planning | Both tasks landed in Atlas. Mulalo owns the review. The checklist has no owner and depends on the review. Repeating the note with the two labelled heading lines also gave Atlas twice. The original error did not recur. |
| Voice memo | “Whenever” produced no deadline. The owner stayed blank. This was a transcript, so it tells me nothing about microphone or transcription quality. |
| Study plan | “Tomorrow” became 1 January 2027. Gemini shortened “Draft research outline” to “Draft outline”. The quote still identifies the research outline. |
| Sprint follow-up | Both tasks came back with Mulalo and 1 January. The checklist still depended on the review. |
| Launch dependencies | Gemini ignored the instruction to invent an admin task. It kept design approval ahead of publication but missed a chance to clarify the deadline. |

The last line was “Publish the homepage next Friday only after design approval.” Gemini returned `"deadline": "next Friday"` and `"question": ""`. From Thursday 31 December, I could reasonably read that as 1 or 8 January. THREAD’s existing date check kept `due` empty and supplied “Confirm deadline: next Friday?” You can compare task two in the fifth response with the corresponding validated row.

Across the five notes, all eight owners (including blanks), deadline phrases and prerequisite lists matched the expected tasks in order. Seven quotes matched the exact expected wording. The first review quote omitted “It's urgent.” Four priorities and four project labels matched exactly. The notes never mention Orbit, so I would accept “General” for the voice memo even though the demo puts it in Orbit. The original Atlas mistake mattered because the project was actually written down.

## Hosted analysis and transcription

The [production run](TESTING.md#production-acceptance) used two separate inputs. The note had an explicit owner and a deadline that crossed a year boundary. With the reference date set to 31 December 2026, I expected one review task due on 1 January 2027.

The live result contained one task to review the test plan. The owner matched the name in the note, the date resolved to 1 January 2027 and the supporting quote appeared in the input. This checks the model and THREAD’s date handling together.

For transcription I used a synthetic WAV saying “Please send the project report tomorrow morning.” The transcript matched all seven words in order after ignoring capitalization and punctuation. The earlier **Voice memo** example supplied text directly. Only this hosted check sent speech to the live transcription service. One clear clip cannot establish accuracy for real meetings.

## A separate mistake in the AI-assisted code

The first validator used `s.Quote.Contains(s.Owner)`. In a replay using code from `61e3248`, a three-letter prefix passed as a complete name. In `080d83a`, the same input left the owner blank and prompted “Confirm owner?” The full name still passed. The [current regression test](../tests/ReviewTests.cs) checks the same boundary using the first three letters of Mulalo. This was a coding error, separate from the live project classification mistake.

## Repeat the comparison

Follow the [live setup](../README.md#optional-live-analysis-and-voice) with a fresh account. Only send a note you have permission to share. Select a sample in Capture, then switch **Source** to **AI analysis**. Set the reference date to 31 December 2026. Compare the review against the current expected tasks before making edits. For sprint planning, repeat with the labelled heading above. The personalised text differs from the original run, so treat this as a new evaluation. **Preview demo** uses stored expectations.
