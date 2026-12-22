import React, { useEffect, useRef, useState } from "react";
import { Gate, session, send, type SessionState } from "./auth";

const warning = 5 * 60 * 1000;
const events = [
  "pointerdown",
  "keydown",
  "wheel",
  "touchstart",
  "input",
  "click",
] as const;

export function SessionGuard({
  initial,
  children,
}: {
  initial: SessionState;
  children: React.ReactNode;
}) {
  const [expired, expire] = useState(false);
  const [warn, show] = useState(false);
  const [error, fail] = useState(false);
  const renew = useRef(() => {});
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (expired) return;
    const tabs = new BroadcastChannel("thread-idle");
    let active = true,
      deadline = 0,
      latest = 0,
      lastExpiry = 0;
    let timer: number,
      inFlight = false,
      queuedAt = 0;
    function lock() {
      if (!active) return;
      tabs.postMessage("expired");
      active = false;
      expire(true);
    }
    function schedule() {
      clearTimeout(timer);
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        lock();
        return;
      }
      show(remaining <= warning);
      timer = window.setTimeout(
        schedule,
        remaining > warning ? remaining - warning : remaining,
      );
    }
    function sync(
      info: Pick<SessionState, "now" | "expiresAt">,
      started: number,
    ) {
      if (
        !active ||
        info.expiresAt < lastExpiry ||
        (info.expiresAt === lastExpiry && info.now < latest)
      )
        return;
      lastExpiry = info.expiresAt;
      latest = info.now;
      deadline = started + info.expiresAt - info.now;
      schedule();
    }
    async function check() {
      if (!active) return;
      const started = Date.now();
      try {
        const info = await session();
        if (!active) return;
        if (info.expired) {
          lock();
          return;
        }
        if (!info.signedIn || info.email !== initial.email) {
          location.reload();
          return;
        }
        sync(info, started);
      } catch {
        if (Date.now() >= deadline) lock();
      }
    }
    async function touch() {
      if (!active) return;
      if (Date.now() >= deadline) {
        void check();
        return;
      }
      if (inFlight) {
        queuedAt = Date.now();
        return;
      }
      inFlight = true;
      try {
        const started = Date.now();
        const result = await (await send("/activity", {})).json();
        if (!active) return;
        sync(result, started);
        tabs.postMessage("renewed");
        fail(false);
      } catch {
        fail(true);
      } finally {
        inFlight = false;
        // Discard stale input instead of sending an old gesture after a stalled request.
        const recent = queuedAt > 0 && Date.now() - queuedAt < 1000;
        queuedAt = 0;
        if (recent && !document.hidden) void touch();
      }
    }
    renew.current = touch;
    function interaction(e: Event) {
      if (!e.isTrusted || document.hidden || dialog.current?.open) return;
      if (e instanceof KeyboardEvent && e.repeat) return;
      if (e.type === "click" && (e as MouseEvent).detail !== 0) return;
      void touch();
    }
    tabs.onmessage = () => void check();
    sync(initial, initial.received);
    const interval = setInterval(check, 60000);
    for (const name of events)
      window.addEventListener(name, interaction, {
        capture: true,
        passive: true,
      });
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      active = false;
      clearInterval(interval);
      clearTimeout(timer);
      tabs.close();
      for (const name of events)
        window.removeEventListener(name, interaction, true);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [expired, initial]);
  useEffect(() => {
    if (warn && !expired) dialog.current?.showModal();
    else dialog.current?.close();
  }, [warn, expired]);
  if (expired) return <Gate expired />;
  return (
    <>
      {children}
      <dialog
        ref={dialog}
        className="idle-dialog"
        aria-labelledby="idle-heading"
        onCancel={(e) => e.preventDefault()}
      >
        <h2 id="idle-heading">Still working?</h2>
        <p>
          Your session will expire within five minutes due to inactivity.
          Continue to keep your workspace open.
        </p>
        {error && <p role="alert">Could not reconnect. Please try again.</p>}
        <button
          className="primary"
          onClick={(e) => {
            if (e.nativeEvent.isTrusted) renew.current();
          }}
        >
          Continue session
        </button>
      </dialog>
    </>
  );
}
