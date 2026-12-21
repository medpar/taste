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
npm run deploy                      # prints the relay's address
openssl rand -base64 32             # a key for it
npx wrangler secret put SHARE_KEY   # paste the key
```

Then click **Share** in a Taste canvas and give it the address and the key.
Signed in as one of its owners, Taste also keeps a private copy of every
project here, and the relay's front page lists them:
[Cloud copies](https://medpar.github.io/taste/docs/sharing/#cloud-copies).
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

### Invitation emails

Inviting someone emails them the link, through Cloudflare Email Sending (the
`EMAIL` binding in `wrangler.toml`). In the dashboard, under Compute › Email
Service, onboard your domain, then set the sender:

```bash
npx wrangler secret put MAIL_FROM   # e.g. taste@example.com, on that domain
```

The free plan only sends to addresses verified in your account; Workers Paid
sends to anyone. When an email fails, the invite still saves and the Share
dialog says why.

### Locking it down

```bash
npx wrangler secret put OWNERS           # the emails that may share projects here
npx wrangler secret put DEFAULT_ACCESS   # invited: new projects start invite-only
npx wrangler secret delete SHARE_KEY     # once you share signed in
```

Your own domain, and no `workers.dev` address, go in `deploy.local.toml`
(git ignores it), which `npm run deploy` puts before `wrangler.toml`:

```toml
workers_dev = false
preview_urls = false
routes = [{ pattern = "taste.example.com", custom_domain = true }]
```

Every answer carries headers that keep other sites from framing the canvas;
plain HTTP is sent to HTTPS; `LIMIT_SIGNIN` and `LIMIT_ALL` cap requests a
minute from one address; and `/account` takes only Taste's bearer token, so a
script in a shared screen cannot read or change the account of whoever opens
it. [Lock your relay down](https://medpar.github.io/taste/docs/sharing/#lock-your-relay-down)
has the reasons.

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
| `src/room.js` | The Durable Object: the project's files, its API, its frames. |
| `src/owner.js` | What the owner's Taste asks of its room: files in batches on its socket (or by HTTP when big), new links, a new name, removal. |
| `src/home.js` | The relay's front page: your projects and the ones shared with you, once signed in, each with what its room says about it (`Room.summary`). |
| `src/home-page.js` | Its markup: Taste's own dashboard, drawn with the same stylesheets from `../ui`. |
| `src/peers.js` | Who is here: pointers, selections, views, the agent's working marks. |
| `src/roles.js` | What a comment link and an edit link may do. |
| `src/auth.js` | Signing in through Access, sessions, the account API, pictures. |
| `src/access.js` | Checks the token Cloudflare Access signs. |
| `src/accounts.js` | The Durable Object of accounts: people, sessions, and which rooms each can open. |
| `src/members.js` | A room's access: anyone with a link, or only the emails invited. |
| `deploy.sh` | `npm run deploy`: adds your `deploy.local.toml`, if any, to `wrangler.toml`. |
| `src/memfs.js` | A synchronous `fs` over memory and SQLite, in place of `node:fs`. |
| `src/node.js` | Node-style request and response objects for Taste's route handlers. |
