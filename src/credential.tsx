import { Action, ActionPanel, Color, Icon, List, Toast, openExtensionPreferences, showToast, toastActions } from "./ui";
import { useCallback, useEffect, useState } from "react";
import { ApiError, credentialFingerprint, getAccount, serverUrlProblem } from "./api";

/** Something about the preferences or the token that stops the extension working as expected. */
export interface CredentialProblem {
  /** server: the Server URL preference is not a URL; unauthorized: the token was rejected; read: the token cannot write. */
  kind: "server" | "unauthorized" | "read" | "encrypted";
  title: string;
  message: string;
}

const PREFS_ACTION = "Open Extension Preferences";

const READ_ONLY: CredentialProblem = {
  kind: "read",
  title: "Read-only API token",
  message:
    "This token can browse but not change anything, so adding and completing tasks will fail. Create a token with Full access in OpenTodo under Settings → Integrations → API tokens, then paste it into the extension preferences.",
};

const ENCRYPTED: CredentialProblem = {
  kind: "encrypted",
  title: "Encrypted accounts aren't supported",
  message:
    "This OpenTodo account uses end-to-end encryption, so the server only hands out scrambled titles and notes. This extension can't decrypt them yet; use the OpenTodo app for this account.",
};

function unauthorized(): CredentialProblem {
  return {
    kind: "unauthorized",
    title: "API token rejected",
    message:
      "OpenTodo did not accept the API token. Create a new token in OpenTodo under Settings → Integrations → API tokens and paste it into the extension preferences, and check the Server URL.",
  };
}

function serverProblem(): CredentialProblem | null {
  const message = serverUrlProblem();
  return message ? { kind: "server", title: "Server URL needs fixing", message } : null;
}

// A check runs at most once per few minutes per server and token, and never twice at once.
const CHECK_TTL = 5 * 60 * 1000;
let cached: { key: string; at: number; problem: CredentialProblem | null } | null = null;
let inflight: Promise<CredentialProblem | null> | null = null;
let warnedReadOnly = false;

async function check(force: boolean): Promise<CredentialProblem | null> {
  const problem = serverProblem();
  if (problem) return problem;
  const key = credentialFingerprint();
  if (!force && cached?.key === key && Date.now() - cached.at < CHECK_TTL) return cached.problem;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const { auth, encrypted } = await getAccount();
      // A server without credential introspection says nothing about the scope; treat that as fine.
      const found = encrypted ? ENCRYPTED : auth?.scope === "read" ? READ_ONLY : null;
      cached = { key, at: Date.now(), problem: found };
      return found;
    } catch (e) {
      // A rejected token is worth explaining; anything else (server down, ...) is
      // reported by the command's own error handling, as before.
      if (e instanceof ApiError && e.status === 401) {
        const found = unauthorized();
        cached = { key, at: Date.now(), problem: found };
        return found;
      }
      return null;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

async function warnReadOnlyOnce(): Promise<void> {
  if (warnedReadOnly) return;
  warnedReadOnly = true;
  const options: Toast.Options = {
    style: Toast.Style.Failure,
    title: READ_ONLY.title,
    message:
      "Adding and completing tasks will fail. Create a full-access token in OpenTodo: Settings → Integrations → API tokens.",
  };
  // Vicinae's toasts have no action button, so the button is left out like "Undo".
  if (toastActions) {
    Object.assign(options, {
      primaryAction: { title: PREFS_ACTION, onAction: () => openExtensionPreferences() },
    });
  }
  await showToast(options);
}

/**
 * Looks at the credential once in the background, so lists can load without waiting
 * for it. `recheck` asks again, which is what a retry button calls.
 */
export function useCredential(): { problem: CredentialProblem | null; recheck: () => void } {
  const [problem, setProblem] = useState<CredentialProblem | null>(serverProblem);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    check(attempt > 0).then((found) => {
      if (!live) return;
      setProblem(found);
      if (found?.kind === "read") void warnReadOnlyOnce();
    });
    return () => {
      live = false;
    };
  }, [attempt]);

  const recheck = useCallback(() => setAttempt((n) => n + 1), []);
  return { problem, recheck };
}

/** The problem when nothing can be listed, or null for a read-only token that still browses. */
export function fatalProblem(problem: CredentialProblem | null): CredentialProblem | null {
  return problem !== null && problem.kind !== "read" ? problem : null;
}

/** Full-window explanation of a problem that stops the command, with a way to fix it. */
export function CredentialEmptyView(props: { problem: CredentialProblem; onRetry: () => void }) {
  return (
    <List navigationTitle="OpenTodo">
      <List.EmptyView
        title={props.problem.title}
        description={props.problem.message}
        icon={{ source: Icon.Key, tintColor: Color.Red }}
        actions={
          <ActionPanel>
            <Action title={PREFS_ACTION} icon={Icon.Cog} onAction={openExtensionPreferences} />
            <Action title="Check Again" icon={Icon.ArrowClockwise} onAction={props.onRetry} />
          </ActionPanel>
        }
      />
    </List>
  );
}

/** A row that keeps a read-only token warning in view, with the fix one action away. */
export function ReadOnlyNotice() {
  return (
    <List.Section title="Token">
      <List.Item
        title={READ_ONLY.title}
        subtitle="Browsing works, but adding and completing tasks will fail. Create a full-access token in OpenTodo under Settings → Integrations → API tokens."
        icon={{ source: Icon.Lock, tintColor: Color.Orange }}
        actions={
          <ActionPanel>
            <Action title={PREFS_ACTION} icon={Icon.Cog} onAction={openExtensionPreferences} />
          </ActionPanel>
        }
      />
    </List.Section>
  );
}
