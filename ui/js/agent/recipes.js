import { api } from '../api.js';
import { attempt, dialog, h, toast } from '../dom.js';

/** Keeping a request as a recipe: a small file in taste/recipes, so everyone on the project has it. */
export function saveRecipeDialog({ prompt, on = 'any', scope }, done = () => {}) {
  const title = h('input.input', { placeholder: 'Match the brand', 'aria-label': 'Name', maxLength: 60 });
  const body = h('textarea.textarea', { rows: 5, 'aria-label': 'What to ask', value: prompt });
  const save = async () => {
    if (!title.value.trim()) return title.focus();
    const r = await attempt(() => api('POST', '/api/recipes', { title: title.value, prompt: body.value, on, scope }));
    if (!r) return;
    d.close();
    done(r.recipes);
    toast(`Saved. It is in the list when you type / in the Ask bar.`);
  };
  title.addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), save()));
  const d = dialog(
    'Save as a recipe',
    h('p', {}, 'A request you make often, one click away. It is saved in taste/recipes, so your team gets it with the project.'),
    title,
    body,
    h('div.dialog-actions', {}, h('button.btn', { onclick: () => d.close() }, 'Cancel'), h('button.btn.btn-solid', { onclick: save }, 'Save')),
  );
  title.focus();
}
