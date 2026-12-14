import { Action, ActionPanel, Icon, List, Toast, showToast } from "@vicinae/api";
import { useEffect, useState } from "react";
import { Project, Task, listOpenTasks, listProjects } from "./api";
import { TaskList } from "./task-list";

export default function Command() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([listProjects(), listOpenTasks()])
      .then(([p, t]) => {
        setProjects(p);
        setTasks(t);
      })
      .catch((e) =>
        showToast({
          style: Toast.Style.Failure,
          title: "Could not load projects",
          message: e instanceof Error ? e.message : String(e),
        }),
      )
      .finally(() => setLoading(false));
  }, []);

  const count = (id: string | null) => tasks.filter((t) => (id ? t.project_id === id : !t.project_id)).length;
  const rows: { id: string | null; name: string; color?: string }[] = [
    { id: null, name: "Inbox" },
    ...projects.map((p) => ({ id: p.id, name: p.name, color: p.color })),
  ];

  return (
    <List isLoading={loading} searchBarPlaceholder="Search projects">
      {rows.map((p) => (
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
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
