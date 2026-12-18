// Sign-in that works like Totally Gone Bananas:
//   1. enter your email  ->  we email a one-click sign-in link and a 6-digit code (Resend)
//   2. open the link or type the code  ->  signed in; a new email gets a new free account
//   3. admins and editors then enter a code from their authenticator app (set up once)
// A password sign-in stays available behind a small link for existing accounts.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { get, all, run } = require('./db');

const CODE_TTL_MIN = 15;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');

const INTENT_LEDE = {
  save: 'Sign in to save this recipe to your orchard.',
  join: 'Create a free account to save favorites, rate what you bake, and share your own apple wins.',
  rate: 'Create a free account to rate recipes, share tips, and track what you’ve cooked.',
  newsletter: 'You’re on the list. Create a free orchard to save recipes too.',
  share: 'Create a free account to share your favorite apple recipes with the bunch.',
  recipe: 'Create a free account to keep reading recipes. Your first one is on the house.'
};
const JOIN_INTENTS = new Set(['join', 'recipe', 'save', 'rate', 'share', 'newsletter']);

// ---------- TOTP (authenticator apps), RFC 6238, SHA-1, 30 s, 6 digits ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function base32Decode(str) {
  let bits = 0, value = 0; const out = [];
  for (const c of String(str).toUpperCase().replace(/[^A-Z2-7]/g, '')) { value = (value << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function totpAt(secret, step) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
// returns the matching time step (to block replays) or 0
function totpCheck(secret, code, lastStep) {
  const now = Math.floor(Date.now() / 30000);
  for (const s of [now, now - 1, now + 1]) {
    if (s <= Number(lastStep || 0)) continue;
    const a = Buffer.from(totpAt(secret, s)), b = Buffer.from(String(code));
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return s;
  }
  return 0;
}

module.exports = function mountAuth(app, h) {
  const { flash, track, safeNext, turnstileOk, siteUrl } = h;
  const secureCookie = process.env.NODE_ENV === 'production';
  const rememberHasAccount = res => res.cookie('ha', '1', { maxAge: 365 * 864e5, sameSite: 'lax', secure: secureCookie });
  const ipOf = req => String(req.headers['cf-connecting-ip'] || req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || req.ip || '').trim();

  // simple rate limit: at most `max` attempts per bucket in `mins` minutes
  async function limited(bucket, max, mins) {
    const row = await get(`SELECT COUNT(*)::int AS n FROM auth_attempts WHERE bucket = ? AND created_at > now() - (? || ' minutes')::interval`, bucket, String(mins));
    if (row && row.n >= max) return true;
    await run('INSERT INTO auth_attempts (bucket) VALUES (?)', bucket);
    if (Math.random() < 0.05) await run("DELETE FROM auth_attempts WHERE created_at < now() - interval '1 day'");
    return false;
  }

  async function sendSignInEmail(email, link, code) {
    const key = process.env.RESEND_API_KEY;
    if (!key) return { ok: false, error: 'Email sign-in isn’t switched on yet. Use “Sign in with a password” below for now.' };
    const from = process.env.RESEND_FROM || 'How You Like Them Apples <hello@howyoulikethemapples.com>';
    const html = `<!doctype html><html><body style="margin:0;background:#FEF1DA;font-family:Arial,Helvetica,sans-serif;color:#441401">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFF9EE;border:3px solid #441401;border-radius:18px">
<tr><td style="padding:28px 28px 8px;text-align:center"><img src="${siteUrl}/static/img/logo-small.png" width="96" height="96" alt="How You Like Them Apples"></td></tr>
<tr><td style="padding:8px 28px 0;text-align:center"><h1 style="margin:0 0 10px;font-size:24px">Come on in</h1>
<p style="margin:0 0 22px;font-size:16px;line-height:1.5">Tap the button to sign in. New here? The same button creates your free account.</p>
<a href="${link}" style="display:inline-block;background:#FB4225;color:#fff;text-decoration:none;font-weight:bold;padding:14px 26px;border-radius:999px;border:3px solid #441401;text-transform:uppercase;letter-spacing:.04em">Sign in</a>
<p style="margin:26px 0 6px;font-size:15px">Or enter this code on the sign-in page:</p>
<p style="margin:0 0 22px;font-size:32px;font-weight:bold;letter-spacing:8px">${code}</p>
<p style="margin:0 0 26px;font-size:13px;color:#7A4A33">The link and code expire in ${CODE_TTL_MIN} minutes. If you didn’t ask to sign in, you can ignore this email.</p>
</td></tr></table></td></tr></table></body></html>`;
    const text = `Sign in to How You Like Them Apples\n\nOpen this link: ${link}\n\nOr enter this code: ${code}\n\nThe link and code expire in ${CODE_TTL_MIN} minutes. If you didn’t ask to sign in, ignore this email.`;
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [email], subject: `Your sign-in code: ${code}`, html, text }),
        signal: AbortSignal.timeout(10000)
      });
      if (!r.ok) { console.error('Resend error', r.status, await r.text().catch(() => '')); return { ok: false, error: 'We couldn’t send the sign-in email right now. Please try again in a minute.' }; }
      return { ok: true };
    } catch (e) {
      console.error('Resend send failed', e);
      return { ok: false, error: 'We couldn’t send the sign-in email right now. Please try again in a minute.' };
    }
  }

  // find the account for this email, or create a free one
  async function accountFor(email) {
    const existing = await get('SELECT * FROM users WHERE lower(email) = lower(?)', email);
    if (existing) return { user: existing, created: false };
    const base = (email.split('@')[0].replace(/[^A-Za-z0-9_]/g, '').slice(0, 18) || 'apple').replace(/^_+/, '') || 'apple';
    let username = base.length >= 3 ? base : base + 'fan';
    for (let i = 0; await get('SELECT 1 FROM users WHERE lower(username) = lower(?)', username); i++) username = `${base}${Math.floor(100 + Math.random() * 9900)}`;
    const user = await get('INSERT INTO users (email, username, password_hash) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING *',
      email, username, bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10));
    return user ? { user, created: true } : { user: await get('SELECT * FROM users WHERE lower(email) = lower(?)', email), created: false };
  }

  // last step for every sign-in method
  async function finishSignIn(req, res, user, next, created, method) {
    rememberHasAccount(res);
    track(req, 'login_complete', { method });
    if (created) track(req, 'form_fill', { form_name: 'member_signup', method });
    const staff = user.role === 'admin' || user.role === 'editor';
    req.session.userId = user.id;
    req.session.mfaOk = false;
    if (staff) return res.redirect(`/login/mfa?next=${encodeURIComponent(next)}`);
    if (created) {
      flash(req, 'ok', `Welcome to the orchard, ${user.username}! Every recipe is unlocked now.`);
      return res.redirect(next === '/profile' ? '/profile?welcome=1' : next);
    }
    flash(req, 'ok', `Welcome back, ${user.username}!`);
    res.redirect(next);
  }

  const loginView = (req, res, extra) => {
    const intent = typeof req.query.intent === 'string' ? req.query.intent : (extra && extra.intent) || null;
    const lede = (intent && INTENT_LEDE[intent]) || 'Sign in to save recipes, rate what you cook, and share your own.';
    const hasAccount = res.locals.hasAccount;
    res.render('login', {
      title: 'Sign in', intent, lede, hasAccount,
      submitLabel: hasAccount || !JOIN_INTENTS.has(intent) ? 'Email me a sign-in link' : 'Email me a free join link',
      next: safeNext((extra && extra.next) || req.query.next), email: '', error: null, step: 'email', mode: 'email',
      failed: req.query.error === 'link',
      ...extra
    });
  };

  app.get('/login', (req, res) => {
    if (req.user && req.query.error !== 'link') return res.redirect(safeNext(req.query.next));
    const em = String(req.query.email || '').trim();
    loginView(req, res, { email: EMAIL_RE.test(em) && em.length <= 120 ? em : '', mode: req.query.password === '1' ? 'password' : 'email' });
  });

  // step 1: email me a link + code
  app.post('/login/email', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 120);
    const next = safeNext(req.body.next);
    const intent = String(req.body.intent || '') || null;
    const fail = (error, status = 400) => res.status(status).render('login', {
      title: 'Sign in', intent, lede: (intent && INTENT_LEDE[intent]) || 'Sign in to save recipes, rate what you cook, and share your own.',
      hasAccount: res.locals.hasAccount, submitLabel: res.locals.hasAccount || !JOIN_INTENTS.has(intent) ? 'Email me a sign-in link' : 'Email me a free join link',
      next, email, error, step: 'email', mode: 'email', failed: false
    });
    if (!EMAIL_RE.test(email)) return fail('Enter a valid email address.');
    if (!(await turnstileOk(req))) return fail('Please complete the captcha and try again.');
    if (await limited('send:' + email, 5, 15) || await limited('send-ip:' + ipOf(req), 20, 15)) return fail('Too many sign-in emails. Wait a few minutes and try again.', 429);

    const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
    const linkToken = crypto.randomBytes(32).toString('base64url');
    await run('UPDATE login_codes SET used_at = now() WHERE lower(email) = ? AND used_at IS NULL', email);
    await run(`INSERT INTO login_codes (email, code_hash, link_hash, next, expires_at) VALUES (?, ?, ?, ?, now() + interval '${CODE_TTL_MIN} minutes')`,
      email, sha(email + ':' + code), sha(linkToken), next);
    const sent = await sendSignInEmail(email, `${siteUrl}/auth/link?t=${linkToken}`, code);
    if (!sent.ok) return fail(sent.error, 503);
    req.session.loginEmail = email;
    track(req, 'sign_up_start', { method: 'email', intent: intent || undefined });
    track(req, 'form_fill', { form_name: 'login_email', intent: intent || undefined });
    res.render('login', { title: 'Check your email', intent, lede: '', hasAccount: res.locals.hasAccount, submitLabel: '', next, email, error: null, step: 'code', mode: 'email', failed: false });
  });

  // step 2a: the link in the email
  app.get('/auth/link', async (req, res) => {
    const t = String(req.query.t || '');
    const row = t ? await get('SELECT * FROM login_codes WHERE link_hash = ? AND used_at IS NULL AND expires_at > now()', sha(t)) : null;
    if (!row) return res.redirect('/login?error=link');
    await run('UPDATE login_codes SET used_at = now() WHERE id = ?', row.id);
    const { user, created } = await accountFor(row.email);
    if (!user) return res.redirect('/login?error=link');
    await finishSignIn(req, res, user, safeNext(row.next), created, 'email_link');
  });

  // step 2b: the 6-digit code
  app.post('/login/code', async (req, res) => {
    const email = String(req.body.email || req.session.loginEmail || '').trim().toLowerCase();
    const code = String(req.body.code || '').replace(/\s/g, '');
    const next = safeNext(req.body.next);
    const again = error => res.status(400).render('login', { title: 'Check your email', intent: null, lede: '', hasAccount: res.locals.hasAccount, submitLabel: '', next, email, error, step: 'code', mode: 'email', failed: false });
    if (!/^\d{6}$/.test(code)) return again('Enter the 6-digit code from your email.');
    if (await limited('code-ip:' + ipOf(req), 30, 15)) return again('Too many tries. Wait a few minutes and try again.');
    const row = await get('SELECT * FROM login_codes WHERE lower(email) = ? AND used_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1', email);
    if (!row) return again('That code has expired. Use a different email or request a new one.');
    if (row.attempts >= 5) { await run('UPDATE login_codes SET used_at = now() WHERE id = ?', row.id); return again('Too many wrong codes. Request a new one.'); }
    const ok = crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(sha(email + ':' + code)));
    if (!ok) { await run('UPDATE login_codes SET attempts = attempts + 1 WHERE id = ?', row.id); return again('That code doesn’t match. Check the email and try again.'); }
    await run('UPDATE login_codes SET used_at = now() WHERE id = ?', row.id);
    delete req.session.loginEmail;
    const { user, created } = await accountFor(email);
    await finishSignIn(req, res, user, safeNext(row.next || next), created, 'email_code');
  });

  // backup: password sign-in for existing accounts
  app.post('/login', async (req, res) => {
    const id = String(req.body.email || '').trim();
    const password = String(req.body.password || '');
    const next = safeNext(req.body.next);
    const failPw = (error, status = 401) => res.status(status).render('login', { title: 'Sign in', intent: null, lede: 'Sign in with your email or username and password.', hasAccount: res.locals.hasAccount, submitLabel: 'Email me a sign-in link', next, email: id, error, step: 'email', mode: 'password', failed: false });
    if (await limited('pw:' + id.toLowerCase(), 10, 15) || await limited('pw-ip:' + ipOf(req), 30, 15)) return failPw('Too many tries. Wait a few minutes and try again.', 429);
    const user = await get('SELECT * FROM users WHERE lower(email) = lower(?) OR lower(username) = lower(?)', id, id);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) return failPw('That email and password don’t match.');
    await finishSignIn(req, res, user, next, false, 'password');
  });
  // old join form posts here; send people to the email sign-in
  app.post('/join', (req, res) => res.redirect('/login?intent=join'));

  // ---------- authenticator step for admins and editors ----------
  async function mfaPage(req, res, error, status = 200) {
    const u = await get('SELECT id, email, username, role, totp_secret, totp_enabled FROM users WHERE id = ?', req.session.userId);
    if (!u) return res.redirect('/login');
    const next = safeNext(req.query.next || req.body && req.body.next);
    let qr = '', secret = '';
    if (!u.totp_enabled) {
      secret = u.totp_secret;
      if (!secret) { secret = base32Encode(crypto.randomBytes(20)); await run('UPDATE users SET totp_secret = ? WHERE id = ?', secret, u.id); }
      const uri = `otpauth://totp/${encodeURIComponent('How You Like Them Apples:' + u.email)}?secret=${secret}&issuer=${encodeURIComponent('How You Like Them Apples')}`;
      qr = await require('qrcode').toDataURL(uri, { margin: 1, width: 220 });
    }
    res.status(status).render('login-mfa', { title: 'Two-step check', setup: !u.totp_enabled, qr, secret: secret.replace(/(.{4})/g, '$1 ').trim(), next, error });
  }
  app.get('/login/mfa', (req, res) => {
    if (!req.session.userId) return res.redirect('/login');
    if (req.session.mfaOk) return res.redirect(safeNext(req.query.next, '/admin'));
    mfaPage(req, res, null);
  });
  app.post('/login/mfa', async (req, res) => {
    if (!req.session.userId) return res.redirect('/login');
    const u = await get('SELECT id, totp_secret, totp_enabled, totp_last_step FROM users WHERE id = ?', req.session.userId);
    const code = String(req.body.code || '').replace(/\s/g, '');
    req.query.next = req.body.next;
    if (await limited('mfa:' + u.id, 10, 15)) return mfaPage(req, res, 'Too many tries. Wait a few minutes and try again.', 429);
    const step = /^\d{6}$/.test(code) && u.totp_secret ? totpCheck(u.totp_secret, code, u.totp_last_step) : 0;
    if (!step) return mfaPage(req, res, 'That code doesn’t match. Check your authenticator app and try again.', 400);
    await run('UPDATE users SET totp_enabled = 1, totp_last_step = ? WHERE id = ?', step, u.id);
    req.session.mfaOk = true;
    flash(req, 'ok', u.totp_enabled ? 'You’re in.' : 'Authenticator set up. You’ll enter a code from it each time you sign in.');
    res.redirect(safeNext(req.body.next, '/admin'));
  });

  return { JOIN_INTENTS };
};
module.exports.totp = { base32Encode, totpAt, totpCheck };
