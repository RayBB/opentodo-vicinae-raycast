// The last tasks and projects received from the server, kept on disk by the
// launcher's Cache API. Both launchers store plain strings, so the lists are
// JSON. This is only an optimisation: every read falls back to a server fetch,
// and a cache that cannot be read or written never fails a command.
import { Cache } from "./ui";
import { Label, Project, Task, serverUrl } from "./api";
import { TimeFormat } from "./dates";

const KEY = "lists";

let instance: Cache | undefined;

function cache(): Cache {
  return (instance ??= new Cache());
}

export interface Lists {
  tasks: Task[];
  projects: Project[];
  /** Kept by the task list only; Show Projects leaves what was saved. */
  labels?: Label[];
  timeFormat?: TimeFormat;
}

interface Stored extends Lists {
  /** The server the lists came from, so a changed Server URL starts empty. */
  server: string;
}

/** The lists saved for the server in the preferences, or undefined if there are none. */
export function readCache(): Lists | undefined {
  try {
    const raw = cache().get(KEY);
    if (!raw) return undefined;
    const stored = JSON.parse(raw) as Partial<Stored>;
    if (stored.server !== serverUrl() || !Array.isArray(stored.tasks) || !Array.isArray(stored.projects)) {
      cache().remove(KEY);
      return undefined;
    }
    return { tasks: stored.tasks, projects: stored.projects, labels: stored.labels, timeFormat: stored.timeFormat };
  } catch {
    return undefined;
  }
}

/** Remember the lists just loaded, replacing what was saved before. */
export function writeCache(lists: Lists): void {
  try {
    const stored: Stored = { server: serverUrl(), ...lists };
    cache().set(KEY, JSON.stringify(stored));
  } catch {
    // A full or unreadable cache must not break the command.
  }
}

/** Change the saved tasks only, so the cache matches a list changed on screen. */
export function updateCachedTasks(change: (tasks: Task[]) => Task[]): void {
  const lists = readCache();
  if (lists) writeCache({ ...lists, tasks: change(lists.tasks) });
}
