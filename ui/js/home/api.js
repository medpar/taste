/** The dashboard's requests to its server, and folders as people read them. */

export const api = (method, url, body) =>
  fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => {
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(out.error || `${r.status}`);
    return out;
  });

/** A folder with the home folder as ~. */
export const tilde = (p) => p.replace(/^\/Users\/[^/]+|^\/home\/[^/]+/, '~');
