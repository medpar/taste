/**
 * The dashboard in the Mac app asks the app to open windows and folder
 * pickers; in a browser it does the same through the server.
 */

export const isNative = () => document.documentElement.classList.contains('native') && !!window.webkit?.messageHandlers?.taste;

/** Sends a message to the Mac app: {type: 'open' | 'choose' | 'reveal', ...}. */
export const post = (msg) => window.webkit.messageHandlers.taste.postMessage(msg);

/** The app calls this after it opened or created a design, so the list shows it. */
window.tasteHome = { reload: () => window.dispatchEvent(new Event('taste-home-reload')) };
