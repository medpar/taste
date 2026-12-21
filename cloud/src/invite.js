/**
 * The email that tells someone they were invited. It goes through Cloudflare
 * Email Sending (the `EMAIL` binding), from `MAIL_FROM` or, without it,
 * `noreply@` the relay's own host. The domain has to be onboarded in
 * Cloudflare: see the relay's README. A failure never undoes the invite: the
 * person is on the list either way, so the owner is told what went wrong.
 */

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const REASONS = {
  E_RECIPIENT_PLAN_RESTRICTED: 'Cloudflare’s free plan only sends to addresses verified in your account. Verify it there, or move to Workers Paid.',
  E_RECIPIENT_NOT_ALLOWED: 'Cloudflare does not allow this recipient yet: onboard the sender domain in Email Sending.',
  E_SENDER_DOMAIN_NOT_AVAILABLE: 'The sender domain is not onboarded in Cloudflare Email Sending. Set MAIL_FROM to an address on one that is.',
};

/** The address mail comes from. */
export const sender = (env, origin) => env.MAIL_FROM || `noreply@${new URL(origin).hostname}`;

/** Sends one invitation. Returns `{ok: true}` or `{ok: false, reason}`; never throws. */
export async function sendInvite(env, { to, role, project, owner, link, origin }) {
  if (!env.EMAIL) return { ok: false, reason: 'This relay cannot send email: it has no EMAIL binding. See the relay’s README.' };
  const may = role === 'edit' ? 'edit' : 'comment on';
  const who = owner || 'Someone';
  const url = origin + link;
  try {
    await env.EMAIL.send({
      to,
      from: { email: sender(env, origin), name: 'Taste' },
      subject: `${who} invited you to ${project || 'a project'} on Taste`,
      text: `${who} invited you to ${may} ${project || 'a project'} on Taste.\n\nOpen it: ${url}\n\nYou sign in with this email address (${to}) and get a one-time code. It then also shows under Shared with you.\n`,
      html: `<p>${esc(who)} invited you to ${may} <b>${esc(project || 'a project')}</b> on Taste.</p><p><a href="${esc(url)}">Open the project</a></p><p style="color:#666">You sign in with this email address (${esc(to)}) and get a one-time code. It then also shows under Shared with you.</p>`,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: REASONS[e?.code] || e?.message || 'The email could not be sent.' };
  }
}
