import {
  Action,
  ActionPanel,
  Alert,
  Color,
  Form,
  Icon,
  Keyboard,
  List,
  Toast,
  open,
  showToast,
  toastActions,
  confirmAlert,
} from "./ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Project,
  Task,
  completeTask,
  deleteTask,
  listOpenTasks,
  listProjects,
  localNow,
  quickAdd,
  reopenTask,
  rescheduleTask,
  serverUrl,
  updateTask,
} from "./api";

const PRIORITY_COLOR: Record<number, Color> = { 1: Color.Red, 2: Color.Orange, 3: Color.Blue };

/** Local calendar date that many days from today; 0 is today. */
function addDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return localNow(d).today;
}

/** Days from today to the next Monday; a Monday counts as a full week away. */
function daysUntilNextMonday(): number {
  return (8 - new Date().getDay()) % 7 || 7;
}

const RESCHEDULE_SHORTCUT: Keyboard.Shortcut = { modifiers: ["cmd", "shift"], key: "d" };
const PRIORITY_SHORTCUT: Keyboard.Shortcut = { modifiers: ["cmd", "shift"], key: "p" };
const MOVE_SHORTCUT: Keyboard.Shortcut = { modifiers: ["cmd", "shift"], key: "m" };
const DELETE_SHORTCUT: Keyboard.Shortcut = { modifiers: ["cmd", "shift"], key: "delete" };

function EditTaskForm({ task, onSaved }: { task: Task; onSaved: (task: Task) => void }) {
  return (
    <Form
      navigationTitle="Edit Task"
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save"
            icon={Icon.Check}
            onSubmit={async (values: Form.Values) => {
              const title = String(values.title ?? "").trim();
              if (!title) {
                await showToast({ style: Toast.Style.Failure, title: "The title cannot be empty" });
                return false;
              }
              const toast = await showToast({ style: Toast.Style.Animated, title: "Saving…" });
              try {
                const description = String(values.description ?? "");
                const after = await updateTask(task.id, {
                  title,
                  // Only touch the note when it changed, so notes held in the rich-text document stay as they are.
                  ...(description !== (task.description ?? "") ? { description } : {}),
                });
                onSaved(after);
                await toast.hide();
              } catch (e) {
                toast.style = Toast.Style.Failure;
                toast.title = "Could not save task";
                toast.message = e instanceof Error ? e.message : String(e);
                return false;
              }
            }}
          />
        </ActionPanel>
      }
    >
      <Form.TextField id="title" title="Title" defaultValue={task.title} autoFocus />
      <Form.TextArea
        id="description"
        title="Description"
        placeholder="Markdown is fine"
        defaultValue={task.description ?? ""}
      />
    </Form>
  );
}

function dueLabel(t: Task, today: string): string | undefined {
  if (!t.due?.date) return undefined;
  const d = t.due.date;
  const tomorrow = localNow(new Date(Date.now() + 86_400_000)).today;
  const day = d === today ? "Today" : d === tomorrow ? "Tomorrow" : d;
  return t.due.time ? `${day} ${t.due.time}` : day;
}

function sortKey(t: Task): string {
  return `${t.due?.date ?? "9999-99-99"} ${t.due?.time ?? "99:99"} ${t.priority ?? 4}`;
}

