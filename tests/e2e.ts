// End-to-end test of the OpenTodo API client (src/api.ts) against a real server.
// Run it with `npm run test:e2e`; see scripts/e2e.mjs for the settings it needs.
// Everything it creates lives in a temporary project and is deleted at the end.
import * as api from "../src/api";
const BASE = `${process.env.OT_SERVER}/api/v1`;
const H = { Authorization: `Bearer ${process.env.OT_TOKEN}`, "Content-Type": "application/json" };
const raw = async (m: string, p: string, b?: unknown) => {
  const r = await fetch(BASE + p, { method: m, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
};
let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, info?: unknown) => {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || info === undefined ? "" : "  -> " + JSON.stringify(info)}`);
};
const created = { tasks: [] as string[], labels: [] as string[], project: "" };
const suffix = Math.random().toString(36).slice(2, 6);

async function main() {
  // Setup: a project and an existing label to test against.
  const proj = await raw("POST", "/projects", { name: `ClaudeTest${suffix}` });
  created.project = proj.body?.id;
  check("setup: create project", proj.status === 201, proj);
  const existing = await api.createLabel(`claude-existing-${suffix}`);
  created.labels.push(existing.id);
  check("createLabel", !!existing.id, existing);

  check("getCredential scope full", (await api.getCredential())?.scope === "full");
  const account = await api.getAccount();
  check("getAccount reads encryption flag", typeof account.encrypted === "boolean", account);
  if (account.encrypted) throw new Error("This test needs an account without end-to-end encryption");
  const tf = await api.getTimeFormat();
  check("getTimeFormat", ["12h", "24h", "system"].includes(tf), tf);

  // Quick add with an existing label, a brand new label, project, date, priority.
  const line = `Claude e2e ${suffix} tomorrow 3pm #ClaudeTest${suffix} @claude-existing-${suffix} @claude-new-${suffix} p2`;
  const parsed = await api.parseQuickAdd(line);
  console.log(
    "      parse fields:",
    JSON.stringify(parsed.fields),
    "chips:",
    parsed.chips.map((c) => `${c.kind}:${c.text}`).join(", "),
    "title:",
    parsed.title,
  );
  const { task, skipped } = await api.quickAdd(line, parsed);
  created.tasks.push(task.id);
  const labels = await api.listLabels();
  const newLabel = labels.find((l) => l.name === `claude-new-${suffix}`);
  if (newLabel) created.labels.push(newLabel.id);
  check("quickAdd: title cleaned", task.title === `Claude e2e ${suffix}`, task.title);
  check("quickAdd: project set", task.project_id === created.project, task.project_id);
  check("quickAdd: priority 2", task.priority === 2, task.priority);
  check(
    "quickAdd: due tomorrow 15:00",
    task.due?.date === api.localNow(new Date(Date.now() + 86400000)).today && task.due?.time === "15:00",
    task.due,
  );
  check("quickAdd: existing label attached", (task.labels ?? []).includes(existing.id), task.labels);
  check(
    "quickAdd: new label created",
    !!newLabel,
    labels.map((l) => l.name),
  );
  check("quickAdd: new label attached", !!newLabel && (task.labels ?? []).includes(newLabel.id), task.labels);
  check("quickAdd: nothing skipped", skipped.length === 0, skipped);

  // Listing.
  const open = await api.listOpenTasks();
  check(
    "listOpenTasks includes it",
    open.some((t) => t.id === task.id),
  );
  check(
    "listProjects includes project",
    (await api.listProjects()).some((p) => p.id === created.project),
  );

  // Labels toggle (what the Labels submenu sends).
  let t = await api.updateTask(task.id, { labels: (task.labels ?? []).filter((id) => id !== existing.id) });
  check("labels: remove one", !(t.labels ?? []).includes(existing.id) && (t.labels ?? []).length === 1, t.labels);
  t = await api.updateTask(task.id, { labels: [...(t.labels ?? []), existing.id] });
  check("labels: add back", (t.labels ?? []).includes(existing.id), t.labels);

  // Reschedule keeps the time; remove date.
  const today = api.localNow().today;
  t = await api.rescheduleTask(t, today);
  check("reschedule today keeps 15:00", t.due?.date === today && t.due?.time === "15:00", t.due);
  t = await api.rescheduleTask(t, null);
  check("remove date", !t.due, t.due);

  // Priority, move, edit.
  t = await api.updateTask(task.id, { priority: 1 });
  check("set priority 1", t.priority === 1, t.priority);
  t = await api.updateTask(task.id, { project_id: null });
  check("move to Inbox", !t.project_id, t.project_id);
  t = await api.updateTask(task.id, { project_id: created.project });
  check("move back to project", t.project_id === created.project, t.project_id);
  t = await api.updateTask(task.id, { title: `Claude e2e ${suffix} edited`, description: "Some **notes**" });
  check("edit title and notes", t.title.endsWith("edited") && t.description === "Some **notes**", t);

  // What the Edit form sends: due with a time, deadline, repeat rule, and clearing them.
  const tomorrow = api.localNow(new Date(Date.now() + 86400000)).today;
  t = await api.updateTask(task.id, { due: { date: tomorrow, time: "09:30" } });
  check("edit: due date and time", t.due?.date === tomorrow && t.due?.time === "09:30", t.due);
  t = await api.updateTask(task.id, { deadline: tomorrow });
  check("edit: set deadline", t.deadline === tomorrow, t.deadline);
  t = await api.updateTask(task.id, { deadline: null });
  check("edit: clear deadline", !t.deadline, t.deadline);
  t = await api.updateTask(task.id, { recurrence: "Every Monday" });
  check("edit: set repeat (stored canonical)", t.recurrence === "every monday", t.recurrence);
  t = await api.updateTask(task.id, { recurrence: null });
  check("edit: stop repeating", !t.recurrence, t.recurrence);
  t = await api.updateTask(task.id, { labels: [] });
  check("edit: clear labels", (t.labels ?? []).length === 0, t.labels);
  const bad = await api.updateTask(task.id, { recurrence: "whenever I feel like it" }).then(
    () => "accepted",
    (e) => e.message,
  );
  console.log("      invalid repeat rule ->", bad);

  // Complete and undo.
  t = await api.completeTask(task.id);
  check("complete", !!t.completed_at, t.completed_at);
  check("completed task not listed", !(await api.listOpenTasks()).some((x) => x.id === task.id));
  t = await api.reopenTask(task.id);
  check("reopen (undo)", !t.completed_at, t.completed_at);

  // Recurring task: completing moves the date.
  const rec = await api.quickAdd(`Claude repeat ${suffix} every day #ClaudeTest${suffix}`);
  created.tasks.push(rec.task.id);
  check("quickAdd recurring has rule", !!rec.task.recurrence, rec.task);
  const before = rec.task.due?.date;
  const after = await api.completeTask(rec.task.id);
  check("recurring complete moves date, stays open", !after.completed_at && !!after.due && after.due.date !== before, {
    before,
    after: after.due,
    completed: after.completed_at,
  });

  // Link becomes an attachment.
  const link = await api.quickAdd(`Claude link ${suffix} https://example.com/page #ClaudeTest${suffix}`);
  created.tasks.push(link.task.id);
  const att = await raw("GET", `/tasks/${link.task.id}/attachments`);
  check("link attached", JSON.stringify(att.body).includes("example.com"), att);
  check("link removed from title", !link.task.title.includes("http"), link.task.title);
  const listed = await api.listAttachments(link.task.id);
  check(
    "listAttachments returns the link",
    listed.length === 1 && listed[0].url === "https://example.com/page",
    listed,
  );

  // Reminders: the account's default one on a due date, or the ones typed in the line.
  const remindersOf = async (id: string) =>
    ((await raw("GET", "/reminders")).body?.reminders ?? []).filter(
      (r: { task_id: string; deleted_at?: number | null }) => r.task_id === id && !r.deleted_at,
    );
  const add = async (rest: string) => {
    const r = await api.quickAdd(`Claude remind ${suffix} ${rest} #ClaudeTest${suffix}`);
    created.tasks.push(r.task.id);
    return r;
  };
  const timed = await add("tomorrow 2pm");
  let rem = await remindersOf(timed.task.id);
  check("quickAdd with a due time gets the default reminder", rem.length === 1, rem);
  await api.rescheduleTask(timed.task, api.localNow(new Date(Date.now() + 2 * 86400000)).today);
  const moved = await remindersOf(timed.task.id);
  check(
    "reschedule keeps one reminder and moves it a day",
    moved.length === 1 && moved[0].fire_at - rem[0]?.fire_at === 86400000,
    { rem, moved },
  );
  const undated = await add("");
  check("no due date, no reminder", (await remindersOf(undated.task.id)).length === 0);
  await api.updateTask(undated.task.id, { due: { date: tomorrow, time: "14:00" } });
  rem = await remindersOf(undated.task.id);
  check("giving a task a due date adds the default reminder", rem.length === 1, rem);
  const before30 = await add("tomorrow 2pm remind me 30 min before");
  rem = await remindersOf(before30.task.id);
  check(
    "typed relative reminder replaces the default",
    rem.length === 1 && rem[0].offset_minutes === -30 && before30.skipped.length === 0,
    { rem, skipped: before30.skipped },
  );
  const absolute = await add("remind me tomorrow at 9");
  rem = await remindersOf(absolute.task.id);
  check(
    "typed absolute reminder fires at local 9:00",
    rem.length === 1 && rem[0].fire_at === new Date(`${tomorrow}T09:00`).getTime(),
    rem,
  );

  // Subtask (parent_id) shows in list data.
  const sub = await raw("POST", "/tasks", {
    title: `Claude sub ${suffix}`,
    parent_id: task.id,
    project_id: created.project,
  });
  if (sub.body?.id) created.tasks.push(sub.body.id);
  check(
    "subtask listed with parent_id",
    (await api.listOpenTasks()).some((x) => x.id === sub.body?.id && x.parent_id === task.id),
    sub,
  );

  // Delete.
  await api.deleteTask(task.id);
  check("delete removes from list", !(await api.listOpenTasks()).some((x) => x.id === task.id));

  // Web links resolve (no auth needed for the app shell).
  const page = await fetch(api.taskUrl(task.id), { redirect: "manual" });
  check("task web page responds", page.status < 400, page.status);
}

async function cleanup() {
  for (const id of created.tasks) {
    await raw("DELETE", `/tasks/${id}`);
    await raw("DELETE", `/tasks/${id}/purge`);
  }
  for (const id of created.labels) await raw("DELETE", `/labels/${id}`);
  if (created.project) {
    await raw("DELETE", `/projects/${created.project}`);
    await raw("DELETE", `/projects/${created.project}/purge`);
  }
  const left = (await api.listOpenTasks()).filter((t) => t.title.includes(suffix));
  const leftLabels = (await api.listLabels()).filter((l) => l.name.includes(suffix));
  console.log(`cleanup: ${left.length} tasks and ${leftLabels.length} labels left with suffix ${suffix}`);
}

main()
  .catch((e) => {
    fail++;
    console.log("ERROR", e?.status ?? "", e?.message ?? e);
  })
  .finally(async () => {
    await cleanup().catch((e) => console.log("cleanup error", e?.message));
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exitCode = fail ? 1 : 0;
  });
