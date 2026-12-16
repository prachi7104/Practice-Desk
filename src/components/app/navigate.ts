/**
 * Full page load instead of a client-side transition. Used whenever the signed-in user or their
 * access changes, so nothing from the previous session survives in the client router cache.
 */
export function leaveTo(path: string) {
  window.location.assign(path);
}
