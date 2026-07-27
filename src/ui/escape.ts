/**
 * The one function every renderer needs, with nothing else attached.
 *
 * It lives alone because everything under `ui/` depends on it and it must not
 * drag a stylesheet along when a module only wants to escape a string.
 */
export const escape = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
