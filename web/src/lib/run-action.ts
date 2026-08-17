// Runs a Server Action from a Client Component and surfaces any thrown
// error via alert() instead of letting it disappear. Every library mutation
// (add/delete term & subject, rename/delete bank) goes through this so a
// backend failure (RLS denial, FK violation, etc.) is visible immediately
// instead of the UI just quietly not updating.
export async function runAction(action: () => Promise<void>) {
  try {
    await action();
  } catch (e) {
    window.alert(e instanceof Error ? e.message : "Something went wrong.");
  }
}
