import React, { useEffect, useRef, useState } from "react";
import { Mic, Pause, Play, Square, Upload, Trash2 } from "lucide-react";
import { send, explain } from "./auth";
import { duration } from "./duration";

function useAvailability() {
  const [ready, update] = useState<boolean | null>(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    update(null);
    send("/api/voice-status", undefined, request.signal)
      .then((r) => r.json())
      .then((data) => {
        if (!request.signal.aborted) update(data.available === true);
      })
      .catch(() => {
        if (!request.signal.aborted) update(false);
      });
    return () => request.abort();
  }, [attempt]);
  return { ready, refresh: () => retry((n) => n + 1) };
}
function Availability({ ready, refresh }: ReturnType<typeof useAvailability>) {
  return (
    <div className="flex items-center flex-wrap gap-3 my-3">
      <span role="status">
        {ready === null
          ? "Checking voice transcription…"
          : ready
            ? "Voice transcription available"
            : "Voice transcription temporarily unavailable"}
      </span>
      {ready === false && (
        <button type="button" className="link" onClick={refresh}>
          Check again
        </button>
      )}
    </div>
  );
}
export function VoiceStatus() {
  return <Availability {...useAvailability()} />;
}

export function Voice({
  mode,
  limits,

  accept,
}: {
  mode: string;
  limits: { bytes: number; seconds: number };

  accept: (text: string) => void;
}) {
  const { ready, refresh } = useAvailability();
  const [status, set] = useState("idle"),
    [clip, attach] = useState<Blob>(),
    [url, preview] = useState(""),
    [elapsed, time] = useState(0),
    [error, fail] = useState(""),
    [consent, allow] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null),
    rec = useRef<MediaRecorder | null>(null),
    abort = useRef<AbortController | null>(null),
    alive = useRef(true),
    release = useRef(() => {});
  const working = status === "processing",
    recording = status === "recording",
    paused = status === "paused";
  function stop() {
    const r = rec.current;
    if (r && r.state !== "inactive") r.stop();
    release.current();
  }
  useEffect(() => {
    alive.current = true;
    const hide = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", stop);
    return () => {
      alive.current = false;
      abort.current?.abort();
      stop();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", stop);
    };
  }, []);
  useEffect(() => {
    if (clip) {
      const u = URL.createObjectURL(clip);
      preview(u);
      return () => URL.revokeObjectURL(u);
    }
  }, [clip]);
  function choose(file?: Blob) {
    if (working || !file) return;
    fail("");
    allow(false);
    if (
      file instanceof File &&
      !/\.(mp3|wav|m4a|ogg|opus|webm|oga)$/i.test(file.name)
    ) {
      fail("Unsupported audio file.");
      return;
    }
    if (!file.size || file.size > limits.bytes) {
      fail("Empty or oversized recording.");
      return;
    }
    attach(file);
  }
  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      fail(
        "Recording is unavailable in this browser. Try uploading an audio file.",
      );
      return;
    }
    set("waiting");
    fail("");
    time(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      release.current = () => stream.getTracks().forEach((t) => t.stop());
      if (!alive.current || document.hidden) {
        release.current();
        set("idle");
        return;
      }
      const ctx = new AudioContext(),
        analyser = ctx.createAnalyser();
      ctx.createMediaStreamSource(stream).connect(analyser);
      analyser.fftSize = 512;
      const samples = new Uint8Array(512);
      const r = new MediaRecorder(stream, { audioBitsPerSecond: 64000 });
      rec.current = r;
      let total = 0,
        last = performance.now(),
        bytes = 0;
      const pieces: Blob[] = [];
      const timer = setInterval(() => {
        const now = performance.now();
        if (r.state === "recording") total += now - last;
        last = now;
        time(Math.floor(total / 1000));
        if (document.hidden || total >= limits.seconds * 1000) {
          stop();
          return;
        }
        const c = canvas.current?.getContext("2d");
        if (!c) return;
        analyser.getByteTimeDomainData(samples);
        c.clearRect(0, 0, 512, 90);
        c.strokeStyle = "#e76d40";
        c.lineWidth = 2;
        c.beginPath();
        samples.forEach((v, i) => c.lineTo(i, 45 + (v - 128) * 0.75));
        c.stroke();
      }, 50);
      release.current = () => {
        clearInterval(timer);
        stream.getTracks().forEach((t) => t.stop());
        if (ctx.state !== "closed") void ctx.close();
      };
      r.ondataavailable = (e) => {
        pieces.push(e.data);
        bytes += e.data.size;
        if (bytes > limits.bytes) stop();
      };
      r.onstop = () => {
        release.current();
        if (alive.current) {
          set("idle");
          choose(new Blob(pieces, { type: r.mimeType }));
        }
      };
      r.onerror = () => {
        stop();
        fail("Recording interrupted. Check your microphone.");
      };
      r.start(500);
      set("recording");
    } catch {
      release.current();
      set("idle");
      fail(
        "Microphone unavailable or permission denied. Allow microphone access or upload a file.",
      );
    }
  }
  async function process() {
    if (!clip || !consent || abort.current) return;
    const controller = new AbortController();
    abort.current = controller;
    fail("");
    set("processing");
    try {
      const res = await send("/api/transcribe", clip, controller.signal);
      const { text } = await res.json();
      if (alive.current && !controller.signal.aborted) accept(text);
    } catch (e) {
      fail(
        controller.signal.aborted
          ? "Transcription cancelled."
          : explain(
              e,
              "We couldn't transcribe the recording. Please try again.",
            ),
      );
    } finally {
      if (!controller.signal.aborted) refresh();
      abort.current = null;
      set("idle");
    }
  }
  return (
    <div className="voice">
      <Availability ready={ready} refresh={refresh} />
      <p>
        Please obtain consent from everyone before recording. Audio is shared
        with an external AI service for transcription only after your
        confirmation. THREAD does not retain recordings after processing.
      </p>
      <a
        className="link mb-2"
        href="/privacy.html"
        target="_blank"
        rel="noopener"
      >
        Privacy policy
      </a>
      <small>
        Up to {duration(limits.seconds)} · {limits.bytes / 1048576} MB
      </small>
      {error && <p role="alert">{error}</p>}
      {!clip ? (
        mode === "Record" ? (
          <div className="record">
            {recording || paused ? (
              <>
                <strong aria-live="polite">
                  {paused ? "Paused" : "● Recording"} ·{" "}
                  {Math.floor(elapsed / 60)}:
                  {String(elapsed % 60).padStart(2, "0")}
                </strong>
                <canvas width="512" height="90" ref={canvas} />
                <button
                  className="outline"
                  onClick={() => {
                    if (recording) {
                      rec.current?.pause();
                      set("paused");
                    } else {
                      rec.current?.resume();
                      set("recording");
                    }
                  }}
                >
                  {paused ? (
                    <>
                      <Play />
                      Resume
                    </>
                  ) : (
                    <>
                      <Pause />
                      Pause
                    </>
                  )}
                </button>{" "}
                <button className="primary" onClick={stop}>
                  <Square />
                  Stop
                </button>
              </>
            ) : (
              <button
                className="primary"
                disabled={status === "waiting"}
                onClick={start}
              >
                <Mic />
                {status === "waiting"
                  ? "Waiting for permission…"
                  : "Start recording"}
              </button>
            )}
          </div>
        ) : (
          <label
            className="drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              choose(e.dataTransfer.files[0]);
            }}
          >
            <Upload />
            Drop audio here or choose a file
            <small>MP3 · WAV · M4A · OGG · OPUS · WebM</small>
            <input
              type="file"
              accept=".mp3,.wav,.m4a,.ogg,.opus,.webm,.oga"
              onChange={(e) => {
                choose(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        )
      ) : (
        <>
          <audio
            controls
            src={url}
            className="w-full my-5"
            onError={() =>
              fail(
                "This browser can't play the recording. You can still try to transcribe it.",
              )
            }
          />
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              disabled={working}
              checked={consent}
              onChange={(e) => allow(e.target.checked)}
            />
            I have consent to share this audio for AI transcription and replace
            the current draft text.
          </label>
          {working ? (
            <div role="status">
              <progress /> Transcribing…{" "}
              <button
                className="outline"
                onClick={() => abort.current?.abort()}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="flex gap-3 mt-5 flex-wrap">
              <button
                className="primary"
                disabled={!consent || !ready}
                onClick={process}
              >
                Transcribe
              </button>
              <button
                className="outline"
                onClick={() => {
                  attach(undefined);
                  preview("");
                  allow(false);
                  fail("");
                }}
              >
                <Trash2 />
                Delete recording
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
