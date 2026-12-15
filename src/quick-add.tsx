import { Action, ActionPanel, Color, Icon, LaunchProps, List, Toast, showHUD, showToast } from "./ui";
import { useEffect, useRef, useState } from "react";
import {
  Chip,
  Label,
  ParseResult,
  Project,
  Task,
  listLabels,
  listProjects,
  localNow,
  parseQuickAdd,
  quickAdd,
} from "./api";
import { formatDue } from "./dates";
import { readCache } from "./cache";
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

/** Due date the way the task list writes it: "Today 5:00 PM", "Wed", "Wed 17 Dec". */
function dueText(task: Task): string | undefined {
  return formatDue(task.due, localNow().today)?.label;
}

function chipColor(chip: Chip, parsed: ParseResult): Color | undefined {
  if (chip.kind === "priority") return PRIORITY_COLOR[parsed.fields.priority as number];
  if (chip.kind === "due" || chip.kind === "deadline") return Color.Green;
  if (chip.kind === "unmatched") return Color.Orange;
  return undefined;
}

/** How many projects or labels to offer at once, the same limit OpenTodo uses. */
const SUGGESTION_LIMIT = 8;

/** Compare a project or label name the way OpenTodo's parser does: no case, accents, spaces, dashes or underscores. */
function foldName(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[\s_-]+/g, "");
}

interface TokenAtEnd {
  kind: "project" | "label";
  /** Where the `#` or `@` starts in the line. */
  start: number;
  /** What was typed after the symbol. */
  query: string;
}

