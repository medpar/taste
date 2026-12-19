# Taste relay

The relay that shared Taste projects live on: a Cloudflare Worker with one
Durable Object per shared project. Each object runs Taste's own `core` and
`server` code over a file system kept in its SQLite storage (`src/memfs.js`),
so a shared canvas behaves like the local one.

You deploy it once, to your own Cloudflare account; the free plan is enough.
It needs Node 22.19 or newer.

```bash
npm install
npx wrangler login
npx wrangler deploy                 # prints the relay's address
openssl rand -base64 32             # a key for it
npx wrangler secret put SHARE_KEY   # paste the key
```

Then click **Share** in a Taste canvas and give it the address and the key.
How sharing works, for the people using it: the
[Sharing docs](https://medpar.github.io/taste/docs/sharing/).

### Accounts

Accounts (sign in with a one-time code by email, invite people, Shared with
you) use Cloudflare Access, free up to 50 people. Put a self-hosted Access
application with One-time PIN on the relay's host and the path `auth`, then:

```bash
npx wrangler secret put ACCESS_TEAM   # the Zero Trust team name
npx wrangler secret put ACCESS_AUD    # the application's Audience tag
```

The steps, with the dashboard's names:
[Sign in with one-time codes](https://medpar.github.io/taste/docs/sharing/#sign-in-with-one-time-codes).

## Working on it

```bash
printf 'SHARE_KEY=local-dev-key\nAUTH_DEV=1\n' > .dev.vars
npx wrangler dev --port 8787
```

Point a canvas at `http://127.0.0.1:8787` with the key `local-dev-key`.
`AUTH_DEV=1` replaces Access with a form that asks for an email, and only on
`127.0.0.1` or `localhost`: never set it on a deployed relay.
`npx wrangler deploy --dry-run` checks that it bundles.

| File | What it is |
| --- | --- |
| `src/worker.js` | Routes links (`/s/<room><key>/`) to their room; serves the canvas UI from `../ui`. |
| `src/room.js` | The Durable Object: the project's files, its API, its frames, the owner's sync. |
| `src/peers.js` | Who is here: pointers, selections, views, the agent's working marks. |
| `src/roles.js` | What a comment link and an edit link may do. |
| `src/auth.js` | Signing in through Access, sessions, the account API, pictures. |
| `src/access.js` | Checks the token Cloudflare Access signs. |
| `src/accounts.js` | The Durable Object of accounts: people, sessions, and which rooms each can open. |
| `src/members.js` | A room's access: anyone with a link, or only the emails invited. |
| `src/memfs.js` | A synchronous `fs` over memory and SQLite, in place of `node:fs`. |
| `src/node.js` | Node-style request and response objects for Taste's route handlers. |
