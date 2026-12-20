/**
 * The files of the script every screen loads as /frame-agent.js, in order:
 * the look (motion and themes), shaders, placing elements, the player's rules
 * and clicks, and the agent that answers the canvas. The server and the relay
 * both serve it from this list.
 */
export const FRAME_SCRIPTS = ['look.js', 'shaders.js', 'place.js', 'rules.js', 'play.js', 'agent.js'];
