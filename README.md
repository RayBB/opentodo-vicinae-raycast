# OpenTodo for Vicinae

Unofficial: not made by or affiliated with the OpenTodo project.

A [Vicinae](https://vicinae.com) extension for [OpenTodo](https://github.com/OpenTodoApp/OpenTodo), the self-hosted task manager. Add tasks in plain language, browse what's due and complete tasks without leaving the launcher.

## Commands

| Command | What it does |
|---|---|
| **Quick Add Task** | Type a task the way you would in OpenTodo's quick add. While you type, it shows what your server understood (due date and time, project, labels, priority, repeat) before you save. |
| **My Tasks** | Open tasks grouped into Overdue, Today, Upcoming and No date, with a project filter. Press Enter to complete a task; a repeating task moves to its next date. |
| **Show Projects** | Your Inbox and projects with their open-task counts; open one to see its tasks. |

Shortcuts in My Tasks: `⌘N` adds the search text as a new task, `⌘R` refreshes, `⌘O` opens OpenTodo in the browser.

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

A `#name` that matches none of your projects stays in the title. Labels that don't exist yet, reminders and time spent are not set by the extension; the confirmation says so when a line contains them.

## Requirements

- Vicinae
- An OpenTodo server, version 1.7.0 or newer (developed against 1.20.0)
- An OpenTodo API token with **full** access: in OpenTodo open **Settings → Integrations → API tokens → New token**. A read-only token can list tasks but can't add or complete them.

## Setup

The first time you run a command, Vicinae asks for:

- **Server URL**: the address of your OpenTodo server, e.g. `https://todo.example.com`
- **API Token**: the token from above

Change them later in Vicinae's settings under Extensions → OpenTodo.

## Install from source

```bash
git clone <this repository>
cd opentodo-vicinae-raycast
npm install
npm run build
```

`npm run build` installs the extension into Vicinae. Use `npm run dev` while working on it.

## How it works

The extension calls OpenTodo's REST API (`/api/v1`) with your token:

- `POST /quick-add/parse` reads a quick-add line (writes nothing)
- `POST /tasks` creates the task, and `POST /tasks/{id}/attachments` adds any links from the line
- `GET /tasks` and `GET /projects` fill the lists
- `PATCH /tasks/{id}` with `completed_at` completes a task

## License

MIT
