import { getAccess, setAccess } from '../core/relay.js';
import { readAccount } from '../core/account.js';
import { writeCloud } from '../core/share.js';
import { TasteError } from '../core/util.js';
import { readJson } from './respond.js';

const shared = (ctx) => {
  if (!ctx.host.share || ctx.host.share.private) throw new TasteError('This project is not shared.');
  return ctx.host.share;
};
/** Pictures are paths on the relay: the canvas here needs the whole address. */
const whole = (share, r) => ({ ...r, members: (r.members || []).map((m) => ({ ...m, pic: m.pic ? share.relay + m.pic : null })) });

/** The canvas's Share dialog. Only this machine reaches these. */
export const shareRoutes = {
  'GET /api/share': (ctx) => ctx.host.info(),
  'POST /api/share': async (ctx, req) => {
    const b = await readJson(req);
    writeCloud({ relay: b.relay, key: b.key, name: b.name });
    if (!ctx.host.share || ctx.host.share.private) await ctx.host.begin(b.name);
    return ctx.host.info();
  },
  'PATCH /api/share': async (ctx, req) => {
    const b = await readJson(req);
    if (typeof b.name === 'string') writeCloud({ name: b.name });
    if (Array.isArray(b.renew) && ctx.host.share) await ctx.host.renew(b.renew.filter((r) => r === 'edit' || r === 'comment'));
    return ctx.host.info();
  },
  'DELETE /api/share': async (ctx) => {
    await ctx.host.end();
    return ctx.host.info();
  },
  // Who may open the links: anyone who has one, or only the people invited by email.
  'GET /api/share/access': async (ctx) => whole(shared(ctx), await getAccess(shared(ctx))),
  'PUT /api/share/access': async (ctx, req) => {
    const b = await readJson(req);
    if (b.mode === 'invited' && !readAccount()) throw new TasteError('Sign in first: the people you invite sign in with their email too.');
    return whole(shared(ctx), await setAccess(shared(ctx), { mode: b.mode, add: b.add, remove: b.remove }));
  },
};
