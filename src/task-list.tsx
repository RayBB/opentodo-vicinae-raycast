import { Action, ActionPanel, Color, Icon, Keyboard, List, Toast, open, showToast, toastActions } from "./ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Project,
  Task,
  completeTask,
  listOpenTasks,
  listProjects,
  localNow,
  quickAdd,
  reopenTask,
  serverUrl,
} from "./api";

const PRIORITY_COLOR: Record<number, Color> = { 1: Color.Red, 2: Color.Orange, 3: Color.Blue };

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

/** Put each subtask right after its parent when both are in the same section, at any depth. */
function nestByParent(items: Task[]): Task[] {
  const ids = new Set(items.map((t) => t.id));
  const children = new Map<string, Task[]>();
  const roots: Task[] = [];
  for (const t of items) {
    if (t.parent_id && ids.has(t.parent_id)) {
      const siblings = children.get(t.parent_id) ?? [];
      siblings.push(t);
      children.set(t.parent_id, siblings);
    } else {
      roots.push(t);
    }
  }
  const ordered: Task[] = [];
  const seen = new Set<string>();
  const visit = (t: Task) => {
    if (seen.has(t.id)) return;
    seen.add(t.id);
    ordered.push(t);
    for (const child of children.get(t.id) ?? []) visit(child);
  };
  for (const t of roots) visit(t);
  // The server refuses parent cycles, but never drop a row if one slips through.
  for (const t of items) visit(t);
  return ordered;
}

export function TaskList(props: {
  projectId?: string;
  projectName?: string;
  /** Show only the open subtasks of this task, instead of every open task. */
  subtasksOf?: Task;
}) {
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
  const taskTitles = useMemo(() => new Map(tasks.map((t) => [t.id, t.title])), [tasks]);
  const subtasks = useMemo(() => {
    const byParent = new Map<string, Task[]>();
    for (const t of tasks) {
      if (!t.parent_id) continue;
      const siblings = byParent.get(t.parent_id) ?? [];
      siblings.push(t);
      byParent.set(t.parent_id, siblings);
    }
    return byParent;
  }, [tasks]);
  const { today } = localNow();

  const visible = tasks
    .filter((t) =>
      props.subtasksOf
        ? t.parent_id === props.subtasksOf.id
        : filter === "all" || (filter === "inbox" ? !t.project_id : t.project_id === filter),
    )
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)));

  const groups: [string, Task[]][] = [
    ["Overdue", nestByParent(visible.filter((t) => t.due?.date && t.due.date < today))],
    ["Today", nestByParent(visible.filter((t) => t.due?.date === today))],
    ["Upcoming", nestByParent(visible.filter((t) => t.due?.date && t.due.date > today))],
    ["No date", nestByParent(visible.filter((t) => !t.due?.date))],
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

  const addAction = props.subtasksOf ? null : (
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
      navigationTitle={props.projectName ?? (props.subtasksOf ? `Subtasks of “${props.subtasksOf.title}”` : "My Tasks")}
      searchBarPlaceholder={props.subtasksOf ? "Search subtasks" : "Search tasks, or type a new one and press ⌘N"}
      searchText={search}
      onSearchTextChange={setSearch}
      filtering
      searchBarAccessory={
        props.projectId || props.subtasksOf ? undefined : (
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
        title={search.trim() ? "No matching tasks" : props.subtasksOf ? "No open subtasks" : "No open tasks"}
        description={search.trim() && !props.subtasksOf ? "Press ⌘N to add it as a new task" : undefined}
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
              const parent = !props.subtasksOf && t.parent_id ? taskTitles.get(t.parent_id) : undefined;
              const due = dueLabel(t, today);
              const accessories: List.Item.Accessory[] = [];
              if (t.recurrence) accessories.push({ icon: Icon.Repeat, tooltip: t.recurrence });
              if (pname && !props.projectId && !props.subtasksOf) accessories.push({ tag: pname });
              if (due)
                accessories.push({
                  text: { value: due, color: title === "Overdue" ? Color.Red : undefined },
                  icon: Icon.Calendar,
                });
              return (
                <List.Item
                  key={t.id}
                  title={t.title}
                  subtitle={parent ? `↳ ${parent}` : t.description?.split("\n")[0]}
                  keywords={[pname ?? "", t.description ?? "", parent ?? ""].filter(Boolean)}
                  icon={{
                    source: Icon.Circle,
                    tintColor: PRIORITY_COLOR[t.priority ?? 4] ?? Color.SecondaryText,
                  }}
                  accessories={accessories}
                  actions={
                    <ActionPanel>
                      <Action title="Complete Task" icon={Icon.CheckCircle} onAction={() => complete(t)} />
                      {(subtasks.get(t.id)?.length ?? 0) > 0 ? (
                        <Action.Push title="Show Subtasks" icon={Icon.Tree} target={<TaskList subtasksOf={t} />} />
                      ) : null}
                      {addAction}
                      <Action.CopyToClipboard
                        title="Copy Title"
                        content={t.title}
                        shortcut={Keyboard.Shortcut.Common.Copy}
                      />
                      {commonActions}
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
