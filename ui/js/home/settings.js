import { attempt, h, toast } from '../dom.js';
import { api } from './designs.js';
import { accountSection } from './account.js';

/** Settings: your account, the agents that can use Taste, the command line, and where things live. */

let agents = null;
let loadingAgents = false;
let agentsFailed = false;

async function loadAgents(redraw) {
  if (loadingAgents) return;
  loadingAgents = true;
  agentsFailed = false;
  const r = await attempt(() => api('GET', '/api/home/agents'));
  loadingAgents = false;
  if (r) agents = r.agents;
  else agentsFailed = true;
  redraw();
}

function agentRow(a, redraw) {
  const state = !a.present ? 'Not installed' : a.registered ? 'Connected' : 'Not connected';
  return h(
    'div.set-row',
    {},
    h('span', {}, a.name),
    h('span.set-state', { class: a.registered ? 'is-on' : '' }, state),
    a.present && !a.registered
      ? h(
          'button.btn.btn-line',
          {
            onclick: async () => {
              const r = await attempt(() => api('POST', '/api/home/agents', { name: a.name }));
              if (!r) return;
              agents = r.agents;
              toast(`${a.name}: ${r.result}. Restart it if it is running.`);
              redraw();
            },
          },
          'Connect',
        )
      : null,
  );
}

export function settings(state, redraw) {
  if (!agents && !agentsFailed) loadAgents(redraw);
  return h(
    'div.settings',
    {},
    accountSection(redraw),
    h(
      'section',
      {},
      h('h2', {}, 'Agents'),
      h('p', {}, 'Connected agents can read and edit your designs, take screenshots and answer comments through the Taste MCP.'),
      h('div.set-rows', {}, agents ? agents.map((a) => agentRow(a, redraw)) : agentsFailed ? h('div.set-row', {}, h('span.set-state', {}, 'Could not inspect agents.'), h('button.btn.btn-line', { onclick: () => loadAgents(redraw) }, 'Try again')) : h('div.set-row', {}, h('span.set-state', {}, 'Looking for agents…'))),
    ),
    h(
      'section',
      {},
      h('h2', {}, 'Command line'),
      h('p', {}, 'Run ', h('code', {}, 'taste open'), ' in a project to open its canvas, and ', h('code', {}, 'taste home'), ' to open this page in your browser. ', h('code', {}, 'taste help'), ' lists every command.'),
    ),
    h(
      'section',
      {},
      h('h2', {}, 'About'),
      h(
        'div.set-rows',
        {},
        h('div.set-row', {}, h('span', {}, 'Version'), h('span.set-state', {}, state.version || '')),
        h('div.set-row', {}, h('span', {}, 'List of designs', h('small', {}, 'Removing it only empties this list.')), h('span.home-path', {}, `${state.store}/projects.json`)),
        h('div.set-row', {}, h('span', {}, 'Documentation'), h('a.btn.btn-line', { href: 'https://medpar.github.io/taste/docs', target: '_blank', rel: 'noopener' }, 'Open')),
        h('div.set-row', {}, h('span', {}, 'Source and issues'), h('a.btn.btn-line', { href: 'https://github.com/medpar/taste', target: '_blank', rel: 'noopener' }, 'GitHub')),
      ),
    ),
  );
}
