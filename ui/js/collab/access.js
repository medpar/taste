import { api } from '../api.js';
import { attempt, h, mount } from '../dom.js';
import { face } from '../account.js';

/**
 * The part of the Share dialog that says who may open the links: anyone who
 * has one, or only the people invited by email. Invited people sign in with
 * that email; the project then shows under Shared with you, on any computer.
 */

const ROLES = [
  ['edit', 'Can edit'],
  ['comment', 'Can comment'],
];

const roleSelect = (value, onchange, label) => h('select.input.access-role', { 'aria-label': label, onchange: (e) => onchange(e.target.value) }, ROLES.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));

/** A box that fills itself once the relay answers. `signedIn` says whether inviting is possible. */
export function accessBox(signedIn) {
  const box = h('div.access', {}, h('p.access-note', {}, 'Loading who can open the links…'));
  let state = null;
  let more = false; // after an invite, the email field is ready for the next one
  let note = null; // how the invitation emails went, until the next change

  const save = async (patch) => {
    const r = await attempt(() => api('PUT', '/api/share/access', patch));
    if (r) (note = r.mail?.length ? r.mail : null), (state = r), draw();
  };

  function draw() {
    const invited = state.mode === 'invited';
    const mode = h(
      'div.seg.access-mode',
      { role: 'radiogroup', 'aria-label': 'Who can open the links' },
      [
        ['link', 'Anyone with a link'],
        ['invited', 'Only people you invite'],
      ].map(([v, t]) =>
        h('button', { role: 'radio', 'aria-pressed': String(state.mode === v), 'aria-checked': String(state.mode === v), disabled: v === 'invited' && !signedIn && !invited, title: v === 'invited' && !signedIn ? 'Sign in first, in Settings › Account' : t, onclick: () => state.mode !== v && save({ mode: v }) }, t),
      ),
    );
    const email = h('input.input', { type: 'email', placeholder: 'Email address', 'aria-label': 'Email to invite', autocomplete: 'off', spellcheck: false });
    let role = 'comment';
    const invite = () => {
      const v = email.value.trim();
      if (!v) return email.focus();
      more = true;
      save({ add: [{ email: v, role }] });
    };
    email.addEventListener('keydown', (e) => e.key === 'Enter' && invite());
    const people = state.members.map((m) =>
      h(
        'div.access-person',
        {},
        face({ name: m.name || m.email, color: m.color, pic: m.pic }, 24),
        h('span', {}, h('b', {}, m.name || m.email), m.name ? h('small', {}, m.email) : h('small', {}, 'Not signed in yet')),
        roleSelect(m.role, (r) => save({ add: [{ email: m.email, role: r }] }), `What ${m.email} may do`),
        h('button.btn.btn-line', { title: `Remove ${m.email}`, onclick: () => save({ remove: [m.email] }) }, 'Remove'),
      ),
    );
    mount(
      box,
      h('b.access-title', {}, 'Who can open the links'),
      mode,
      invited
        ? [
            h('p.access-note', {}, 'People sign in with the email you invite to open the project, whichever link they use. It shows under Shared with you in their Taste.'),
            note ? h('div.access-mail', { role: 'status' }, note.map((m) => h('p.access-note', {}, m.ok ? `Invitation sent to ${m.email}.` : `Invited ${m.email}, but the email was not sent: ${m.reason} Send them the link yourself.`))) : null,
            h('div.access-invite', {}, email, roleSelect(role, (r) => (role = r), 'What they may do'), h('button.btn.btn-solid', { onclick: invite }, 'Invite')),
            people.length ? h('div.access-people', {}, people) : null,
          ]
        : h('p.access-note', {}, signedIn ? 'Whoever has a link opens the project, with what the link allows. Invite people by email to decide who can.' : 'Whoever has a link opens the project, with what the link allows. Sign in to invite people by email instead.'),
    );
    if (more && invited) email.focus();
    more = false;
  }

  attempt(() => api('GET', '/api/share/access')).then((r) => {
    if (!r) return mount(box, h('p.access-note', {}, 'Taste could not ask the relay who can open the links.'));
    state = r;
    draw();
  });
  return box;
}
