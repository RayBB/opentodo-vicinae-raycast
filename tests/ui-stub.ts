// Stands in for the launcher API (src/ui.ts) so the shared code runs in plain Node.
// Only what src/api.ts needs is provided.
export function getPreferenceValues() {
  return { server: process.env.OT_SERVER ?? "", token: process.env.OT_TOKEN ?? "" };
}
export const toastActions = false;
export const setCmdEnter = true;
