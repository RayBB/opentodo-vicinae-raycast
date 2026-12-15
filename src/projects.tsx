import { Action, ActionPanel, Icon, Keyboard, List, Toast, open, showToast } from "./ui";
import { useEffect, useState } from "react";
import { Project, Task, listOpenTasks, listProjects, projectUrl, serverUrl } from "./api";
import { readCache, writeCache } from "./cache";
import { CredentialEmptyView, ReadOnlyNotice, fatalProblem, useCredential } from "./credential";
import { TaskList } from "./task-list";

export default function Command() {
  // Draw the lists saved on disk at once; the fetch below replaces them.
  const [cached] = useState(readCache);
  const [projects, setProjects] = useState<Project[]>(cached?.projects ?? []);
  const [tasks, setTasks] = useState<Task[]>(cached?.tasks ?? []);
  const [loading, setLoading] = useState(true);
  const { problem, recheck } = useCredential();
  const fatal = fatalProblem(problem);

  useEffect(() => {
    // Nothing can be listed while the server address is wrong or the token is rejected.
    if (fatal) return;
    Promise.all([listProjects(), listOpenTasks()])
      .then(([p, t]) => {
        setProjects(p);
        setTasks(t);
        writeCache({ ...readCache(), tasks: t, projects: p });
      })
      .catch((e) =>
        showToast({
          style: Toast.Style.Failure,
          title: "Could not load projects",
          message: e instanceof Error ? e.message : String(e),
        }),
      )
      .finally(() => setLoading(false));
  }, [fatal]);

  const count = (id: string | null) => tasks.filter((t) => (id ? t.project_id === id : !t.project_id)).length;
  const rows: { id: string | null; name: string; color?: string }[] = [
    { id: null, name: "Inbox" },
    ...projects.map((p) => ({ id: p.id, name: p.name, color: p.color })),
  ];

  if (fatal) return <CredentialEmptyView problem={fatal} onRetry={recheck} />;

  return (
    <List isLoading={loading} searchBarPlaceholder="Search projects">
      {problem?.kind === "read" ? <ReadOnlyNotice /> : null}
      {rows.map((p) => {
        const id = p.id;
        return (
          <List.Item
            key={p.id ?? "inbox"}
            title={p.name}
            icon={p.id ? { source: Icon.Folder, tintColor: p.color } : Icon.Tray}
            accessories={[{ text: `${count(p.id)} open` }]}
            actions={
              <ActionPanel>
                <Action.Push
                  title="Show Tasks"
                  icon={Icon.BulletPoints}
                  target={<TaskList projectId={p.id ?? "inbox"} projectName={p.name} />}
                />
                {id ? (
                  <Action
                    title="Open Project in OpenTodo"
                    icon={Icon.Globe}
                    shortcut={Keyboard.Shortcut.Common.Open}
                    onAction={() => open(projectUrl(id))}
                  />
                ) : (
                  // The Inbox has no page of its own; the home page lists it.
                  <Action
                    title="Open OpenTodo"
                    icon={Icon.Globe}
                    shortcut={Keyboard.Shortcut.Common.Open}
                    onAction={() => open(serverUrl())}
                  />
                )}
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}
