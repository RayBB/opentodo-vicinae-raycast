import { Action, ActionPanel, Color, Icon, LaunchProps, List, Toast, showHUD, showToast } from "./ui";
import { useEffect, useRef, useState } from "react";
import { Chip, ParseResult, Task, localNow, parseQuickAdd, quickAdd } from "./api";
import { CredentialEmptyView, ReadOnlyNotice, fatalProblem, useCredential } from "./credential";

const KIND: Record<string, { label: string; icon: Icon }> = {
  due: { label: "Due", icon: Icon.Calendar },
  deadline: { label: "Deadline", icon: Icon.Flag },
  evening: { label: "Evening", icon: Icon.Moon },
  daypart: { label: "Part of day", icon: Icon.Sun },
  energy: { label: "Energy", icon: Icon.Bolt },
  someday: { label: "Someday", icon: Icon.Hourglass },
  project: { label: "Project", icon: Icon.Folder },
  label: { label: "Label", icon: Icon.Tag },
  priority: { label: "Priority", icon: Icon.Flag },
  estimate: { label: "Estimate", icon: Icon.Stopwatch },
  recurrence: { label: "Repeats", icon: Icon.Repeat },
  reminder: { label: "Reminder", icon: Icon.Bell },
  link: { label: "Link", icon: Icon.Link },
};

const PRIORITY_COLOR: Record<number, Color> = { 1: Color.Red, 2: Color.Orange, 3: Color.Blue };

/** Due date the way the task list writes it: Today, Tomorrow, or the date itself. */
function dueText(task: Task): string | undefined {
  if (!task.due?.date) return undefined;
  const { today } = localNow();
  const tomorrow = localNow(new Date(Date.now() + 86_400_000)).today;
  const day = task.due.date === today ? "Today" : task.due.date === tomorrow ? "Tomorrow" : task.due.date;
  return task.due.time ? `${day} ${task.due.time}` : day;
}

function chipColor(chip: Chip, parsed: ParseResult): Color | undefined {
  if (chip.kind === "priority") return PRIORITY_COLOR[parsed.fields.priority as number];
  if (chip.kind === "due" || chip.kind === "deadline") return Color.Green;
  if (chip.kind === "unmatched") return Color.Orange;
  return undefined;
}

export default function Command(props: LaunchProps) {
  // Launched as a fallback command from the root search, the typed text arrives
  // as fallback text. Start with it so the preview shows right away.
  const [text, setText] = useState(props.fallbackText ?? "");
  const [parsed, setParsed] = useState<{ line: string; result: ParseResult } | null>(null);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Task[]>([]);
  const latest = useRef("");
  const { problem, recheck } = useCredential();
  const fatal = fatalProblem(problem);
  const adding = useRef(false);

  // Ask the server to read the line once typing pauses, like the app's quick add preview.
  useEffect(() => {
    const line = text.trim();
    latest.current = line;
    if (fatal || !line) {
      setParsed(null);
      setParsing(false);
      return;
    }
    setParsing(true);
    const timer = setTimeout(async () => {
      try {
        const result = await parseQuickAdd(line);
        if (latest.current !== line) return;
        setParsed({ line, result });
        setError(null);
      } catch (e) {
        if (latest.current !== line) return;
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (latest.current === line) setParsing(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [fatal, text]);

  async function add(keepOpen = false) {
    const line = text.trim();
    // One add at a time: keeping the window open makes a quick second press easy.
    if (!line || adding.current) return;
    adding.current = true;
    const toast = await showToast({ style: Toast.Style.Animated, title: "Adding task…" });
    try {
      const { task, skipped } = await quickAdd(line, parsed?.line === line ? parsed.result : undefined);
      if (keepOpen) {
        // Stay open for the next task and show what was just added.
        setAdded((tasks) => [task, ...tasks]);
        setText("");
        setError(null);
        toast.style = Toast.Style.Success;
        toast.title = `Added “${task.title}”`;
        if (skipped.length) toast.message = `Not set: ${skipped.join(", ")}`;
        return;
      }
      await toast.hide();
      const extra = skipped.length ? ` (not set: ${skipped.join(", ")})` : "";
      await showHUD(`Added “${task.title}”${extra}`, { clearRootSearch: true });
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = "Could not add task";
      toast.message = e instanceof Error ? e.message : String(e);
    } finally {
      adding.current = false;
    }
  }

  const line = text.trim();
  const current = parsed?.line === line ? parsed.result : undefined;
  const chips = current?.chips ?? [];
  const actions = (
    <ActionPanel>
      <Action title="Add Task" icon={Icon.Plus} onAction={() => add()} />
      <Action
        title="Add and Keep Open"
        icon={Icon.PlusCircle}
        shortcut={{ modifiers: ["cmd"], key: "enter" }}
        onAction={() => add(true)}
      />
    </ActionPanel>
  );

  // A wrong server address or a rejected token leaves nothing to add.
  if (fatal) return <CredentialEmptyView problem={fatal} onRetry={recheck} />;

  return (
    <List
      searchText={text}
      onSearchTextChange={setText}
      filtering={false}
      isLoading={parsing}
      navigationTitle="Quick Add Task"
      searchBarPlaceholder="Eat at 5pm #home @errands p2 every friday"
    >
      {!line && added.length === 0 ? (
        <List.EmptyView
          icon={Icon.Plus}
          title="Type a task"
          description="Dates (tomorrow 3pm, next fri, every monday), #project, @label, p1–p4, +30m. The parsed fields show here before you add it."
        />
      ) : null}
      {line ? (
        <>
          {problem?.kind === "read" ? <ReadOnlyNotice /> : null}
          <List.Section title="New task">
            <List.Item
              title={current?.title || line}
              icon={{ source: Icon.Plus, tintColor: Color.Blue }}
              accessories={chips.map((c) => ({
                tag: { value: c.text, color: chipColor(c, current as ParseResult) },
                icon: KIND[c.kind]?.icon,
              }))}
              actions={actions}
            />
          </List.Section>
          {error ? (
            <List.Section title="Preview">
              <List.Item
                title="Could not read the line"
                subtitle={error}
                icon={{ source: Icon.Info, tintColor: Color.Red }}
                actions={actions}
              />
            </List.Section>
          ) : chips.length > 0 ? (
            <List.Section title="Understood">
              {chips.map((c, i) => (
                <List.Item
                  key={`${c.kind}-${i}`}
                  title={c.text}
                  subtitle={
                    c.kind === "unmatched" ? "not a project, stays in the title" : (KIND[c.kind]?.label ?? c.kind)
                  }
                  icon={{ source: KIND[c.kind]?.icon ?? Icon.Info, tintColor: chipColor(c, current as ParseResult) }}
                  actions={actions}
                />
              ))}
            </List.Section>
          ) : current ? (
            <List.Section title="Understood">
              <List.Item
                title="No date, project or label found"
                subtitle="It goes to the Inbox"
                icon={Icon.Tray}
                actions={actions}
              />
            </List.Section>
          ) : null}
        </>
      ) : null}
      {added.length > 0 ? (
        <List.Section title="Added just now" subtitle={String(added.length)}>
          {added.map((task) => {
            const due = dueText(task);
            return (
              <List.Item
                key={task.id}
                title={task.title}
                icon={{ source: Icon.CheckCircle, tintColor: Color.Green }}
                accessories={due ? [{ text: { value: due }, icon: Icon.Calendar }] : []}
                actions={actions}
              />
            );
          })}
        </List.Section>
      ) : null}
    </List>
  );
}
