// Raycast version of src/ui.ts, copied over it by `npm run export:raycast`.
export * from "@raycast/api";

/** Raycast toasts can carry an action button, used for "Undo". */
export const toastActions = true;

/** Raycast gives an action panel's second action ⌘↵ itself and ignores it as an explicit shortcut. */
export const setCmdEnter = false;

/** Raycast has a real date picker. */
export const nativeDatePicker = true;
