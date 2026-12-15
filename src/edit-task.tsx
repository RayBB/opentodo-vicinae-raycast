import { Action, ActionPanel, Form, Icon, Toast, nativeDatePicker, showToast, useNavigation } from "./ui";
import { useState } from "react";
import { Label, Project, Task, TaskPatch, localNow, updateTask } from "./api";
import { formatTypedDate, parseTypedDate } from "./dates";

const INBOX = "inbox";

/** "YYYY-MM-DD" as a local date for the date picker; OpenTodo dates are floating, never UTC. */
function toPickerDate(date: string | null | undefined): Date | null {
  const m = date ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null;
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/** The date field's value as "YYYY-MM-DD": a picked Date, or typed text. Undefined when typed text can't be read. */
function fromDateField(value: unknown): string | null | undefined {
  if (typeof value === "string") return parseTypedDate(value);
  return value instanceof Date && !Number.isNaN(value.getTime()) ? localNow(value).today : null;
}

const DATE_HINT = "Try 20 Dec, 2026-12-20, tomorrow or friday";

/** A date field: the launcher's picker where it works, a text field where it doesn't. */
function DateField(props: {
  id: string;
  title: string;
  date: string | null | undefined;
  error?: string;
  onChange: () => void;
}) {
  if (nativeDatePicker) {
    return (
      <Form.DatePicker
        id={props.id}
        title={props.title}
        type={Form.DatePicker.Type.Date}
        defaultValue={toPickerDate(props.date)}
        error={props.error}
        onChange={props.onChange}
      />
    );
  }
  return (
    <Form.TextField
      id={props.id}
      title={props.title}
      placeholder={`Optional. ${DATE_HINT}`}
      defaultValue={formatTypedDate(props.date)}
      error={props.error}
      onChange={props.onChange}
    />
  );
}

/** "15:00", "3pm", "3:30 pm" or "9" as "HH:MM"; undefined when it can't be read. */
function parseTime(text: string): string | undefined {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(text.trim());
  if (!m) return undefined;
  let hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  const ampm = m[3]?.toLowerCase();
  if (ampm) {
    if (hour < 1 || hour > 12) return undefined;
    hour = (hour % 12) + (ampm === "pm" ? 12 : 0);
  }
  if (hour > 23 || minute > 59) return undefined;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

interface Values {
  title: string;
  description: string;
  dueDate: Date | string | null;
  dueTime: string;
  deadline: Date | string | null;
  project: string;
  priority: string;
  labels: string[];
  recurrence: string;
}

/** Edit every everyday field of a task; only what changed is sent. */
export function EditTaskForm(props: {
  task: Task;
  projects: Project[];
  labels: Label[];
  onSaved: (task: Task) => void;
}) {
  const { task, projects, labels, onSaved } = props;
  const { pop } = useNavigation();
  const [titleError, setTitleError] = useState<string | undefined>();
  const [timeError, setTimeError] = useState<string | undefined>();
  const [repeatError, setRepeatError] = useState<string | undefined>();
  const [dueError, setDueError] = useState<string | undefined>();
  const [deadlineError, setDeadlineError] = useState<string | undefined>();

  async function submit(values: Values) {
    const title = values.title.trim();
    if (!title) {
      setTitleError("The title can't be empty");
      return false;
    }
    const timeText = values.dueTime.trim();
    const time = timeText ? parseTime(timeText) : undefined;
    if (timeText && !time) {
      setTimeError("Use a time like 15:00 or 3pm");
      return false;
    }
    const dueDate = fromDateField(values.dueDate);
    if (dueDate === undefined) {
      setDueError(DATE_HINT);
      return false;
    }
    const deadline = fromDateField(values.deadline);
    if (deadline === undefined) {
      setDeadlineError(DATE_HINT);
      return false;
    }
    if (time && !dueDate) {
      setTimeError("Pick a due date for the time");
      return false;
    }

    const recurrence = values.recurrence.trim();
    // OpenTodo's rules all start with "every"; say so here rather than show the server's error.
    if (recurrence && !/^every\b/i.test(recurrence)) {
      setRepeatError("Start with “every”, e.g. every monday or every 2 weeks");
      return false;
    }

    const patch: TaskPatch = {};
    if (title !== task.title) patch.title = title;
    // Only send the note when it changed, so notes kept in the rich-text document stay as they are.
    if (values.description !== (task.description ?? "")) patch.description = values.description;

    const dueChanged = dueDate !== (task.due?.date ?? null) || (time ?? null) !== (task.due?.time ?? null);
    if (dueChanged) {
      // A time zone only makes sense with a time; keep the task's own when it has one.
      patch.due = dueDate
        ? { date: dueDate, ...(time ? { time } : {}), ...(time && task.due?.tz ? { tz: task.due.tz } : {}) }
        : null;
      // A someday task that gets a date is no longer parked.
      if (dueDate && task.start === "someday") patch.start = null;
    }

    if (deadline !== (task.deadline ?? null)) patch.deadline = deadline;

    const projectId = values.project === INBOX ? null : values.project;
    if (projectId !== (task.project_id ?? null)) patch.project_id = projectId;

    const priority = Number(values.priority);
    if (priority !== (task.priority ?? 4)) patch.priority = priority;

    const before = [...(task.labels ?? [])].sort().join(",");
    if ([...values.labels].sort().join(",") !== before) patch.labels = values.labels;

    if (recurrence !== (task.recurrence ?? "")) patch.recurrence = recurrence || null;

    if (Object.keys(patch).length === 0) {
      pop();
      return;
    }

    const toast = await showToast({ style: Toast.Style.Animated, title: "Saving…" });
    try {
      const after = await updateTask(task.id, patch);
      onSaved(after);
      toast.style = Toast.Style.Success;
      toast.title = "Saved";
      pop();
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = "Could not save task";
      toast.message = e instanceof Error ? e.message : String(e);
      return false;
    }
  }

  return (
    <Form
      navigationTitle="Edit Task"
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save"
            icon={Icon.Check}
            onSubmit={(values: Form.Values) => submit(values as unknown as Values)}
          />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="title"
        title="Title"
        defaultValue={task.title}
        error={titleError}
        onChange={() => setTitleError(undefined)}
        autoFocus
      />
      <Form.TextArea
        id="description"
        title="Notes"
        placeholder="Markdown is fine"
        defaultValue={task.description ?? ""}
      />
      <Form.Separator />
      <DateField
        id="dueDate"
        title="Due Date"
        date={task.due?.date}
        error={dueError}
        onChange={() => setDueError(undefined)}
      />
      <Form.TextField
        id="dueTime"
        title="Due Time"
        placeholder="Optional, e.g. 15:00 or 3pm"
        defaultValue={task.due?.time ?? ""}
        error={timeError}
        onChange={() => setTimeError(undefined)}
      />
      <DateField
        id="deadline"
        title="Deadline"
        date={task.deadline}
        error={deadlineError}
        onChange={() => setDeadlineError(undefined)}
      />
      <Form.TextField
        id="recurrence"
        title="Repeat"
        placeholder="Optional, e.g. every monday"
        defaultValue={task.recurrence ?? ""}
        error={repeatError}
        onChange={() => setRepeatError(undefined)}
      />
      <Form.Separator />
      <Form.Dropdown id="project" title="Project" defaultValue={task.project_id ?? INBOX}>
        <Form.Dropdown.Item value={INBOX} title="Inbox" icon={Icon.Tray} />
        {projects.map((p) => (
          <Form.Dropdown.Item
            key={p.id}
            value={p.id}
            title={p.name}
            icon={{ source: Icon.Folder, tintColor: p.color }}
          />
        ))}
      </Form.Dropdown>
      <Form.Dropdown id="priority" title="Priority" defaultValue={String(task.priority ?? 4)}>
        <Form.Dropdown.Item value="1" title="P1 (highest)" icon={Icon.Flag} />
        <Form.Dropdown.Item value="2" title="P2" icon={Icon.Flag} />
        <Form.Dropdown.Item value="3" title="P3" icon={Icon.Flag} />
        <Form.Dropdown.Item value="4" title="P4 (none)" icon={Icon.Flag} />
      </Form.Dropdown>
      <Form.TagPicker id="labels" title="Labels" defaultValue={task.labels ?? []}>
        {labels.map((l) => (
          <Form.TagPicker.Item key={l.id} value={l.id} title={l.name} icon={{ source: Icon.Tag, tintColor: l.color }} />
        ))}
      </Form.TagPicker>
    </Form>
  );
}