/** The `#project` or `@label` word the line ends with; null in plain text and inside double quotes. */
function tokenAtEnd(text: string): TokenAtEnd | null {
  if (!text || /\s/.test(text[text.length - 1])) return null;
  let start = text.length;
  while (start > 0 && !/\s/.test(text[start - 1])) start--;
  const symbol = text[start];
  if (symbol !== "#" && symbol !== "@") return null;
  // An odd number of quotes before the token means it is quoted, so the parser leaves it as text.
  if ((text.slice(0, start).match(/"/g)?.length ?? 0) % 2 === 1) return null;
  return { kind: symbol === "#" ? "project" : "label", start, query: text.slice(start + 1) };
}

/** 0 for an exact match, 1 for a name prefix, 2 for a word prefix, 3 for an ancestor's, -1 for none. */
function rank(name: string, ancestors: string[], query: string): number {
  if (!query) return 2;
  const folded = foldName(name);
  if (folded === query) return 0;
  if (folded.startsWith(query)) return 1;
  if (name.split(/[\s_-]+/).some((w) => foldName(w).startsWith(query))) return 2;
  if (ancestors.some((a) => foldName(a).startsWith(query))) return 3;
  return -1;
}

function parentPath(project: Project, byId: Map<string, Project>): Project[] {
  const path: Project[] = [];
  const seen = new Set([project.id]);
  let parent = project.parent_id ? byId.get(project.parent_id) : undefined;
  while (parent && !seen.has(parent.id)) {
    path.unshift(parent);
    seen.add(parent.id);
    parent = parent.parent_id ? byId.get(parent.parent_id) : undefined;
  }
  return path;
}

/** The token naming exactly this project: its name without spaces, or #Parent/Child when another project shares the name. */
function projectToken(project: Project, projects: Project[]): string {
  const name = project.name.replace(/\s+/g, "");
  const shared = projects.some((p) => p.id !== project.id && foldName(p.name) === foldName(project.name));
  if (!shared) return `#${name}`;
  const byId = new Map(projects.map((p) => [p.id, p]));
  return `#${[...parentPath(project, byId).map((p) => p.name.replace(/\s+/g, "")), name].join("/")}`;
}

interface Suggestion {
  id: string;
  name: string;
  /** What picking it inserts: `#Project` or `@label-name`. */
  token: string;
  note?: string;
  color?: string;
  icon: Icon;
}

function suggestionsFor(token: TokenAtEnd, projects: Project[], labels: Label[]): Suggestion[] {
  const query = foldName(token.query);
  if (token.kind === "project") {
    const byId = new Map(projects.map((p) => [p.id, p]));
    return projects
      .map((p) => ({ p, path: parentPath(p, byId) }))
      .map(({ p, path }) => ({
        p,
        path,
        r: rank(
          p.name,
          path.map((a) => a.name),
          query,
        ),
      }))
      .filter((x) => x.r >= 0 && x.p.name.replace(/\s+/g, "") !== "")
      .sort(
        (a, b) =>
          a.r - b.r || a.path.length - b.path.length || a.p.name.localeCompare(b.p.name) || (a.p.id < b.p.id ? -1 : 1),
      )
      .slice(0, SUGGESTION_LIMIT)
      .map(({ p, path }) => ({
        id: p.id,
        name: p.name,
        token: projectToken(p, projects),
        note: path.length ? `in ${path.map((a) => a.name).join(" › ")}` : undefined,
        color: p.color,
        icon: Icon.Folder,
      }));
  }
  return labels
    .filter((l) => l.name.trim() !== "")
    .map((l) => ({ l, r: rank(l.name, [], query) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.l.name.localeCompare(b.l.name))
    .slice(0, SUGGESTION_LIMIT)
    .map(({ l }) => ({
      id: l.id,
      name: l.name,
      // The parser folds dashes back to spaces, so "@waiting-for" finds "waiting for".
      token: `@${l.name.trim().replace(/\s+/g, "-")}`,
      color: l.color,
      icon: Icon.Tag,
    }));
}

export default function Command(props: LaunchProps) {
  // Launched as a fallback command from the root search, the typed text arrives
  // as fallback text. Start with it so the preview shows right away.
  const [text, setText] = useState(props.fallbackText ?? "");
  const [parsed, setParsed] = useState<{ line: string; result: ParseResult } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Task[]>([]);
  // Names saved by My Tasks let `#` and `@` suggest at once; the fetch below refreshes them.
  const [cached] = useState(readCache);
  const [projects, setProjects] = useState<Project[]>(cached?.projects ?? []);
  const [labels, setLabels] = useState<Label[]>(cached?.labels ?? []);
  const [loadingNames, setLoadingNames] = useState(!cached);
  const latest = useRef("");
  const { problem, recheck } = useCredential();
  const fatal = fatalProblem(problem);
  const adding = useRef(false);

  // Names are loaded once so `#` and `@` suggestions can filter locally as you type.
  useEffect(() => {
    Promise.all([listProjects(), listLabels()])
      .then(([p, l]) => {
        setProjects(p);
        setLabels(l);
      })
      // Without the lists a line still parses and saves; there is just nothing to suggest.
      .catch(() => undefined)
      .finally(() => setLoadingNames(false));
  }, []);

  // Ask the server to read the line once typing pauses, like the app's quick add preview.
  useEffect(() => {
    const line = text.trim();
    latest.current = line;
    if (fatal || !line) {
      setParsed(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const result = await parseQuickAdd(line);
        if (latest.current !== line) return;
        setParsed({ line, result });
        setError(null);
      } catch (e) {
        if (latest.current !== line) return;
        setError(e instanceof Error ? e.message : String(e));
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

  /** Replace the half-typed `#project` or `@label` with the picked token, leaving a space to keep typing. */
  function insert(suggestion: string) {
    setText((value) => {
      const token = tokenAtEnd(value);
      return token ? `${value.slice(0, token.start)}${suggestion} ` : value;
    });
  }

  const line = text.trim();
  const current = parsed?.line === line ? parsed.result : undefined;
  const chips = current?.chips ?? [];
  const token = tokenAtEnd(text);
  const suggestions = token ? suggestionsFor(token, projects, labels) : [];
  const actions = (
    <ActionPanel>
      <Action title="Add Task" icon={Icon.Plus} onAction={() => add()} />
      <Action
        title="Add and Keep Open"
        icon={Icon.PlusCircle}
        // Second in the panel, so the launcher gives it its own shortcut: ⌘↵ in Raycast, ⇧↵ in Vicinae.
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
      // Not while parsing: the preview below already updates, and a bar running on every pause is noise.
      isLoading={loadingNames}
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
          {token && suggestions.length > 0 ? (
            <List.Section title="Suggestions" subtitle={token.kind === "project" ? "Projects" : "Labels"}>
              {suggestions.map((s) => (
                <List.Item
                  key={s.id}
                  title={s.name}
                  subtitle={s.note}
                  icon={{ source: s.icon, tintColor: s.color }}
                  accessories={[{ text: s.token }]}
                  actions={
                    <ActionPanel>
                      <Action title={`Use ${s.token}`} icon={s.icon} onAction={() => insert(s.token)} />
                      <Action title="Add Task" icon={Icon.Plus} onAction={() => add()} />
                    </ActionPanel>
                  }
                />
              ))}
            </List.Section>
          ) : null}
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
