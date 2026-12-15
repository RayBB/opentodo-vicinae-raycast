import { Action, ActionPanel, Color, Icon, Keyboard, List, Toast, open, showToast, toastActions } from "./ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Label,
  Project,
  Task,
  completeTask,
  getTimeFormat,
  listLabels,
  listOpenTasks,
  listProjects,
  localNow,
  quickAdd,
  reopenTask,
  serverUrl,
  taskUrl,
} from "./api";
import { TimeFormat, formatDue } from "./dates";

// Priority 1 is the highest and 4 the default; 4 has no tag so most rows stay plain.
const PRIORITY: Record<number, { label: string; tooltip: string; color: Color }> = {
  1: { label: "P1", tooltip: "Priority 1 (highest)", color: Color.Red },
  2: { label: "P2", tooltip: "Priority 2", color: Color.Orange },
  3: { label: "P3", tooltip: "Priority 3", color: Color.Blue },
};

/** Earliest date first, so each date section reads in order; inside a day, time then highest priority. */
function compareTasks(a: Task, b: Task): number {
  const date = (a.due?.date ?? "9999-99-99").localeCompare(b.due?.date ?? "9999-99-99");
  if (date !== 0) return date;
  const time = (a.due?.time ?? "99:99").localeCompare(b.due?.time ?? "99:99");
  return time !== 0 ? time : (a.priority ?? 4) - (b.priority ?? 4);
}

export function TaskList(props: { projectId?: string; projectName?: string }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [timeFormat, setTimeFormat] = useState<TimeFormat>("system");
  const [labels, setLabels] = useState<Label[]>([]);
  const [filter, setFilter] = useState<string>(props.projectId ?? "all");
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [t, p, l, format] = await Promise.all([listOpenTasks(), listProjects(), listLabels(), getTimeFormat()]);
      setTasks(t);
      setProjects(p);
      setLabels(l);
      setTimeFormat(format);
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
  const labelById = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);
  const { today } = localNow();

  const visible = tasks
    .filter((t) => filter === "all" || (filter === "inbox" ? !t.project_id : t.project_id === filter))
    .sort(compareTasks);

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
        message:
          !after.completed_at && after.due?.date
            ? `Next: ${formatDue(after.due, today, timeFormat)?.label ?? after.due.date}`
            : undefined,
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

  const addAction = (
    <Action
      title={search.trim() ? `Add “${search.trim()}”` : "Add Task (Type It in the Search Bar)"}
      icon={Icon.Plus}
      shortcut={Keyboard.Shortcut.Common.New}
      onAction={addFromSearch}
    />
  );
  // `homeShortcut` is for panels with no task to open, where ⌘O falls back to the home page.
  const commonActions = (homeShortcut?: boolean) => (
    <>
      <Action title="Refresh" icon={Icon.ArrowClockwise} shortcut={Keyboard.Shortcut.Common.Refresh} onAction={load} />
      <Action
        title="Open OpenTodo"
        icon={Icon.Globe}
        shortcut={homeShortcut ? Keyboard.Shortcut.Common.Open : undefined}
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
            {commonActions(true)}
          </ActionPanel>
        }
      />
      {groups.map(([title, items]) =>
        items.length === 0 ? null : (
          <List.Section key={title} title={title} subtitle={String(items.length)}>
            {items.map((t) => {
              const pname = t.project_id ? projectName.get(t.project_id) : "Inbox";
              const due = formatDue(t.due, today, timeFormat);
              const deadline = t.deadline ? formatDue({ date: t.deadline }, today, timeFormat) : undefined;
              const priority = PRIORITY[t.priority ?? 4];
              const taskLabels = (t.labels ?? [])
                .map((id) => labelById.get(id))
                .filter((l): l is Label => l !== undefined);
              const accessories: List.Item.Accessory[] = [];
              if (priority)
                accessories.push({ tag: { value: priority.label, color: priority.color }, tooltip: priority.tooltip });
              if (t.recurrence) accessories.push({ icon: Icon.Repeat, tooltip: t.recurrence });
              if (pname && !props.projectId) accessories.push({ tag: pname });
              if (due)
                accessories.push({
                  text: { value: due.label, color: title === "Overdue" ? Color.Red : undefined },
                  icon: Icon.Calendar,
                  tooltip: due.tooltip,
                });
              if (t.deadline)
                accessories.push({
                  text: {
                    value: deadline?.label ?? t.deadline,
                    color: t.deadline <= today ? Color.Red : undefined,
                  },
                  icon: Icon.Flag,
                  tooltip: deadline?.tooltip.replace(/^Due/, "Deadline") ?? `Deadline ${t.deadline}`,
                });
              for (const l of taskLabels) accessories.push({ tag: { value: l.name, color: l.color || undefined } });
              return (
                <List.Item
                  key={t.id}
                  title={t.title}
                  subtitle={t.description?.split("\n")[0]}
                  keywords={[pname ?? "", t.description ?? "", ...taskLabels.map((l) => l.name)].filter(Boolean)}
                  icon={{
                    source: Icon.Circle,
                    tintColor: priority?.color ?? Color.SecondaryText,
                  }}
                  accessories={accessories}
                  actions={
                    <ActionPanel>
                      <Action title="Complete Task" icon={Icon.CheckCircle} onAction={() => complete(t)} />
                      <Action
                        title="Open Task in OpenTodo"
                        icon={Icon.Globe}
                        shortcut={Keyboard.Shortcut.Common.Open}
                        onAction={() => open(taskUrl(t.id))}
                      />
                      {addAction}
                      <Action.CopyToClipboard
                        title="Copy Title"
                        content={t.title}
                        shortcut={Keyboard.Shortcut.Common.Copy}
                      />
                      {commonActions()}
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
