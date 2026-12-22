export type Task = {
  title: string;
  owner: string;
  due: string;
  priority: string;
  project: string;
  question: string;
  needs: string[];
};
export type Entry = {
  id: string;
  task: Task;
  done: boolean;
  sources: { note: string; quote: string }[];
  history: string[];
};
export const empty: Task = {
  title: "",
  owner: "",
  due: "",
  priority: "Medium",
  project: "",
  question: "",
  needs: [],
};
export const missing = (t: Task) => !t.owner || !t.due || !!t.question;
export const blockers = (all: Entry[], e: Entry) =>
  all.filter((x) => !x.done && e.task.needs.includes(x.id));
export function matches(all: Entry[], t: Task) {
  const words = (v: string) =>
    new Set(
      v
        .toLowerCase()
        .match(/[\p{L}\d]+/gu)
        ?.filter((w) => !["the", "a", "to", "for"].includes(w)),
    );
  const a = words(t.title);
  return all
    .filter((e) => {
      const b = words(e.task.title);
      return (
        ([...a].filter((w) => b.has(w)).length * 2) / (a.size + b.size) >= 0.66
      );
    })
    .map((e) => ({
      e,
      reason: [
        e.done ? "Already completed" : "Possible duplicate",
        e.task.owner !== t.owner ? "Owner differs" : "",
        e.task.due !== t.due ? "Deadline differs" : "",
        e.task.project !== t.project ? "Project differs" : "",
      ]
        .filter(Boolean)
        .join(" · "),
    }));
}
export function focus(all: Entry[], today: string) {
  return all
    .filter((e) => !e.done && !blockers(all, e).length)
    .map((e) => {
      const t = e.task,
        n = all.filter((x) => !x.done && x.task.needs.includes(e.id)).length;
      const days = t.due
        ? (Date.parse(t.due) - Date.parse(today)) / 86400000
        : Infinity;
      const score =
        (days < 0
          ? 100
          : days === 0
            ? 75
            : days <= 3
              ? 40
              : days <= 7
                ? 15
                : 0) +
        Math.min(n, 3) * 20 +
        (t.priority === "High" ? 30 : t.priority === "Medium" ? 10 : 0);
      const reason = [
        days < 0
          ? "Overdue"
          : days === 0
            ? "Due today"
            : days === 1
              ? "Due tomorrow"
              : days <= 7
                ? "Due this week"
                : "",
        n ? "Unblocks " + n : "",
        t.priority + " priority",
      ]
        .filter(Boolean)
        .join(" · ");
      return { e, score, reason };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}
