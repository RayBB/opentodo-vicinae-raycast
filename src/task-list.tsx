import {
  Action,
  ActionPanel,
  Alert,
  Color,
  Icon,
  Keyboard,
  List,
  LocalStorage,
  Toast,
  open,
  showToast,
  toastActions,
  confirmAlert,
} from "./ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Attachment,
  Label,
  Project,
  Task,
  completeTask,
  getTimeFormat,
  listAttachments,
  listLabels,
  deleteTask,
  listOpenTasks,
  listProjects,
  localNow,
  quickAdd,
  reopenTask,
  rescheduleTask,
  serverUrl,
  taskUrl,
  updateTask,
} from "./api";
import { TimeFormat, formatDue, plainFirstLine } from "./dates";
import { EditTaskForm } from "./edit-task";
import { readCache, updateCachedTasks, writeCache } from "./cache";
import { CredentialEmptyView, ReadOnlyNotice, fatalProblem, useCredential } from "./credential";

// Priority 1 is the highest and 4 the default; 4 has no tag so most rows stay plain.
const PRIORITY: Record<number, { label: string; tooltip: string; color: Color }> = {
  1: { label: "P1", tooltip: "Priority 1 (highest)", color: Color.Red },
  2: { label: "P2", tooltip: "Priority 2", color: Color.Orange },
  3: { label: "P3", tooltip: "Priority 3", color: Color.Blue },
};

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
const LABELS_SHORTCUT: Keyboard.Shortcut = { modifiers: ["cmd", "shift"], key: "l" };
const DELETE_SHORTCUT: Keyboard.Shortcut = { modifiers: ["cmd", "shift"], key: "delete" };
const OPEN_LINK_SHORTCUT: Keyboard.Shortcut = { modifiers: ["cmd", "shift"], key: "o" };

function linkHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

const DETAILS_KEY = "showTaskDetails";
const DETAILS_SHORTCUT: Keyboard.Shortcut = { key: "d", modifiers: ["cmd"] };

/** Earliest date first, so each date section reads in order; inside a day, time then highest priority. */
function compareTasks(a: Task, b: Task): number {
  const date = (a.due?.date ?? "9999-99-99").localeCompare(b.due?.date ?? "9999-99-99");
  if (date !== 0) return date;
  const time = (a.due?.time ?? "99:99").localeCompare(b.due?.time ?? "99:99");
  return time !== 0 ? time : (a.priority ?? 4) - (b.priority ?? 4);
}

function estimateLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** The side panel: the notes as markdown, then the task's scheduling, priority and labels. */
function TaskDetail(props: {
  task: Task;
  projectName?: string;
  labels: Label[];
  today: string;
  timeFormat: TimeFormat;
  attachments?: Attachment[];
}) {
  const { task: t, projectName, labels, today, timeFormat } = props;
  const links = (props.attachments ?? []).filter((a) => a.url);
  const files = (props.attachments ?? []).filter((a) => !a.url);
  const due = formatDue(t.due, today, timeFormat);
  const deadline = t.deadline ? formatDue({ date: t.deadline }, today, timeFormat) : undefined;
  const priority = PRIORITY[t.priority ?? 4];

  const rows: { title: string; text: string | { color: Color; value: string }; icon: Icon }[] = [];
  if (projectName) rows.push({ title: "Project", text: projectName, icon: Icon.Folder });
  if (due)
    rows.push({
      title: "Due",
      text: t.due!.date < today ? { color: Color.Red, value: due.label } : due.label,
      icon: Icon.Calendar,
    });
  if (t.deadline && deadline)
    rows.push({
      title: "Deadline",
      text: t.deadline <= today ? { color: Color.Red, value: deadline.label } : deadline.label,
      icon: Icon.Flag,
    });
  if (priority)
    rows.push({ title: "Priority", text: { color: priority.color, value: priority.tooltip }, icon: Icon.BarChart });
  if (t.recurrence) rows.push({ title: "Repeats", text: t.recurrence, icon: Icon.Repeat });
  if (t.estimate_minutes) rows.push({ title: "Estimate", text: estimateLabel(t.estimate_minutes), icon: Icon.Clock });

  return (
    <List.Item.Detail
      markdown={[`# ${t.title}`, t.description?.trim()].filter(Boolean).join("\n\n")}
      metadata={
        rows.length || labels.length || links.length || files.length ? (
          <List.Item.Detail.Metadata>
            {rows.map((row) => (
              <List.Item.Detail.Metadata.Label key={row.title} title={row.title} text={row.text} icon={row.icon} />
            ))}
            {labels.length ? (
              <List.Item.Detail.Metadata.TagList title="Labels">
                {labels.map((l) => (
                  <List.Item.Detail.Metadata.TagList.Item key={l.id} text={l.name} color={l.color || undefined} />
                ))}
              </List.Item.Detail.Metadata.TagList>
            ) : null}
            {links.map((a, i) => (
              <List.Item.Detail.Metadata.Link
                key={a.id}
                title={i === 0 ? (links.length > 1 ? "Links" : "Link") : ""}
                text={linkHost(a.url!)}
                target={a.url!}
              />
            ))}
            {files.map((a, i) => (
              <List.Item.Detail.Metadata.Label
                key={a.id}
                title={i === 0 ? (files.length > 1 ? "Files" : "File") : ""}
                text={a.name}
                icon={Icon.Paperclip}
              />
            ))}
          </List.Item.Detail.Metadata>
        ) : undefined
      }
    />
  );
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
  // Draw the lists saved on disk at once; the fetch below replaces them.
  const [cached] = useState(readCache);
  const [tasks, setTasks] = useState<Task[]>(cached?.tasks ?? []);
  const [projects, setProjects] = useState<Project[]>(cached?.projects ?? []);
  const [timeFormat, setTimeFormat] = useState<TimeFormat>(cached?.timeFormat ?? "system");
  const [labels, setLabels] = useState<Label[]>(cached?.labels ?? []);
  const [filter, setFilter] = useState<string>(props.projectId ?? "all");
  const [loading, setLoading] = useState(true);
  // Files and links per task id, fetched when a task is first selected.
  const [attachments, setAttachments] = useState<Record<string, Attachment[]>>({});
  const requested = useRef(new Set<string>());
  const loadAttachments = useCallback((taskId: string | null | undefined) => {
    if (!taskId || requested.current.has(taskId)) return;
    requested.current.add(taskId);
    listAttachments(taskId)
      .then((list) => setAttachments((prev) => ({ ...prev, [taskId]: list })))
      // Leave it unrequested so the next selection tries again.
      .catch(() => requested.current.delete(taskId));
  }, []);
  const [search, setSearch] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const { problem, recheck } = useCredential();
  const fatal = fatalProblem(problem);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [t, p, l, format] = await Promise.all([listOpenTasks(), listProjects(), listLabels(), getTimeFormat()]);
      setTasks(t);
      setProjects(p);
      setLabels(l);
      setTimeFormat(format);
      writeCache({ tasks: t, projects: p, labels: l, timeFormat: format });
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
    if (fatal) return;
    load();
  }, [fatal, load]);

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
  const labelById = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);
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
    .sort(compareTasks);

  const groups: [string, Task[]][] = [
    ["Overdue", nestByParent(visible.filter((t) => t.due?.date && t.due.date < today))],
    ["Today", nestByParent(visible.filter((t) => t.due?.date === today))],
    ["Upcoming", nestByParent(visible.filter((t) => t.due?.date && t.due.date > today))],
    ["No date", nestByParent(visible.filter((t) => !t.due?.date))],
  ];

  /** Change the list on screen and the saved one together, so a reopen shows the same. */
  function changeTasks(change: (tasks: Task[]) => Task[]): void {
    setTasks(change);
    updateCachedTasks(change);
  }

  async function complete(task: Task) {
    const toast = await showToast({ style: Toast.Style.Animated, title: "Completing…" });
    try {
      const after = await completeTask(task.id);
      if (!after.completed_at && after.due?.date) {
        // A recurring task stays open and moves to its next date.
        changeTasks((ts) => ts.map((t) => (t.id === task.id ? after : t)));
      } else {
        changeTasks((ts) => ts.filter((t) => t.id !== task.id));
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

  /** Apply a PATCH to one task and fold the server's answer into the list. */
  async function change(task: Task, apply: () => Promise<Task>, success: string) {
    const toast = await showToast({ style: Toast.Style.Animated, title: "Saving…" });
    try {
      const after = await apply();
      changeTasks((ts) => ts.map((t) => (t.id === task.id ? after : t)));
      await toast.hide();
      await showToast({ style: Toast.Style.Success, title: success });
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = "Could not change task";
      toast.message = e instanceof Error ? e.message : String(e);
    }
  }

  function reschedule(task: Task, date: string | null) {
    return change(
      task,
      () => rescheduleTask(task, date),
      date ? `Due ${formatDue({ date }, today, timeFormat)?.label ?? date}` : "Date removed",
    );
  }

  function setPriority(task: Task, priority: number) {
    return change(task, () => updateTask(task.id, { priority }), `Priority P${priority}`);
  }

  function toggleLabel(task: Task, label: Label) {
    const current = task.labels ?? [];
    const on = current.includes(label.id);
    const next = on ? current.filter((id) => id !== label.id) : [...current, label.id];
    return change(
      task,
      () => updateTask(task.id, { labels: next }),
      on ? `Removed @${label.name}` : `Added @${label.name}`,
    );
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
      changeTasks((ts) => ts.filter((t) => t.id !== task.id));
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

  const addAction = props.subtasksOf ? null : (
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

  // Nothing can be listed while the server address is wrong or the token is rejected.
  if (fatal) return <CredentialEmptyView problem={fatal} onRetry={recheck} />;

  return (
    <List
      isLoading={loading}
      isShowingDetail={showDetails}
      onSelectionChange={loadAttachments}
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
            {commonActions(true)}
          </ActionPanel>
        }
      />
      {problem?.kind === "read" && visible.length > 0 ? <ReadOnlyNotice /> : null}
      {groups.map(([title, items]) =>
        items.length === 0 ? null : (
          <List.Section key={title} title={title} subtitle={String(items.length)}>
            {items.map((t) => {
              const pname = t.project_id ? projectName.get(t.project_id) : "Inbox";
              const parent = !props.subtasksOf && t.parent_id ? taskTitles.get(t.parent_id) : undefined;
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
              if (pname && !props.projectId && !props.subtasksOf) accessories.push({ tag: pname });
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
                  id={t.id}
                  title={t.title}
                  subtitle={showDetails ? undefined : parent ? `↳ ${parent}` : plainFirstLine(t.description)}
                  keywords={[pname ?? "", t.description ?? "", parent ?? "", ...taskLabels.map((l) => l.name)].filter(
                    Boolean,
                  )}
                  icon={{
                    source: Icon.Circle,
                    tintColor: priority?.color ?? Color.SecondaryText,
                  }}
                  accessories={showDetails ? [] : accessories}
                  detail={
                    showDetails ? (
                      <TaskDetail
                        task={t}
                        projectName={pname}
                        labels={taskLabels}
                        today={today}
                        timeFormat={timeFormat}
                        attachments={attachments[t.id]}
                      />
                    ) : undefined
                  }
                  actions={
                    <ActionPanel>
                      <Action title="Complete Task" icon={Icon.CheckCircle} onAction={() => complete(t)} />
                      <Action
                        // Second in the panel: ⇧↵ in Vicinae, ⌘↵ in Raycast.
                        title="Open Task in OpenTodo"
                        icon={Icon.Globe}
                        onAction={() => open(taskUrl(t.id))}
                      />
                      {(attachments[t.id] ?? [])
                        .filter((a) => a.url)
                        .map((a, i) => (
                          <Action.OpenInBrowser
                            key={a.id}
                            title={`Open ${linkHost(a.url!)}`}
                            icon={Icon.Link}
                            url={a.url!}
                            shortcut={i === 0 ? OPEN_LINK_SHORTCUT : undefined}
                          />
                        ))}
                      {detailsAction}
                      {(subtasks.get(t.id)?.length ?? 0) > 0 ? (
                        <Action.Push title="Show Subtasks" icon={Icon.Tree} target={<TaskList subtasksOf={t} />} />
                      ) : null}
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
                            icon={{ source: Icon.Flag, tintColor: PRIORITY[p]?.color ?? Color.SecondaryText }}
                            onAction={() => setPriority(t, p)}
                          />
                        ))}
                      </ActionPanel.Submenu>
                      {labels.length > 0 ? (
                        <ActionPanel.Submenu title="Labels" icon={Icon.Tag} shortcut={LABELS_SHORTCUT}>
                          {labels.map((l) => {
                            const on = (t.labels ?? []).includes(l.id);
                            return (
                              <Action
                                key={l.id}
                                title={on ? `${l.name} ✓` : l.name}
                                icon={{ source: on ? Icon.CheckCircle : Icon.Circle, tintColor: l.color || undefined }}
                                onAction={() => toggleLabel(t, l)}
                              />
                            );
                          })}
                        </ActionPanel.Submenu>
                      ) : null}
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
                        title="Edit Task"
                        icon={Icon.Pencil}
                        shortcut={Keyboard.Shortcut.Common.Edit}
                        target={
                          <EditTaskForm
                            task={t}
                            projects={projects}
                            labels={labels}
                            onSaved={(after) => changeTasks((ts) => ts.map((x) => (x.id === after.id ? after : x)))}
                          />
                        }
                      />
                      {addAction}
                      <Action.CopyToClipboard
                        title="Copy Title"
                        content={t.title}
                        shortcut={Keyboard.Shortcut.Common.Copy}
                      />
                      {commonActions()}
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
