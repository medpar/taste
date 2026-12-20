import { api } from '../api.js';
import { attempt, copy, dialog, h, toast } from '../dom.js';
import { CLOUD } from '../cloud.js';
import { S } from '../store.js';

/**
 * How to connect an agent, opened from the Comments tab while none listens.
 * Two steps: give the agent Taste's tools (the MCP, as Settings › Agents in
 * your designs does), then ask it to listen with `taste wait`. A cloud copy
 * only says where the comments go: agents run on the owner's computer.
 */

const LISTEN = 'Listen for my comments in Taste with taste wait. Address each batch I send, then wait again.';
const tilde = (p) => String(p || '').replace(/^\/Users\/[^/]+|^\/home\/[^/]+/, '~');

/** The agents Taste knows how to connect, each with its state and, when it can, a Connect button. */
function agentRows() {
  const box = h('div.conn-agents', {}, h('div.conn-agent', {}, h('span.conn-state', {}, 'Looking for agents…')));
  const draw = (agents) =>
    box.replaceChildren(
      ...agents.map((a) => {
        const on = a.registered;
        const connect = async (e) => {
          e.currentTarget.disabled = true;
          const r = await attempt(() => api('POST', '/api/home/agents', { name: a.name }));
          if (!r) return (e.currentTarget.disabled = false);
          toast(`${a.name}: ${r.result}. Restart it if it is running.`);
          draw(r.agents);
        };
        return h(
          'div.conn-agent',
          {},
          h('span', {}, a.name),
          !a.present ? h('span.conn-state', {}, 'Not installed') : on ? h('span.conn-state.is-on', {}, 'Connected') : h('button.btn.btn-line', { onclick: connect }, 'Connect'),
        );
      }),
    );
  attempt(() => api('GET', '/api/home/agents')).then((r) => (r ? draw(r.agents) : box.replaceChildren(h('div.conn-agent', {}, h('span.conn-state', {}, 'Open Settings › Agents in your designs to connect one.')))));
  return box;
}

function cloudHelp() {
  const { close } = dialog(
    'How comments reach the agent',
    h('p', {}, `Agents work on ${CLOUD.owner || 'the owner'}’s computer, in the project’s own folder. Send keeps the comments here, and their agent picks them up the next time it listens with taste wait.`),
    h('div.dialog-actions', {}, h('button.btn.btn-solid', { onclick: () => close() }, 'Done')),
  );
}

export function connectHelp() {
  if (CLOUD) return cloudHelp();
  const where = tilde(S.project?.repo);
  const { close } = dialog(
    'Connect an agent',
    h('p', {}, 'Your agent reads and changes these designs with Taste’s tools, and picks up the comments you send from here while it listens.'),
    h('h3.conn-step', {}, '1. Give it Taste’s tools'),
    agentRows(),
    h('p.conn-hint', {}, 'Restart an agent after you connect it. Settings › Agents in your designs does the same.'),
    h('h3.conn-step', {}, '2. Ask it to listen'),
    h('p', {}, 'Start it in ', h('code', {}, where || 'this project’s folder'), ' and tell it:'),
    h('div.conn-line', {}, h('code', {}, LISTEN), h('button.btn.btn-line', { onclick: () => copy(LISTEN, 'Copied. Paste it into your agent.') }, 'Copy')),
    h('p.conn-hint', {}, 'While it listens, the foot of this tab says Agent listening, and Send hands it the open comments at once. Until then, Send keeps them for the next time it listens, and Copy prompt puts them in one paste for any agent.'),
    h('div.dialog-actions', {}, h('button.btn.btn-solid', { onclick: () => close() }, 'Done')),
  );
}
