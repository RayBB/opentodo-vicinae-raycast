// The launcher API this build targets. The Raycast export swaps this file for
// targets/raycast/ui.ts; everything else in src/ is shared.
export * from "@vicinae/api";

/** Vicinae's toasts have no action buttons, so "Undo" is left out. */
export const toastActions = false;

/** Raycast gives an action panel's second action ⌘↵ itself and ignores it as an explicit shortcut. */
export const setCmdEnter = true;

/** Vicinae on macOS shows a date picker as a text box holding an ISO UTC string, so dates are typed instead. */
export const nativeDatePicker = false;
