# OpenTodo for Vicinae and Raycast

Unofficial: not made by or affiliated with the OpenTodo project.

A [Vicinae](https://vicinae.com) and [Raycast](https://www.raycast.com) extension for [OpenTodo](https://github.com/OpenTodoApp/OpenTodo), the self-hosted task manager. Add tasks in plain language, browse what's due and complete tasks without leaving the launcher.

<img src="docs/public/quick-add.webp" alt="Typing a task in Quick Add while the preview picks out the date, project, label and priority" width="1250">

**[Website and guide](https://rayberger.org/opentodo-vicinae-raycast/)**, with a full demo video.

## Commands

| Command | What it does |
|---|---|
| **Quick Add Task** | Type a task the way you would in OpenTodo's quick add. While you type, it shows what your server understood (due date and time, project, labels, priority, repeat) before you save. |
| **My Tasks** | Open tasks grouped into Overdue, Today, Upcoming and No date, with a project filter. Each day is sorted by time, then priority, and priority 1–3 shows as a P1/P2/P3 tag in its colour. Each task shows its labels and deadline; labels can be searched. A subtask shows its parent's title and sits under the parent when both are in the same group; **Show Subtasks** opens just that task's subtasks. On any task you can also reschedule it, set its priority, move it to a project, edit it (⌘E: title, notes, due date and time, deadline, repeat, project, priority and labels; in Vicinae you type dates such as `20 Dec`, `tomorrow` or `friday`, in Raycast you pick them), or delete it. Press Enter to complete a task; a repeating task moves to its next date. Press `⌘D` for a side panel with the notes and the task's details. |
| **Show Projects** | Your Inbox and projects with their open-task counts; open one to see its tasks. |

Shortcuts in My Tasks: `⌘N` adds the search text as a new task, `⌘R` refreshes, `⇧↵` in Vicinae (`⌘↵` in Raycast) opens the selected task in the OpenTodo web app, `⌘⇧O` opens a link attached to the task, `⌘D` shows or hides the details panel, which also lists the task's links and files. In Show Projects, `⇧↵` (`⌘↵` in Raycast) opens the selected project. The **Open OpenTodo** action still opens the server's home page.

On a task: `⌘⇧D` reschedules, `⌘⇧P` sets the priority, `⌘⇧M` moves it to a project, `⌘E` opens the edit form, `⌘⇧⌫` deletes it (it goes to the Trash in OpenTodo).

You can also add a task straight from the launcher's main search: set **Quick Add Task** as a fallback command (Vicinae: run **Manage Fallback Commands**; Raycast: Settings → Extensions → Fallback Commands, or the action panel's **Add to Fallbacks**). When a search has no results, the command opens with the text you typed already filled in.

In Quick Add, `↵` adds the task and closes the window. `⇧↵` in Vicinae (`⌘↵` in Raycast) adds it and keeps the window open for the next one, so you can enter several tasks in a row; the ones you added in that visit are listed under **Added just now**.

## Quick-add syntax

Your OpenTodo server reads the line, so it follows the same rules as the app, in your account's language:

```
Eat at 5pm
Call Sam tomorrow 3pm #work p1
Water the plants every friday @home +15m
Pay rent deadline jan 1
```

- dates and times: `today`, `tomorrow 9am`, `next fri`, `in 3 days`, `jan 12`
- repeats: `every monday`, `every 2nd tuesday`
- `#project`, `@label`, `p1` to `p4` for priority, `+30m` for an estimate
- put text in double quotes to keep it out of the parser: `"Meet at 5" notes`

A `#name` that matches none of your projects stays in the title. Labels that don't exist yet are created. A task with a due date gets your default reminder unless the line has its own, such as `remind me 30 min before`. Time spent is not set by the extension; the confirmation says so when a line contains it.

## Requirements

- Vicinae or Raycast
- An OpenTodo server, version 1.7.0 or newer (developed against 1.20.0)
- An OpenTodo API token with **full** access: in OpenTodo open **Settings → Integrations → API tokens → New token**. A read-only token can list tasks but can't add or complete them. A token limited to certain workspaces (it starts with `otw_`) can't use Quick Add: OpenTodo refuses such tokens on the quick-add route.

## Setup

The first time you run a command, the launcher asks for:

- **Server URL**: the address of your OpenTodo server, e.g. `https://todo.example.com`
- **API Token**: the token from above

Change them later in the launcher's settings under Extensions → OpenTodo.

## Install from source

For Vicinae, from this folder:

```bash
npm install
npm run build      # installs into Vicinae; `npm run dev` while working on it
```

For Raycast:

```bash
npm install
npm run export:raycast
cd build/raycast
npm install
npm run dev        # opens it in Raycast
```

## Project layout

The code in `src/` is shared by both launchers. It imports the launcher API only through `src/ui.ts`, which re-exports `@vicinae/api`; the Raycast export swaps in `targets/raycast/ui.ts`, which re-exports `@raycast/api`. The behaviour differences are the Undo button after completing a task, which Raycast supports and Vicinae doesn't, and the edit form's dates, which you type in Vicinae (its date picker doesn't work on macOS) and pick in Raycast.

| Path | What it is |
|---|---|
| `src/` | Commands and the OpenTodo API client, shared |
| `package.json` | Vicinae manifest, and the source of the command and preference list for both |
| `targets/raycast/` | What Raycast needs differently: manifest overrides, `ui.ts`, CHANGELOG, ESLint config, lockfile |
| `scripts/export.mjs` | Writes `build/vicinae/` or `build/raycast/`, a self-contained folder ready to submit to that store |
| `docs/` | The website, built with [VitePress](https://vitepress.dev) (`cd docs && npm install && npm run dev`) and published to GitHub Pages by `.github/workflows/docs.yml` |

## Testing

`npm run test:unit` checks the offline helpers: reading typed dates and turning a note's first line into plain text for the list.

`npm run test:e2e` runs the API client in `src/api.ts` against a real OpenTodo server: Quick Add with existing and new labels, label changes, the edit form's fields, rescheduling, priority, moving, editing, completing and reopening, repeating tasks, links, subtasks and deleting. Everything it creates goes into a temporary project and is deleted at the end.

```bash
OT_SERVER=https://todo.example.com OT_TOKEN=ot_... npm run test:e2e
```

On macOS you can keep the token in the keychain instead of `OT_TOKEN`:

```bash
security add-generic-password -s opentodo-test -a claude -w "<token>"
```

Use a token with full access. The test checks the server side only; how the commands look and respond to the keyboard still needs trying in the launcher.

## How it works

The extension calls OpenTodo's REST API (`/api/v1`) with your token:

- `POST /quick-add/parse` reads a quick-add line (writes nothing)
- `POST /tasks` creates the task, `POST /labels` creates new labels, and `POST /tasks/{id}/attachments` adds any links from the line
- `GET /tasks` and `GET /projects` fill the lists
- `GET /labels` turns the label ids on tasks into names and colors
- `GET /tasks/{id}/attachments` lists a task's links and files for the details panel
- `PATCH /tasks/{id}` with `completed_at` completes a task, and with `due`, `priority`, `project_id`, `title` or `description` edits it
- `DELETE /tasks/{id}` moves a task to the Trash

## License

MIT
