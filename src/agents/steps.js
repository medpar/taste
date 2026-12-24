import path from 'node:path';

/** What an agent is doing, in the words the canvas shows: "Restyling Departures". */

const WORDS = {
  taste_status: 'Looking around',
  taste_guide: 'Reading the guide',
  taste_comments: 'Reading comments',
  taste_brief: 'Reading the brief',
  taste_references: 'Looking at references',
  taste_components: 'Looking at components',
  taste_tokens: 'Reading tokens',
  taste_set_tokens: 'Changing tokens',
  taste_selection: 'Looking at the selection',
  taste_tree: 'Reading',
  taste_children: 'Reading',
  taste_node_info: 'Reading',
  taste_find: 'Searching',
  taste_code: 'Reading',
  taste_styles: 'Measuring',
  taste_fonts: 'Checking fonts',
  taste_image: 'Looking at an image',
  taste_screenshot: 'Checking',
  taste_create_screen: 'Adding a screen',
  taste_create_page: 'Adding a page',
  taste_write: 'Drawing',
  taste_update_styles: 'Restyling',
  taste_set_text: 'Writing text',
  taste_set_attributes: 'Editing',
  taste_delete: 'Removing a part',
  taste_duplicate: 'Duplicating',
  taste_move: 'Moving a part',
  taste_rename: 'Naming layers',
  taste_rename_screen: 'Renaming',
  taste_move_screens: 'Arranging screens',
  taste_tidy: 'Arranging screens',
  taste_variants: 'Making variants',
  taste_component_write: 'Writing a component',
  taste_update_props: 'Changing a component',
  taste_comment: 'Leaving a comment',
  taste_comment_update: 'Answering comments',
  taste_changes: 'Reviewing its changes',
  taste_sync: 'Checking the live screens',
  taste_finish: 'Finishing',
};
/** Reading and finishing say enough alone; these read better with the screen's name after them. */
const NAMES_SCREEN = /^(?:Reading|Measuring|Checking|Drawing|Restyling|Editing|Renaming|Duplicating|Searching)$/;
const FILE = { Read: 'Reading', Edit: 'Editing', MultiEdit: 'Editing', Write: 'Writing' };

/** The screen a tool call is about, as `<page>/<file>`, when it names one. */
export function screenIn(items, input) {
  const found = [];
  const look = (v, depth) => {
    if (typeof v === 'string') {
      if (v.length > 400) return;
      const m = /(?:^|\/)pages\/([^/]+\/[^/:#@\s]+)/.exec(v);
      const id = (m ? m[1] : v).replace(/[@#:].*$/, '');
      const it = items.find((x) => x.id === id) || (m ? null : items.find((x) => x.file === id || x.file.replace(/\.[^.]+$/, '') === id));
      if (it) found.push(it);
    } else if (Array.isArray(v)) v.slice(0, 4).forEach((x) => look(x, depth + 1));
    else if (v && typeof v === 'object' && depth < 2) for (const k of ['item', 'items', 'id', 'ids', 'screen', 'ref', 'refs', 'node', 'nodes', 'target', 'file_path', 'path', 'edits']) if (k in v) look(v[k], depth + 1);
  };
  look(input, 0);
  return found[0] || null;
}

/** One step for the task's list: `{text, screen?}`, or null for what is not worth a line. */
export function stepOf(items, { tool, input = {}, say }) {
  if (say) return { text: say.replace(/\s+/g, ' ').slice(0, 240), say: true };
  const screen = screenIn(items, input);
  const at = screen ? { screen: screen.id } : {};
  const name = tool.replace(/^mcp__taste__/, '');
  if (WORDS[name]) return { text: screen && NAMES_SCREEN.test(WORDS[name]) ? `${WORDS[name]} ${screen.title}` : WORDS[name], ...at };
  if (FILE[tool]) return { text: `${FILE[tool]} ${screen ? screen.title : path.basename(input.file_path || 'a file')}`, ...at };
  if (tool === 'Grep' || tool === 'Glob') return { text: 'Searching files' };
  if (tool === 'Bash' && /^(?:\S*sh -l?c\s+)?["']?(?:cd \S+ (?:&&|;) )?(?:cat|ls|head|tail|sed -n|rg|grep|find|wc|tree|pwd)\b/.test(input.command || '')) return { text: 'Reading files', ...at };
  if (tool === 'Bash') return { text: `Running ${String(input.command || 'a command').replace(/^\S*sh -l?c\s+/, '').replace(/\s+/g, ' ').slice(0, 70)}` };
  if (/^(TodoWrite|Task|ToolSearch|Skill)/.test(tool)) return { text: 'Planning' };
  return { text: name.replace(/^mcp__/, '').replace(/_+/g, ' ') };
}
