---
title: Guide
description: Install and set up the OpenTodo extension for Vicinae or Raycast, and learn its commands, keyboard shortcuts and quick-add syntax.
---

# Guide

An extension for [Vicinae](https://vicinae.com) and [Raycast](https://www.raycast.com) that works with [OpenTodo](https://github.com/OpenTodoApp/OpenTodo), the self-hosted task manager. It is unofficial: not made by or affiliated with the OpenTodo project.

## What you need

- Vicinae or Raycast
- An OpenTodo server, version 1.7.0 or newer (developed against 1.20.0)
- An OpenTodo API token with **full** access. In OpenTodo, open **Settings → Integrations → API tokens → New token**.

::: tip Which token
A read-only token can list tasks but can't add or complete them. A token limited to certain workspaces (it starts with `otw_`) can't use Quick Add, because OpenTodo refuses such tokens on the quick-add route.
:::

::: warning End-to-end encryption
Accounts with end-to-end encryption turned on aren't supported: the server can't read your tasks, so neither can the extension. It tells you so instead of showing scrambled text.
:::

## Install

The extension isn't in the Vicinae or Raycast store yet, so install it from source. You need [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/RayBB/opentodo-vicinae-raycast.git
cd opentodo-vicinae-raycast
npm install
```

::: code-group

```bash [Vicinae]
npm run build      # installs it into Vicinae
```

```bash [Raycast]
npm run export:raycast
cd build/raycast
npm install
npm run dev        # opens it in Raycast
```

:::

## Set up

The first time you run a command, the launcher asks for:

- **Server URL**: the address of your OpenTodo server, for example `https://todo.example.com`
- **API Token**: the token from above

You can change them later in the launcher's settings under **Extensions → OpenTodo**.

## Commands

### Quick Add Task

Type a task the way you would in OpenTodo's own quick add. While you type, the preview shows what your server understood: due date and time, project, labels, priority, repeat and links. Typing `#` or `@` suggests your projects and labels.

<img src="/quick-add.webp" alt="Typing a task in Quick Add while the preview picks out the date, project, label and priority" width="1250" height="816" loading="lazy" style="border-radius: 10px">

- `↵` adds the task and closes the window.
- `⇧↵` in Vicinae, `⌘↵` in Raycast, adds it and keeps the window open, so you can enter several tasks in a row. The ones you added are listed under **Added just now**.

Labels that don't exist yet are created for you. Links in the line are attached to the task.

### My Tasks

Your open tasks in four groups: Overdue, Today, Upcoming and No date. Each day is sorted by time, then priority. Priorities 1 to 3 show as coloured P1, P2 and P3 tags, next to the project, due date, deadline and labels. Search covers titles, notes, projects and labels, and the dropdown filters by project.

A subtask shows its parent's title and sits under the parent when both are in the same group. **Show Subtasks** opens just that task's subtasks.

Press `↵` to complete a task. A repeating task moves to its next date.

### Show Projects

Your Inbox and projects with their open-task counts. Open one to see its tasks.

## Keyboard shortcuts

On a task in My Tasks:

| Shortcut | Action |
|---|---|
| `↵` | Complete the task |
| `⇧↵` (Raycast: `⌘↵`) | Open the task in the OpenTodo web app |
| `⌘D` | Show or hide the details panel: notes, scheduling, labels, links and files |
| `⌘E` | Edit: title, notes, due date and time, deadline, repeat, project, priority and labels |
| `⌘⇧D` | Reschedule |
| `⌘⇧P` | Set the priority |
| `⌘⇧L` | Add or remove labels |
| `⌘⇧M` | Move to a project |
| `⌘⇧O` | Open a link attached to the task |
| `⌘⇧⌫` | Delete (it goes to the Trash in OpenTodo) |
| `⌘N` | Add the search text as a new task |
| `⌘R` | Refresh |

In Show Projects, `⇧↵` (Raycast: `⌘↵`) opens the selected project in the web app.

In the edit form, Vicinae has you type dates such as `20 Dec`, `2026-12-20`, `tomorrow` or `friday`; Raycast shows a date picker.

## Quick-add syntax

Your OpenTodo server reads the line, so it follows the same rules as the app, in your account's language:

```
Eat at 5pm
Call Sam tomorrow 3pm #work p1
Water the plants every friday @home +15m
Pay rent deadline jan 1
```

- Dates and times: `today`, `tomorrow 9am`, `next fri`, `in 3 days`, `jan 12`
- Repeats: `every monday`, `every 2nd tuesday`
- `#project`, `@label`, `p1` to `p4` for priority, `+30m` for an estimate
- A link such as `https://…` is attached to the task
- Put text in double quotes to keep it out of the parser: `"Meet at 5" notes`

A `#name` that matches none of your projects stays in the title. A task with a due date gets your default reminder unless the line has its own, such as `remind me 30 min before`. Time spent isn't set by the extension; the confirmation says so when a line contains it.

## Add from the main search

You can add a task straight from the launcher's main search by making **Quick Add Task** a fallback command:

- **Vicinae**: run **Manage Fallback Commands**.
- **Raycast**: Settings → Extensions → Fallback Commands, or **Add to Fallbacks** in the action panel.

When a search has no results, Quick Add opens with what you typed already filled in.

## How it works

The extension calls OpenTodo's REST API (`/api/v1`) with your token and nothing else:

- `POST /quick-add/parse` reads a quick-add line without saving anything
- `POST /tasks` creates the task, `POST /labels` creates new labels, and `POST /tasks/{id}/attachments` attaches links
- `GET /tasks`, `GET /projects` and `GET /labels` fill the lists, and `GET /tasks/{id}/attachments` the details panel
- `PATCH /tasks/{id}` completes or edits a task, and `DELETE /tasks/{id}` moves it to the Trash

Lists are saved on your computer, so they appear at once and refresh in the background.

## Help and source

The code, issues and changes are on [GitHub](https://github.com/RayBB/opentodo-vicinae-raycast).