export function TaskList(props: { projectId?: string; projectName?: string }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [filter, setFilter] = useState<string>(props.projectId ?? "all");
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [t, p] = await Promise.all([listOpenTasks(), listProjects()]);
      setTasks(t);
      setProjects(p);
    } catch (e) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Could not load tasks",
        message: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const projectName = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);
  const { today } = localNow();

  const visible = tasks
    .filter((t) => filter === "all" || (filter === "inbox" ? !t.project_id : t.project_id === filter))
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)));

  const groups: [string, Task[]][] = [
    ["Overdue", visible.filter((t) => t.due?.date && t.due.date < today)],
    ["Today", visible.filter((t) => t.due?.date === today)],
    ["Upcoming", visible.filter((t) => t.due?.date && t.due.date > today)],
    ["No date", visible.filter((t) => !t.due?.date)],
  ];

  async function complete(task: Task) {
    const toast = await showToast({ style: Toast.Style.Animated, title: "Completing…" });
    try {
      const after = await completeTask(task.id);
      if (!after.completed_at && after.due?.date) {
        // A recurring task stays open and moves to its next date.
        setTasks((ts) => ts.map((t) => (t.id === task.id ? after : t)));
      } else {
        setTasks((ts) => ts.filter((t) => t.id !== task.id));
      }
      await toast.hide();
      const done: Toast.Options = {
        style: Toast.Style.Success,
        title: `Completed “${task.title}”`,
        message: !after.completed_at && after.due?.date ? `Next: ${after.due.date}` : undefined,
      };
      // A finished one-off task can be reopened; a repeating one has already moved on.
      if (toastActions && after.completed_at) {
        Object.assign(done, {
          primaryAction: {
            title: "Undo",
            onAction: async () => {
              await reopenTask(task.id);
              await load();
            },
          },
        });
      }
      await showToast(done);
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = "Could not complete task";
      toast.message = e instanceof Error ? e.message : String(e);
    }
  }

  /** Apply a PATCH to one task and fold the server's answer into the list. */
  async function change(task: Task, apply: () => Promise<Task>, success: string) {
    const toast = await showToast({ style: Toast.Style.Animated, title: "Saving…" });
    try {
      const after = await apply();
      setTasks((ts) => ts.map((t) => (t.id === task.id ? after : t)));
      await toast.hide();
      await showToast({ style: Toast.Style.Success, title: success });
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = "Could not change task";
      toast.message = e instanceof Error ? e.message : String(e);
    }
  }

  function reschedule(task: Task, date: string | null) {
    return change(task, () => rescheduleTask(task, date), date ? `Due ${date}` : "Date removed");
  }

  function setPriority(task: Task, priority: number) {
    return change(task, () => updateTask(task.id, { priority }), `Priority P${priority}`);
  }

  function moveToProject(task: Task, id: string | null) {
    const name = id ? (projectName.get(id) ?? "project") : "Inbox";
    return change(task, () => updateTask(task.id, { project_id: id }), `Moved to ${name}`);
  }

  async function remove(task: Task) {
    const confirmed = await confirmAlert({
      title: `Delete “${task.title}”?`,
      message: "It moves to the Trash in OpenTodo, where you can restore it.",
      icon: Icon.Trash,
      primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
      dismissAction: { title: "Cancel", style: Alert.ActionStyle.Cancel },
    });
    if (!confirmed) return;
    const toast = await showToast({ style: Toast.Style.Animated, title: "Deleting…" });
    try {
      await deleteTask(task.id);
      setTasks((ts) => ts.filter((t) => t.id !== task.id));
      toast.style = Toast.Style.Success;
      toast.title = `Deleted “${task.title}”`;
      toast.message = "It is in the Trash";
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = "Could not delete task";
      toast.message = e instanceof Error ? e.message : String(e);
    }
  }

  async function addFromSearch() {
    const line = search.trim();
    if (!line) return;
    const toast = await showToast({ style: Toast.Style.Animated, title: "Adding task…" });
    try {
      const { task, skipped } = await quickAdd(line);
      toast.style = Toast.Style.Success;
      toast.title = `Added “${task.title}”`;
      if (skipped.length) toast.message = `Not set: ${skipped.join(", ")}`;
      setSearch("");
      await load();
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = "Could not add task";
      toast.message = e instanceof Error ? e.message : String(e);
    }
  }

  const addAction = (
    <Action
      title={search.trim() ? `Add “${search.trim()}”` : "Add Task (Type It in the Search Bar)"}
      icon={Icon.Plus}
      shortcut={Keyboard.Shortcut.Common.New}
      onAction={addFromSearch}
    />
  );
  const commonActions = (
    <>
      <Action title="Refresh" icon={Icon.ArrowClockwise} shortcut={Keyboard.Shortcut.Common.Refresh} onAction={load} />
      <Action
        title="Open OpenTodo"
        icon={Icon.Globe}
        shortcut={Keyboard.Shortcut.Common.Open}
        onAction={() => open(serverUrl())}
      />
    </>
  );

  return (
    <List
      isLoading={loading}
      navigationTitle={props.projectName ?? "My Tasks"}
      searchBarPlaceholder="Search tasks, or type a new one and press ⌘N"
      searchText={search}
      onSearchTextChange={setSearch}
      filtering
      searchBarAccessory={
        props.projectId ? undefined : (
          <List.Dropdown tooltip="Project" value={filter} onChange={setFilter}>
            <List.Dropdown.Item title="All tasks" value="all" icon={Icon.BulletPoints} />
            <List.Dropdown.Item title="Inbox" value="inbox" icon={Icon.Tray} />
            <List.Dropdown.Section title="Projects">
              {projects.map((p) => (
                <List.Dropdown.Item key={p.id} title={p.name} value={p.id} icon={Icon.Folder} />
              ))}
            </List.Dropdown.Section>
          </List.Dropdown>
        )
      }
    >
      <List.EmptyView
        title={search.trim() ? "No matching tasks" : "No open tasks"}
        description={search.trim() ? "Press ⌘N to add it as a new task" : undefined}
        icon={Icon.CheckCircle}
        actions={
          <ActionPanel>
            {addAction}
            {commonActions}
          </ActionPanel>
        }
      />
      {groups.map(([title, items]) =>
        items.length === 0 ? null : (
          <List.Section key={title} title={title} subtitle={String(items.length)}>
            {items.map((t) => {
              const pname = t.project_id ? projectName.get(t.project_id) : "Inbox";
              const due = dueLabel(t, today);
              const accessories: List.Item.Accessory[] = [];
              if (t.recurrence) accessories.push({ icon: Icon.Repeat, tooltip: t.recurrence });
              if (pname && !props.projectId) accessories.push({ tag: pname });
              if (due)
                accessories.push({
                  text: { value: due, color: title === "Overdue" ? Color.Red : undefined },
                  icon: Icon.Calendar,
                });
              return (
                <List.Item
                  key={t.id}
                  title={t.title}
                  subtitle={t.description?.split("\n")[0]}
                  keywords={[pname ?? "", t.description ?? ""].filter(Boolean)}
                  icon={{
                    source: Icon.Circle,
                    tintColor: PRIORITY_COLOR[t.priority ?? 4] ?? Color.SecondaryText,
                  }}
                  accessories={accessories}
                  actions={
                    <ActionPanel>
                      <Action title="Complete Task" icon={Icon.CheckCircle} onAction={() => complete(t)} />
                      {/* Vicinae's Action.PickDate renders nothing, so there is no free date picker here. */}
                      <ActionPanel.Submenu title="Reschedule" icon={Icon.Calendar} shortcut={RESCHEDULE_SHORTCUT}>
                        <Action title="Today" onAction={() => reschedule(t, addDays(0))} />
                        <Action title="Tomorrow" onAction={() => reschedule(t, addDays(1))} />
                        <Action
                          title="Next Week (Monday)"
                          onAction={() => reschedule(t, addDays(daysUntilNextMonday()))}
                        />
                        {t.due?.date ? (
                          <Action title="Remove Date" icon={Icon.XMarkCircle} onAction={() => reschedule(t, null)} />
                        ) : null}
                      </ActionPanel.Submenu>
                      <ActionPanel.Submenu title="Set Priority" icon={Icon.Flag} shortcut={PRIORITY_SHORTCUT}>
                        {[1, 2, 3, 4].map((p) => (
                          <Action
                            key={p}
                            title={`P${p}${(t.priority ?? 4) === p ? " (current)" : ""}`}
                            icon={{ source: Icon.Flag, tintColor: PRIORITY_COLOR[p] ?? Color.SecondaryText }}
                            onAction={() => setPriority(t, p)}
                          />
                        ))}
                      </ActionPanel.Submenu>
                      <ActionPanel.Submenu title="Move to Project" icon={Icon.Folder} shortcut={MOVE_SHORTCUT}>
                        <Action
                          title={`Inbox${!t.project_id ? " (current)" : ""}`}
                          icon={Icon.Tray}
                          onAction={() => moveToProject(t, null)}
                        />
                        {projects.map((p) => (
                          <Action
                            key={p.id}
                            title={`${p.name}${t.project_id === p.id ? " (current)" : ""}`}
                            icon={{ source: Icon.Folder, tintColor: p.color }}
                            onAction={() => moveToProject(t, p.id)}
                          />
                        ))}
                      </ActionPanel.Submenu>
                      <Action.Push
                        title="Edit Title and Notes"
                        icon={Icon.Pencil}
                        shortcut={Keyboard.Shortcut.Common.Edit}
                        target={
                          <EditTaskForm
                            task={t}
                            onSaved={(after) => setTasks((ts) => ts.map((x) => (x.id === after.id ? after : x)))}
                          />
                        }
                      />
                      {addAction}
                      <Action.CopyToClipboard
                        title="Copy Title"
                        content={t.title}
                        shortcut={Keyboard.Shortcut.Common.Copy}
                      />
                      {commonActions}
                      <Action
                        title="Delete Task"
                        icon={Icon.Trash}
                        style={Action.Style.Destructive}
                        shortcut={DELETE_SHORTCUT}
                        onAction={() => remove(t)}
                      />
                    </ActionPanel>
                  }
                />
              );
            })}
          </List.Section>
        ),
      )}
    </List>
  );
}
