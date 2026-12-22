import React, { useState as state } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  ScanLine,
  ListChecks,
  FolderClosed,
  Sparkles,
  History,
  Settings,
  PanelLeft,
  Sun,
  Moon,
  Plus,
  ArrowRight,
  CalendarDays,
  Target,
  GitBranch,
  Check,
  Circle,
  X,
  Trash2,
  ArrowUpRight,
  Search,
  Clock3,
  Layers,
  Menu,
} from "lucide-react";
import {
  empty,
  matches,
  focus,
  missing,
  blockers,
  type Task,
  type Entry,
} from "./logic";
import "@fontsource-variable/inter";
import { Gate, session, logout, send, explain } from "./auth";
import { SessionGuard } from "./idle";
import { Voice, VoiceStatus } from "./voice";
import "./style.css";

type Note = {
  id: string;
  text: string;
  date: string;
  summary: string;
  demo: boolean;
};
type Data = {
  revision: number;
  board: { tasks: Entry[]; notes: Note[]; zone: string; dark: boolean };
  simulated: boolean;
  live: boolean;
  email: string;
  limits: { seconds: number; bytes: number };

  samples: { name: string; text: string }[];
};
type Row = { task: Task; quote: string; index: number; id: string };
type Draft = { note: Note; rows: Row[] };
const pages = [
  "Dashboard",
  "Capture",
  "Commitments",
  "Projects",
  "Intelligence",
  "Note History",
  "Settings",
];
const icons = [
  LayoutDashboard,
  ScanLine,
  ListChecks,
  FolderClosed,
  Sparkles,
  History,
  Settings,
];
const dateIn = (timeZone: string) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone }).format(new Date());
const fmt = (date: string, long = false) =>
  new Date(date + "T12:00").toLocaleDateString(
    "en-US",
    long
      ? { weekday: "long", month: "long", day: "numeric" }
      : { month: "short", day: "numeric" },
  );
