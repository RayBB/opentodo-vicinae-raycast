import { getPreferenceValues } from "./ui";
import { TimeFormat, toTimeFormat } from "./dates";

interface Preferences {
  server: string;
  token: string;
}

export interface Due {
  date: string;
  time?: string;
  tz?: string;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  project_id?: string | null;
  parent_id?: string | null;
  priority?: number;
  due?: Due | null;
  start?: string | null;
  deadline?: string | null;
  recurrence?: string | null;
  estimate_minutes?: number | null;
  labels?: string[];
  completed_at?: number | null;
  deleted_at?: number | null;
}

export interface Project {
  id: string;
  name: string;
  color?: string;
  archived?: boolean;
  deleted_at?: number | null;
  parent_id?: string | null;
  position?: number;
}

/** A file or link on a task. Links carry `url`; files are served from the web app. */
export interface Attachment {
  id: string;
  name: string;
  url?: string | null;
  mime?: string;
}

export interface Label {
  id: string;
  name: string;
  color?: string;
  position?: number;
  created_at?: number;
  deleted_at?: number | null;
}

export interface Chip {
  kind: string;
  text: string;
  start: number;
  end: number;
}

export interface ParseResult {
  title: string;
  fields: Record<string, unknown>;
  chips: Chip[];
  unmatched: string[];
}

