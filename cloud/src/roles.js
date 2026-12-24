/**
 * What each link may do. A comment link reads everything and works on
 * comments; an edit link changes the design too; the owner's link, kept by
 * the owner's Taste, also moves files in and out of the cloud copy. What
 * needs the owner's computer (Chrome, live apps, the Finder, agents) is not
 * here, and neither are recipes: they are what the owner's agents get told.
 */

const ON_THE_OWNERS_COMPUTER = new Set(['POST /api/shot', 'POST /api/inspect', 'POST /api/export', 'POST /api/capture', 'POST /api/sync', 'POST /api/signin', 'POST /api/fork', 'POST /api/reveal', 'POST /api/variants', 'POST /api/agents/open', 'POST /api/tasks', 'POST /api/tasks/reply', 'POST /api/tasks/stop', 'POST /api/tasks/undo', 'DELETE /api/tasks', 'POST /api/recipes', 'DELETE /api/recipes']);
const COMMENTING = new Set(['POST /api/comments', 'POST /api/comments/files', 'PATCH /api/comments', 'DELETE /api/comments', 'PUT /api/selection', 'POST /api/handoff']);

/** Why `role` may not call `route`, or null when it may. */
export function denied(role, route) {
  if (ON_THE_OWNERS_COMPUTER.has(route) || route.endsWith(' /api/share')) return 'This runs on the computer of the project’s owner, not in a shared copy.';
  if (route.startsWith('GET ')) return null;
  if (role === 'comment' && !COMMENTING.has(route)) return 'This link can comment, not edit.';
  return null;
}

export const ROLES = ['owner', 'edit', 'comment'];

/**
 * What the screens' own address serves, on a relay that has one (SCREENS_HOST):
 * a screen and the files it loads. The key in it opens nothing else, so a
 * script in a screen holds no key to the project it is in, or to any other.
 */
export const forScreens = (rest) => !/^\/(?:$|api\/|sync\/|ws$|play$|attachment\/|shot\/)/.test(rest);
