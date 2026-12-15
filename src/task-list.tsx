import {
  Action,
  ActionPanel,
  Color,
  Icon,
  Keyboard,
  List,
  LocalStorage,
  Toast,
  open,
  showToast,
  toastActions,
} from "./ui";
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
const PRIORITY_TEXT: Record<number, string> = { 1: "High", 2: "Medium", 3: "Low" };

const DETAILS_KEY = "showTaskDetails";
const DETAILS_SHORTCUT: Keyboard.Shortcut = { key: "d", modifiers: ["cmd"] };

function dayLabel(date: string, today: string): string {
  const tomorrow = localNow(new Date(Date.now() + 86_400_000)).today;
  return date === today ? "Today" : date === tomorrow ? "Tomorrow" : date;
}

function dueLabel(t: Task, today: string): string | undefined {
  if (!t.due?.date) return undefined;
  const day = dayLabel(t.due.date, today);
  return t.due.time ? `${day} ${t.due.time}` : day;
}

function estimateLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** The side panel: the notes as markdown, then the task's scheduling and priority. */
function TaskDetail(props: { task: Task; projectName?: string; today: string }) {
  const { task: t, projectName, today } = props;
  const overdue = !!t.due?.date && t.due.date < today;
  const due = dueLabel(t, today);

  const rows: { title: string; text: string | { color: Color; value: string }; icon: Icon }[] = [];
  if (projectName) rows.push({ title: "Project", text: projectName, icon: Icon.Folder });
  if (due)
    rows.push({
      title: "Due",
      text: overdue ? { color: Color.Red, value: due } : due,
      icon: Icon.Calendar,
    });
  if (t.deadline)
    rows.push({
      title: "Deadline",
      text: t.deadline < today ? { color: Color.Red, value: t.deadline } : t.deadline,
      icon: Icon.Flag,
    });
  if (t.priority && t.priority < 4)
    rows.push({
      title: "Priority",
      text: { color: PRIORITY_COLOR[t.priority] ?? Color.SecondaryText, value: PRIORITY_TEXT[t.priority] },
      icon: Icon.BarChart,
    });
  if (t.recurrence) rows.push({ title: "Repeats", text: t.recurrence, icon: Icon.Repeat });
  if (t.estimate_minutes) rows.push({ title: "Estimate", text: estimateLabel(t.estimate_minutes), icon: Icon.Clock });

  return (
    <List.Item.Detail
      markdown={[`# ${t.title}`, t.description?.trim()].filter(Boolean).join("\n\n")}
      metadata={
        rows.length ? (
          <List.Item.Detail.Metadata>
            {rows.map((row) => (
              <List.Item.Detail.Metadata.Label key={row.title} title={row.title} text={row.text} icon={row.icon} />
            ))}
          </List.Item.Detail.Metadata>
        ) : undefined
      }
    />
  );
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
  const [showDetails, setShowDetails] = useState(false);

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

  useEffect(() => {
    LocalStorage.getItem<boolean>(DETAILS_KEY).then((saved) => {
      if (typeof saved === "boolean") setShowDetails(saved);
    });
  }, []);

  function toggleDetails() {
    const next = !showDetails;
    setShowDetails(next);
    LocalStorage.setItem(DETAILS_KEY, next);
  }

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
  const detailsAction = (
    <Action
      title={showDetails ? "Hide Details" : "Show Details"}
      icon={showDetails ? Icon.EyeDisabled : Icon.Eye}
      shortcut={DETAILS_SHORTCUT}
      onAction={toggleDetails}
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
      isShowingDetail={showDetails}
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
                  subtitle={showDetails ? undefined : t.description?.split("\n")[0]}
                  keywords={[pname ?? "", t.description ?? ""].filter(Boolean)}
                  icon={{
                    source: Icon.Circle,
                    tintColor: PRIORITY_COLOR[t.priority ?? 4] ?? Color.SecondaryText,
                  }}
                  accessories={showDetails ? [] : accessories}
                  detail={showDetails ? <TaskDetail task={t} projectName={pname} today={today} /> : undefined}
                  actions={
                    <ActionPanel>
                      <Action title="Complete Task" icon={Icon.CheckCircle} onAction={() => complete(t)} />
                      {detailsAction}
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