/** The credential GET /me reports for the current request; never contains the secret. */
export interface Credential {
  method: "session" | "token";
  scope: "full" | "read" | "agent" | "admin" | "app";
  token_id?: string;
  token_name?: string;
  writes_allowed?: boolean;
  writes_denied?: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function serverUrl(): string {
  return getPreferenceValues<Preferences>().server.trim().replace(/\/+$/, "");
}

/** A task's page in the web app: OpenTodo serves it at /task/<id>. */
export function taskUrl(id: string): string {
  return `${serverUrl()}/task/${id}`;
}

/** A project's page in the web app: OpenTodo serves it at /project/<id>. */
export function projectUrl(id: string): string {
  return `${serverUrl()}/project/${id}`;
}

/** What is wrong with the Server URL preference, or null when it looks usable. */
export function serverUrlProblem(): string | null {
  const raw = getPreferenceValues<Preferences>().server.trim();
  if (!raw) return "No server address is set. Enter your OpenTodo address, e.g. https://todo.example.com.";
  if (!/^https?:\/\//i.test(raw))
    return "The Server URL must start with http:// or https://, e.g. https://todo.example.com.";
  try {
    new URL(raw);
  } catch {
    return `“${raw}” is not a valid server address. It should look like https://todo.example.com.`;
  }
  return null;
}

/** Identifies the configured server and token, so checks that depend on them can be cached. */
export function credentialFingerprint(): string {
  const { server, token } = getPreferenceValues<Preferences>();
  return `${server.trim()}\n${token.trim()}`;
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  const problem = serverUrlProblem();
  if (problem) throw new ApiError(0, problem);
  const { token } = getPreferenceValues<Preferences>();
  const res = await fetch(`${serverUrl()}/api/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token.trim()}`,
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const err = (await res.json()) as { error?: { code?: string; message?: string } };
      if (err.error?.message) message = err.error.message;
      else if (err.error?.code) message = err.error.code;
    } catch {
      // body was not JSON
    }
    if (res.status === 401) message = "Token rejected: check the API Token preference";
    if (res.status === 403) message = `Not allowed (${message}): the token needs full scope`;
    throw new ApiError(res.status, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Local calendar date and wall-clock time, as the quick-add parser expects them. */
export function localNow(d = new Date()): { today: string; now: string } {
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    today: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    now: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

/** The account's time format, from GET /me; the system locale when it cannot be read. */
export async function getTimeFormat(): Promise<TimeFormat> {
  try {
    const me = await request<{ time_format?: string }>("GET", "/me");
    return toTimeFormat(me.time_format);
  } catch {
    return "system";
  }
}

export async function listOpenTasks(): Promise<Task[]> {
  const { tasks } = await request<{ tasks: Task[] }>("GET", "/tasks");
  return tasks.filter((t) => !t.completed_at && !t.deleted_at);
}

/** Ask the server which credential and scope the current request uses. */
export interface Account {
  /** Older servers (before credential introspection) send no auth object. */
  auth?: Credential;
  /** End-to-end encrypted: the API returns titles and notes as ciphertext this extension can't read. */
  encrypted: boolean;
}

export async function getAccount(): Promise<Account> {
  const me = await request<{ auth?: Credential; encryption?: { enabled?: boolean } }>("GET", "/me");
  return { auth: me.auth, encrypted: me.encryption?.enabled === true };
}

export async function getCredential(): Promise<Credential | undefined> {
  return (await getAccount()).auth;
}

export async function listProjects(): Promise<Project[]> {
  const { projects } = await request<{ projects: Project[] }>("GET", "/projects");
  return projects.filter((p) => !p.archived && !p.deleted_at).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

export async function listLabels(): Promise<Label[]> {
  const { labels } = await request<{ labels: Label[] }>("GET", "/labels");
  return labels.filter((l) => !l.deleted_at).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

export function createLabel(name: string): Promise<Label> {
  return request<Label>("POST", "/labels", { name });
}

export function completeTask(id: string): Promise<Task> {
  return request<Task>("PATCH", `/tasks/${encodeURIComponent(id)}`, { completed_at: Date.now() });
}

export function reopenTask(id: string): Promise<Task> {
  return request<Task>("PATCH", `/tasks/${encodeURIComponent(id)}`, { completed_at: null });
}

/** The task fields the extension edits; PATCH replaces the ones it is sent. */
export interface TaskPatch {
  title?: string;
  description?: string;
  due?: Due | null;
  project_id?: string | null;
  priority?: number;
  start?: string | null;
  /** Label ids; replaces the task's whole label list. */
  labels?: string[];
  /** "YYYY-MM-DD", or null to clear. */
  deadline?: string | null;
  /** A rule such as "every monday", or null to stop repeating. */
  recurrence?: string | null;
}

// OpenTodo adds the account's default reminder only when the client asks for it.
const DEFAULT_REMINDER = "?default_reminder=true";

export function updateTask(id: string, patch: TaskPatch): Promise<Task> {
  return request<Task>("PATCH", `/tasks/${encodeURIComponent(id)}${patch.due ? DEFAULT_REMINDER : ""}`, patch);
}

/** Change only the due date, keeping the time and zone the due already has. */
export function rescheduleTask(task: Task, date: string | null): Promise<Task> {
  const due = date
    ? { date, ...(task.due?.time ? { time: task.due.time } : {}), ...(task.due?.tz ? { tz: task.due.tz } : {}) }
    : null;
  const patch: TaskPatch = { due };
  // A parked (someday) task stays parked when it gets a due, so clear that too.
  if (date && task.start === "someday") patch.start = null;
  return updateTask(task.id, patch);
}

/** Soft delete: the task goes to the Trash in OpenTodo, from where it can be restored. */
export function deleteTask(id: string): Promise<void> {
  return request<void>("DELETE", `/tasks/${encodeURIComponent(id)}`);
}

export function parseQuickAdd(line: string): Promise<ParseResult> {
  const { today, now } = localNow();
  return request<ParseResult>("POST", "/quick-add/parse", { line, today, now });
}

// Fields from the parser that POST /tasks takes as they are.
const PASSTHROUGH = [
  "due",
  "deadline",
  "start",
  "evening",
  "day_part",
  "energy",
  "project_id",
  "priority",
  "estimate_minutes",
  "recurrence",
];

/** A reminder as the parser reads it: minutes from the due time, or a local date and time. */
interface ParsedReminder {
  kind: string;
  offset_minutes?: number;
  date?: string;
  time?: string;
}

function createReminder(taskId: string, { date, time, ...reminder }: ParsedReminder): Promise<unknown> {
  // POST /reminders wants the instant; without a zone, Date reads the string as local time.
  const at = reminder.kind === "absolute" ? { fire_at: new Date(`${date}T${time}`).getTime() } : {};
  return request("POST", "/reminders", { ...reminder, ...at, task_id: taskId });
}

export interface QuickAddOutcome {
  task: Task;
  skipped: string[];
}

/** Parse a quick-add line on the server and create the task it describes. */
export async function quickAdd(line: string, parsed?: ParseResult): Promise<QuickAddOutcome> {
  parsed ??= await parseQuickAdd(line);
  const f = parsed.fields ?? {};
  const body: Record<string, unknown> = { title: parsed.title || line };
  for (const key of PASSTHROUGH) if (f[key] !== undefined) body[key] = f[key];

  const skipped: string[] = [];
  const labels = (f.labels as { id?: string; name: string }[] | undefined) ?? [];
  // A label the account doesn't have yet is created first, like the app does.
  const labelIds: string[] = [];
  for (const l of labels) {
    if (l.id) labelIds.push(l.id);
    else {
      try {
        labelIds.push((await createLabel(l.name)).id);
      } catch {
        skipped.push(`new label @${l.name}`);
      }
    }
  }
  if (labelIds.length) body.labels = labelIds;
  if (f.spent_minutes) skipped.push("time spent");

  // A reminder typed in the line replaces the default one.
  const reminders = (f.reminders as ParsedReminder[] | undefined) ?? [];
  const query = body.due && !reminders.length ? DEFAULT_REMINDER : "";
  const task = await request<Task>("POST", `/tasks${query}`, body, { "Idempotency-Key": crypto.randomUUID() });

  for (const reminder of reminders) {
    try {
      await createReminder(task.id, reminder);
    } catch {
      skipped.push("reminder");
    }
  }

  const links = (f.links as string[] | undefined) ?? [];
  for (const url of links) {
    try {
      await request("POST", `/tasks/${encodeURIComponent(task.id)}/attachments`, { url });
    } catch {
      skipped.push(`link ${url}`);
    }
  }
  return { task, skipped };
}

/** The task's files and links, oldest first. Not part of GET /tasks, so fetched per task. */
export async function listAttachments(taskId: string): Promise<Attachment[]> {
  const r = await request<{ attachments?: Attachment[] }>("GET", `/tasks/${encodeURIComponent(taskId)}/attachments`);
  return r.attachments ?? [];
}