async function api(body?: object, path = "") {
  const res = await send("/api" + path, body);

  return body && !path ? null : res.json();
}
function Threads() {
  return (
    <svg
      preserveAspectRatio="none"
      viewBox="0 0 500 190"
      aria-hidden
      className="threads"
    >
      {Array.from({ length: 35 }, (_, i) => (
        <path
          key={i}
          d={`M-10 ${200 - i * 2} C140 ${195 - i * 7} 155 ${-95 + i * 9} 305 ${73 + i * 2} S460 ${180 - i * 6} 535 ${-35 + i * 3}`}
          fill="none"
          stroke="currentColor"
          strokeWidth=".95"
        />
      ))}
    </svg>
  );
}
function Fields({
  task: t,
  set,
  options,
}: {
  task: Task;
  set: (t: Task) => void;
  options: Entry[];
}) {
  const bind = (k: keyof Task) => ({
    value: t[k] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      set({ ...t, [k]: e.target.value }),
  });
  return (
    <div className="fields">
      <label className="wide">
        Commitment
        <input required maxLength={180} {...bind("title")} />
      </label>
      <label>
        Owner
        <input
          placeholder="Owner not assigned"
          maxLength={80}
          {...bind("owner")}
        />
      </label>
      <label>
        Deadline{!t.due ? " · Not specified" : ""}
        <input type="date" {...bind("due")} />
      </label>
      <label>
        Priority
        <select {...bind("priority")}>
          {["High", "Medium", "Low"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <label>
        Project
        <input list="projects" maxLength={80} {...bind("project")} />
      </label>
      <label className="wide">
        Needs clarification
        <input
          maxLength={400}
          placeholder="Optional question"
          {...bind("question")}
        />
      </label>
      {!!options.length && (
        <details className="wide" open={!!t.needs.length}>
          <summary>Depends on ({t.needs.length})</summary>
          {options.map((o) => (
            <label key={o.id} className="flex gap-2 items-center">
              <input
                type="checkbox"
                checked={t.needs.includes(o.id)}
                onChange={(e) =>
                  set({
                    ...t,
                    needs: e.target.checked
                      ? [...t.needs, o.id]
                      : t.needs.filter((id) => id !== o.id),
                  })
                }
              />
              {o.task.title}{" "}
              {o.id.startsWith("@") ? "(new)" : o.done ? "✓" : ""}
            </label>
          ))}
        </details>
      )}
    </div>
  );
}
function App({ initial }: { initial: Data }) {
  const [data, reload] = state(initial),
    [page, go] = state(0),
    [dark, theme] = state(initial.board.dark),
    [fold, collapse] = state(false),
    [mobile, menu] = state(false);
  const [edit, open] = state<Entry | null>(null),
    [error, fail] = state(""),
    [busy, wait] = state(false),
    [filter, select] = state("Open"),
    [query, search] = state(""),
    [project, group] = state("");
  const { tasks: all, zone, notes } = data.board,
    today = dateIn(zone);
  const [mode, switchMode] = state("Write"),
    [transcript, mark] = state(false);
  const [text, write] = state(""),
    [date, reference] = state(today),
    [sample, pick] = state<number | null>(null),
    [draft, review] = state<Draft | null>(null);
  const active = all.filter((x) => !x.done),
    blocked = active.filter((e) => blockers(all, e).length),
    due = active
      .filter((e) => e.task.due)
      .sort((a, b) => a.task.due.localeCompare(b.task.due)),
    late = due.filter((e) => e.task.due < today),
    unclear = active.filter((e) => missing(e.task)),
    done = all.length - active.length;
  const projects = [...new Set(all.map((e) => e.task.project || "Unsorted"))];
  const filters: Record<string, Entry[]> = {
    Open: active,
    All: all,
    Overdue: late,
    Upcoming: due.filter((e) => e.task.due >= today),
    Blocked: blocked,
    "Needs clarification": unclear,
    Completed: all.filter((e) => e.done),
  };
  function nav(p: number, f = "Open", pr = "") {
    go(p);
    menu(false);
    select(f);
    group(pr);
    search("");
    fail("");
  }
  function create() {
    open({
      id: "",
      task: { ...empty, project: project === "Unsorted" ? "" : project },
      sources: [],
      history: [],
      done: false,
    });
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    wait(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  function save(action: string, id: string, extra = {}) {
    return run(async () => {
      await api({ action, id, revision: data.revision, ...extra });
      const next: Data = await api();
      reload(next);
      open(null);
      if (action === "zone") reference(dateIn(next.board.zone));
      if (action === "approve") {
        review(null);
        mark(false);
        write("");
        pick(null);
        nav(2, "All");
      }
    });
  }
  function row(e: Entry, reason?: string) {
    const t = e.task;
    return (
      <div key={e.id} className="row">
        <button
          aria-label={e.done ? "Reopen" : "Complete"}
          disabled={busy}
          onClick={() => save("toggle", e.id)}
        >
          {e.done ? <Check /> : <Circle />}
        </button>
        <button className="grow min-w-0 text-left" onClick={() => open(e)}>
          <strong className={e.done ? "line-through" : ""}>{t.title}</strong>
          <small>
            {reason ||
              [
                t.project || "Unsorted",
                t.owner || "Owner not assigned",
                t.priority,
                blockers(all, e).length ? "Blocked" : "",
                t.question ? "Needs clarification" : "",
              ]
                .filter(Boolean)
                .join(" · ")}
          </small>
        </button>
        <button
          onClick={() => open(e)}
          className={
            "date " + (!e.done && t.due && t.due < today ? "late" : "")
          }
        >
          {t.due === today ? "Today" : t.due ? fmt(t.due) : "No deadline"}
        </button>
      </div>
    );
  }
  function list(entries: Entry[], msg = "No commitments here yet.") {
    return entries.length ? entries.map((e) => row(e)) : <p>{msg}</p>;
  }
  function graph() {
    return blocked.length ? (
      blocked.map((e) => (
        <div key={e.id} className="edge">
          <div className="grid gap-2">
            {blockers(all, e).map((x) => (
              <button key={x.id} onClick={() => open(x)}>
                {x.task.title}
              </button>
            ))}
          </div>
          <ArrowRight />
          <button onClick={() => open(e)}>{e.task.title}</button>
        </div>
      ))
    ) : (
      <p>No active blockers.</p>
    );
  }
  function choose(i: number) {
    switchMode("Write");
    mark(false);
    pick(i);
    write(data.samples[i].text);
    nav(1);
  }
  const focusRows = focus(all, today);
  const projectOf = (e: Entry) => e.task.project || "Unsorted";
  const conflicts = all.flatMap((e, i) =>
    matches(all.slice(i + 1), e.task).map((m) => ({ a: e, ...m })),
  );
  const alert = error && (
    <div role="alert">
      {error}
      <button onClick={() => fail("")}>
        <X />
      </button>
    </div>
  );
  return (
    <div
      className={
        (dark ? "dark " : "") + (fold ? "fold " : "") + (mobile ? "mobile" : "")
      }
    >
      <aside>
        <div className="brand">
          <svg viewBox="0 0 36 36" width="34">
            {[0, 7, 14].map((n) => (
              <path
                key={n}
                d={`M3 ${17 + n} C17 ${17 + n} 18 ${4 + n} 33 ${4 + n}`}
                stroke="currentColor"
                strokeWidth="4"
                strokeLinecap="round"
                fill="none"
              />
            ))}
          </svg>
          <span>THREAD</span>
        </div>
        <button
          className="primary capture"
          title="Capture notes"
          onClick={() => nav(1)}
        >
          <Plus />
          <span>Capture notes</span>
        </button>
        {pages.map((p, i) => {
          const Icon = icons[i];
          return (
            <button
              key={p}
              title={p}
              className={"nav " + (page === i ? "selected" : "")}
              onClick={() => nav(i)}
            >
              <Icon />
              <span>{p}</span>
              {i === 2 && !!active.length && <b>{active.length}</b>}
            </button>
          );
        })}
        <details className="accountMenu">
          <summary className="account">
            <b>{data.email.slice(0, 2).toUpperCase()}</b>
            <span className="truncate">
              {data.email}
              <small>Private workspace</small>
            </span>
          </summary>
          <button className="nav" onClick={() => nav(6)}>
            Account settings
          </button>
          <button className="nav" onClick={logout}>
            Sign out
          </button>
        </details>
      </aside>
      {mobile && (
        <button
          className="shade"
          aria-label="Close menu"
          onClick={() => menu(false)}
        />
      )}
      <main>
        <header>
          <button
            aria-label="Toggle navigation"
            onClick={() =>
              innerWidth <= 760 ? menu(!mobile) : collapse(!fold)
            }
          >
            {innerWidth <= 760 ? <Menu /> : <PanelLeft />}
          </button>
          {pages[page]}
          <div className="grow" />
          <button
            title="Theme"
            onClick={() => {
              save("theme", dark ? "light" : "dark");
              theme(!dark);
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          <button className="outline" onClick={create}>
            <Plus />
            New task
          </button>
        </header>
        <article>
          {data.simulated && <small>Test workspace · Simulated AI</small>}
          {!edit && alert}
          {page === 0 ? (
            <>
              <section className="hero">
                <Threads />
                <div className="relative">
                  <div className="flex items-center gap-2">
                    <CalendarDays />
                    {fmt(today, true)}
                  </div>
                  <h1>Daily briefing</h1>
                  <p>
                    {active.length
                      ? active.length +
                        " open commitments · " +
                        late.length +
                        " overdue · " +
                        blocked.length +
                        " blocked"
                      : "Never lose a commitment."}
                  </p>
                </div>
              </section>
              <div className="panels">
                <div>
                  <section>
                    <h2>
                      <Target />
                      Daily focus <small className="ml-auto">Top 3</small>
                    </h2>
                    {focusRows.length ? (
                      focusRows.map((x) => row(x.e, x.reason))
                    ) : (
                      <div className="blank">
                        <h3>
                          {all.length ? "All caught up" : "Start with a note"}
                        </h3>
                        <p>
                          Turn a conversation into commitments with owners,
                          dates and evidence.
                        </p>
                        <button className="primary" onClick={() => nav(1)}>
                          Capture notes <ArrowRight />
                        </button>{" "}
                        <button className="outline" onClick={() => choose(0)}>
                          Try a sample
                        </button>
                      </div>
                    )}
                  </section>
                  <section>
                    <h2>
                      <CalendarDays />
                      Deadlines
                      <button
                        aria-label="See deadlines"
                        className="ml-auto"
                        onClick={() =>
                          nav(2, late.length ? "Overdue" : "Upcoming")
                        }
                      >
                        <ArrowUpRight />
                      </button>
                    </h2>
                    {list(due.slice(0, 5), "No deadlines scheduled.")}
                  </section>
                </div>
                <div>
                  <section>
                    <h2>
                      <Layers />
                      Progress
                    </h2>
                    <div className="flex items-center gap-5">
                      <div
                        className="ring"
                        style={{
                          background:
                            "conic-gradient(var(--accent) " +
                            (done / (all.length || 1)) * 100 +
                            "%, var(--line) 0)",
                        }}
                      >
                        <b>{Math.round((done / (all.length || 1)) * 100)}%</b>
                      </div>
                      <div>
                        <h3>
                          {done} of {all.length}
                        </h3>
                        <small>Completed</small>
                      </div>
                    </div>
                  </section>
                  <section>
                    <h2>
                      <GitBranch />
                      Dependencies
                    </h2>
                    {graph()}
                  </section>
                  <section>
                    <h2>
                      <Sparkles />
                      Intelligence
                    </h2>
                    <button className="link" onClick={() => nav(4)}>
                      {unclear.length} need clarification <ArrowRight />
                    </button>
                  </section>
                </div>
              </div>
            </>
          ) : (
            <h1>{pages[page]}</h1>
          )}

          {page === 1 &&
            (!draft ? (
              <section>
                <h2>
                  <ScanLine />
                  Capture notes
                </h2>
                <div className="modes">
                  {["Write", "Record", "Upload"].map((m) => (
                    <button
                      key={m}
                      aria-pressed={m === mode}
                      onClick={() => switchMode(m)}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                {mode !== "Write" ? (
                  <Voice
                    key={mode}
                    mode={mode}
                    limits={data.limits}

                    accept={(t) => {
                      write(t);
                      pick(null);
                      mark(true);
                      switchMode("Write");
                    }}
                  />
                ) : (
                  <>
                    {transcript && <h3>Review transcript</h3>}
                    <div className="fields">
                      <label>
                        Source
                        <select
                          value={sample ?? ""}
                          onChange={(e) =>
                            e.target.value === ""
                              ? pick(null)
                              : choose(+e.target.value)
                          }
                        >
                          <option value="">AI analysis</option>
                          {data.samples.map((s, i) => (
                            <option key={i} value={i}>
                              Demo · {s.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Reference date · {zone}
                        <input
                          type="date"
                          value={date}
                          onChange={(e) => reference(e.target.value)}
                        />
                      </label>
                    </div>
                    <p>
                      {sample !== null
                        ? "Demonstration · Prewritten results. Approved samples will be saved in your workspace."
                        : data.live
                          ? "AI analysis shares this note with an external AI service. Avoid sensitive information."
                          : "AI analysis is temporarily unavailable. Choose a demo to try a sample note."}
                    </p>
                    <textarea
                      aria-label={transcript ? "Transcript" : "Notes"}
                      rows={10}
                      placeholder="Paste meeting notes, a transcript or a reminder…"
                      value={text}
                      maxLength={12000}
                      onChange={(e) => {
                        pick(null);
                        write(e.target.value);
                      }}
                    />
                    <div className="flex items-center justify-between mt-4">
                      <small>{text.length} / 12,000</small>
                      <button
                        className="primary"
                        disabled={
                          busy ||
                          !text.trim() ||
                          !date ||
                          (!data.live && sample === null)
                        }
                        onClick={() =>
                          run(async () => {
                            const d: Draft = await api(
                              { text, date, sample },
                              "/analyse",
                            );
                            review({
                              ...d,
                              rows: d.rows.map((r, index) => ({
                                ...r,
                                index,
                                id: "",
                              })),
                            });
                          })
                        }
                      >
                        <Sparkles />
                        {busy
                          ? "Working…"
                          : sample !== null
                            ? "Preview demo"
                            : "Analyse notes"}
                      </button>
                    </div>
                  </>
                )}
              </section>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  save("approve", draft.note.id, {
                    rows: draft.rows,
                    summary: draft.note.summary,
                  });
                }}
              >
                <section>
                  <h2>
                    {draft.note.demo ? "Demo" : "AI analysis"} · Review before
                    saving
                  </h2>
                  <label>
                    Summary
                    <textarea
                      maxLength={1500}
                      required
                      value={draft.note.summary}
                      onChange={(e) =>
                        review({
                          ...draft,
                          note: { ...draft.note, summary: e.target.value },
                        })
                      }
                    />
                  </label>
                  <details>
                    <summary>Original note</summary>
                    <pre>{draft.note.text}</pre>
                  </details>
                </section>
                {draft.rows.map((r) => {
                  const update = (v: Partial<Row>) =>
                    review({
                      ...draft,
                      rows: draft.rows.map((x) =>
                        x === r ? { ...x, ...v } : x,
                      ),
                    });
                  const existing = all.find((x) => x.id === r.id);
                  const options = [
                    ...all,
                    ...draft.rows
                      .filter((o) => o !== r)
                      .map((o) => ({
                        id: "@" + o.index,
                        task: o.task,
                        done: false,
                        sources: [],
                        history: [],
                      })),
                  ];
                  return (
                    <section key={r.index}>
                      <h2>
                        Proposal {r.index + 1}
                        <button
                          type="button"
                          className="ml-auto link"
                          onClick={() =>
                            review({
                              ...draft,
                              rows: draft.rows
                                .filter((x) => x !== r)
                                .map((x) => ({
                                  ...x,
                                  task: {
                                    ...x.task,
                                    needs: x.task.needs.filter(
                                      (n) => n !== "@" + r.index,
                                    ),
                                  },
                                })),
                            })
                          }
                        >
                          Skip
                        </button>
                      </h2>
                      <blockquote>{r.quote}</blockquote>
                      {matches(all, r.task).map(({ e, reason }) => (
                        <p key={e.id}>
                          {reason} · {e.task.title} ·{" "}
                          {e.task.owner || "Unassigned"} ·{" "}
                          {e.task.due || "Undated"}{" "}
                          {e.done ? "· Completed" : ""}
                        </p>
                      ))}
                      <label>
                        On approval
                        <select
                          value={r.id}
                          onChange={(e) => update({ id: e.target.value })}
                        >
                          <option value="">Create separate commitment</option>
                          {all.map((e) => (
                            <option key={e.id} value={e.id}>
                              Update · {e.task.title} · {e.task.owner}{" "}
                              {e.done ? "(completed)" : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      {existing && (
                        <p>
                          Replace all fields and links ·{" "}
                          {existing.task.owner || "Unassigned"} /{" "}
                          {existing.task.due || "Undated"} /{" "}
                          {existing.task.project} / {existing.task.priority} /{" "}
                          {existing.task.needs.length} prerequisites. Status
                          stays {existing.done ? "completed" : "open"}.
                        </p>
                      )}
                      <Fields
                        task={r.task}
                        set={(task) => update({ task })}
                        options={options.filter((e) => e.id !== r.id)}
                      />
                    </section>
                  );
                })}
                <button
                  type="button"
                  className="outline"
                  onClick={() => review(null)}
                >
                  Back
                </button>{" "}
                <button disabled={busy} className="primary">
                  Approve & save ({draft.rows.length})
                </button>
              </form>
            ))}
          {page === 2 && (
            <section>
              <div className="toolbar">
                <input
                  type="search"
                  aria-label="Search"
                  placeholder="Search title or owner"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                <select
                  aria-label="Status"
                  value={filter}
                  onChange={(e) => select(e.target.value)}
                >
                  {Object.keys(filters).map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
                <select
                  aria-label="Project"
                  value={project}
                  onChange={(e) => group(e.target.value)}
                >
                  <option value="">All projects</option>
                  {projects.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </div>
              {list(
                filters[filter].filter(
                  (e) =>
                    (!project || project === projectOf(e)) &&
                    (e.task.title + " " + e.task.owner)
                      .toLowerCase()
                      .includes(query.toLowerCase()),
                ),
                "Nothing matches. Change filters or create a task.",
              )}
            </section>
          )}
          {page === 3 &&
            (projects.length ? (
              projects.map((p) => (
                <section key={p}>
                  <h2>
                    <FolderClosed />
                    {p}
                    <button
                      className="ml-auto"
                      aria-label="Inspect project"
                      onClick={() => nav(2, "All", p)}
                    >
                      <ArrowUpRight />
                    </button>
                  </h2>
                  {list(all.filter((e) => projectOf(e) === p))}
                </section>
              ))
            ) : (
              <p>Assign a project when you create your first commitment.</p>
            ))}
          {page === 4 && (
            <>
              <section>
                <h2>Possible conflicts</h2>
                {!conflicts.length && <p>No matching titles found.</p>}
                {conflicts.map(({ a, e, reason }) => (
                  <div key={a.id + e.id}>
                    <h3>{reason}</h3>
                    {row(a)}
                    {row(e)}
                  </div>
                ))}
              </section>
              <section>
                <h2>Needs clarification</h2>
                {list(
                  unclear,
                  "All open commitments have owners and deadlines.",
                )}
              </section>
              <section>
                <h2>Dependencies</h2>
                {graph()}
              </section>
            </>
          )}
          {page === 5 &&
            (notes.length ? (
              notes.map((n) => (
                <section key={n.id}>
                  <h2>
                    <History />
                    {n.date} · {n.demo ? "Demo" : "AI analysis"}
                  </h2>
                  <p>{n.summary}</p>
                  <details>
                    <summary>Original note</summary>
                    <pre>{n.text}</pre>
                  </details>
                  <button
                    className="link my-2"
                    onClick={() =>
                      confirm(
                        "Delete this note and its evidence? Tasks remain.",
                      ) && save("removeNote", n.id)
                    }
                  >
                    Delete note
                  </button>
                  {list(
                    all.filter((e) => e.sources.some((s) => s.note === n.id)),
                    "No linked commitments.",
                  )}
                </section>
              ))
            ) : (
              <p>Approved notes and their original wording appear here.</p>
            ))}
          {page === 6 && (
            <section>
              <h2>Account settings</h2>
              <p>{data.email} · Private workspace</p>
              <button className="outline mb-6" onClick={logout}>
                Sign out
              </button>
              <h2>Workspace preferences</h2>
              <label>
                Timezone
                <select
                  value={zone}
                  onChange={(e) => save("zone", e.target.value)}
                >
                  {["UTC", ...Intl.supportedValuesOf("timeZone")].map((z) => (
                    <option key={z}>{z}</option>
                  ))}
                </select>
              </label>
              <button
                className="outline my-5"
                onClick={() => {
                  save("theme", dark ? "light" : "dark");
                  theme(!dark);
                }}
              >
                Use {dark ? "light" : "dark"} theme
              </button>
              <h2>AI features</h2>
              {!data.live && (
                <p>
                  AI analysis is temporarily unavailable. Demo notes still work
                  in Capture.
                </p>
              )}
              <VoiceStatus />
              <a
                className="link mt-4"
                href="/privacy.html"
                target="_blank"
                rel="noopener"
              >
                Privacy policy
              </a>
            </section>
          )}
        </article>
      </main>
      <datalist id="projects">
        {projects.map((p) => (
          <option key={p}>{p}</option>
        ))}
      </datalist>
      {edit && (
        <div className="overlay">
          <section role="dialog" aria-modal aria-label="Commitment">
            <h2>
              {edit.id ? "Commitment details" : "New commitment"}
              <button
                aria-label="Close"
                className="ml-auto"
                onClick={() => {
                  open(null);
                  fail("");
                }}
              >
                <X />
              </button>
            </h2>
            {alert}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save("save", edit.id, { task: edit.task });
              }}
            >
              <Fields
                task={edit.task}
                options={all.filter((x) => x.id !== edit.id)}
                set={(task) => open({ ...edit, task })}
              />
              <div className="flex gap-4 my-5">
                {edit.id && (
                  <button
                    type="button"
                    className="late"
                    onClick={() =>
                      confirm("Delete this commitment permanently?") &&
                      save("delete", edit.id)
                    }
                  >
                    <Trash2 /> Delete
                  </button>
                )}
                <button className="primary ml-auto" disabled={busy}>
                  Save commitment
                </button>
              </div>
            </form>
            {all
              .filter((x) => x.task.needs.includes(edit.id))
              .map((x) => (
                <p key={x.id}>Required by · {x.task.title}</p>
              ))}
            {edit.sources.map((s) => {
              const n = notes.find((x) => x.id === s.note)!;
              return (
                <details key={s.note} open>
                  <summary>
                    {n.demo ? "Demo · " : ""}Source evidence · {n.date}
                  </summary>
                  <blockquote>{s.quote}</blockquote>
                  <details>
                    <summary>Original note</summary>
                    <pre>{n.text}</pre>
                  </details>
                </details>
              );
            })}
            {!!edit.history.length && (
              <details>
                <summary>Change history</summary>
                {edit.history.map((v, i) => (
                  <p key={i}>{v}</p>
                ))}
              </details>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
const root = createRoot(document.getElementById("root")!);
root.render(<p>Loading workspace…</p>);
session()
  .then(async (signed) => {
    if (!signed.signedIn) {
      root.render(<Gate expired={signed.expired} />);
      return;
    }
    const data = await api();
    root.render(
      <SessionGuard initial={signed}>
        <App initial={data} />
      </SessionGuard>,
    );
    window.addEventListener("pageshow", (e) => {
      if (e.persisted) location.reload();
    });
  })
  .catch(() =>
    root.render(
      <p>We couldn't open your workspace. Please reload the page.</p>,
    ),
  );
