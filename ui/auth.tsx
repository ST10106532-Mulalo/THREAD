import React, { useState } from "react";
import { Eye, EyeOff, ArrowRight, AudioLines } from "lucide-react";

class UserMessage extends Error {}
export function explain(
  error: unknown,
  fallback = "We couldn't complete that. Please try again.",
) {
  return error instanceof UserMessage ? error.message : fallback;
}
let token = "";
const channel = new BroadcastChannel("thread-account");
channel.onmessage = () => location.reload();
export type SessionState = {
  signedIn: boolean;
  email: string;
  expired: boolean;
  now: number;
  expiresAt: number;
  received: number;
};
export async function session(): Promise<SessionState> {
  const received = Date.now();
  const res = await fetch("/session", { cache: "no-store" });
  if (!res.ok) throw Error("Server unavailable");
  const current = await res.json();

  token = current.token;
  return { ...current, received };
}
export async function send(path: string, body?: object, signal?: AbortSignal) {
  const audio = body instanceof Blob;
  const response = await fetch(
    path,
    body
      ? {
          method: "POST",
          signal,
          headers: {
            "X-Thread": token,
            ...(audio
              ? { "X-Audio-Consent": "yes" }
              : { "Content-Type": "application/json" }),
          },
          body: audio ? body : JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  if (
    (response.status === 401 && path !== "/login") ||
    response.status === 403
  ) {
    location.reload();
    throw Error("Session expired");
  }
  if (!response.ok) {
    if (response.status === 429)
      throw new UserMessage("Too many attempts. Wait a minute and try again.");
    if (path === "/login" && response.status === 401)
      throw new UserMessage(
        "Check your email and password. After five unsuccessful attempts, wait 15 minutes.",
      );
    if (response.status === 413)
      throw new UserMessage(
        "This is too large. Try a shorter note or recording.",
      );
    if (
      response.status === 400 &&
      response.headers.get("content-type")?.includes("application/json")
    ) {
      const problem = await response.json().catch(() => null);
      if (typeof problem?.userMessage === "string")
        throw new UserMessage(problem.userMessage);
    }
    throw new UserMessage(
      path === "/api/transcribe"
        ? "Voice transcription temporarily unavailable"
        : path === "/api/analyse"
          ? "AI analysis is temporarily unavailable. Please try again."
          : "THREAD couldn't complete that. Please try again.",
    );
  }
  return response;
}
export async function logout() {
  await send("/logout", {});
  channel.postMessage("logout");
  location.reload();
}
export function Gate({ expired = false }: { expired?: boolean }) {
  const [email, changeEmail] = useState("");
  const [register, set] = useState(false),
    [show, toggle] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.currentTarget);
    if (
      !email.trim() ||
      email.trim().length > 254 ||
      !/^[^\s@]+@[^\s@]+$/.test(email.trim())
    ) {
      fail("Enter a valid email address.");
      return;
    }
    wait(true);
    fail("");
    try {
      // After the workspace locks, the former signed-in CSRF token is no longer valid.
      if (expired) await session();
      await send(register ? "/register" : "/login", {
        email: email.trim(),
        password: f.get("password"),
        confirm: f.get("confirm"),
        remember: f.has("remember"),
      });
      channel.postMessage("signin");
      location.reload();
    } catch (e) {
      fail(explain(e, "Could not connect to THREAD. Please try again."));
      wait(false);
    }
  }
  return (
    <div className="gate">
      <section>
        <div className="brand">
          <AudioLines />
          THREAD
        </div>
        <h1>{register ? "Create account" : "Welcome back"}</h1>
        <p>
          {register
            ? "Start with a private, empty workspace."
            : "Sign in to your private workspace."}
        </p>
        {expired && !register && (
          <p role="status">
            Your session has expired due to inactivity. Please sign in again.
          </p>
        )}
        <form onSubmit={submit} key={String(register)}>
          <label>
            Email
            <input
              name="email"
              value={email}
              onChange={(e) => changeEmail(e.target.value.trim())}
              type="email"
              required
              autoComplete="username"
              maxLength={254}
            />
          </label>
          <label>
            Password
            <input
              name="password"
              required
              type={show ? "text" : "password"}
              autoComplete={register ? "new-password" : "current-password"}
              maxLength={128}
            />
          </label>
          {register && (
            <>
              <small>
                10–128 characters including uppercase, lowercase, a number and a
                symbol.
              </small>
              <label>
                Confirm password
                <input
                  name="confirm"
                  type={show ? "text" : "password"}
                  required
                  autoComplete="new-password"
                />
              </label>
            </>
          )}
          <div className="flex justify-between gap-2 items-center my-4">
            <label>
              <input type="checkbox" name="remember" /> Remember me
            </label>
            <button
              type="button"
              className="link"
              onClick={() => toggle(!show)}
            >
              {show ? <EyeOff /> : <Eye />}
              {show ? "Hide" : "Show"} password
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          <button className="primary w-full" disabled={busy}>
            {register ? "Register" : "Sign in"}
            <ArrowRight />
          </button>
        </form>
        <button
          className="link mt-5"
          onClick={() => {
            set(!register);
            fail("");
            toggle(false);
          }}
        >
          {register ? "Back to sign in" : "Create account"}
        </button>
      </section>
    </div>
  );
}
