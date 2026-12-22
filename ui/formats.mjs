import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, unlinkSync } from "node:fs";
import assert from "node:assert/strict";
export async function formats(a, url, token) {
  const exe = "ui/node_modules/@seankit/ffmpeg-win32-x64/bin/ffmpeg.exe";
  const tone = (type, frequency) => {
    const path = `.local/tone-${process.pid}.${type}`;
    try {
    execFileSync(
      exe,
      [
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=" + frequency + ":duration=1",
        "-y",
        "-f",
        type,
        path,
      ],
      { windowsHide: true },
    );
    return readFileSync(path);
    } finally {if(readdirSync(".local").includes(path.slice(7)))unlinkSync(path)}
  };
  const headers = {
    "X-Thread": await token(a),
    "X-Audio-Consent": "yes",
    "Content-Type": "application/octet-stream",
  };
  const submit = (data) => a.post(url + "/api/transcribe", { headers, data });
  const before = readdirSync(".local/audio");
  let f = 410;
  for (const type of ["wav", "mp3", "ogg", "opus", "webm", "mp4"]) {
    const data = tone(type, f++);
    const res = await submit(data);
    assert.equal(res.status(), 200, type + " " + (await res.text()));
  }
  const clip = tone("wav", 590);
  const responses = await Promise.all([submit(clip), submit(clip)]);
  assert.deepEqual(responses.map((r) => r.status()).sort(), [200, 400]);
  assert.equal((await submit(Buffer.from("RIFF0000WAVE0000"))).status(), 400);
  assert.deepEqual(readdirSync(".local/audio"), before);
  console.log(
    "Six encoded audio formats, simultaneous duplicate rejection and cleanup passed",
  );
}

