/**
 * Cloudflare Access stands in front of the relay's /auth path: a person
 * proves their email with a one-time code Cloudflare sends them, and Access
 * hands the relay a signed token in the Cf-Access-Jwt-Assertion header. This
 * checks that token: its signature against the team's public keys, its
 * audience (the Access application) and its age.
 *
 * ACCESS_TEAM is the team domain (`<team>.cloudflareaccess.com`, or just the
 * team's name) and ACCESS_AUD the application's audience tag. Both are the
 * relay's secrets, set with `wrangler secret put`.
 */

const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const part = (s) => JSON.parse(new TextDecoder().decode(b64url(s)));

/** `<team>.cloudflareaccess.com` from what the relay was given. */
export const teamDomain = (team) => {
  const t = String(team || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  return /^[a-z0-9-]+$/i.test(t) ? `${t}.cloudflareaccess.com` : t;
};

export const accessReady = (env) => !!(teamDomain(env.ACCESS_TEAM) && env.ACCESS_AUD);

let certs = { team: '', at: 0, keys: [] };

async function keysOf(team, fetcher, fresh) {
  if (!fresh && certs.team === team && Date.now() - certs.at < 3600e3) return certs.keys;
  const r = await fetcher(`https://${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error(`Cloudflare Access answered ${r.status} for the keys of ${team}.`);
  certs = { team, at: Date.now(), keys: (await r.json()).keys || [] };
  return certs.keys;
}

/** The email an Access token vouches for, lower-cased, or null when the token is not good. */
export async function accessEmail(token, env, fetcher = fetch) {
  const team = teamDomain(env.ACCESS_TEAM);
  if (!token || !team || !env.ACCESS_AUD) return null;
  const [h, p, s] = String(token).split('.');
  if (!h || !p || !s) return null;
  let head, body;
  try {
    head = part(h);
    body = part(p);
  } catch {
    return null;
  }
  if (head.alg !== 'RS256') return null;
  // Access turns its keys over now and then: a key not seen yet asks for the list again.
  let jwk = (await keysOf(team, fetcher)).find((k) => k.kid === head.kid);
  if (!jwk) jwk = (await keysOf(team, fetcher, true)).find((k) => k.kid === head.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const good = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
  if (!good) return null;
  const now = Date.now() / 1000;
  const aud = [].concat(body.aud || []);
  if (!aud.includes(env.ACCESS_AUD) || body.iss !== `https://${team}` || !(body.exp > now) || (body.nbf && body.nbf > now + 60)) return null;
  return typeof body.email === 'string' && body.email.includes('@') ? body.email.trim().toLowerCase() : null;
}
