import { Router } from 'express';
import { wrap } from '../util.js';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import crypto from 'crypto';
import { one, query } from '../db/pool.js';
import { signToken, setAuthCookie, clearAuthCookie, requireAuth, normaliseRole } from '../auth.js';
import { sendMail, mailConfigured } from '../mailer.js';

const router = Router();

// Brute-force protection on login
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in 15 minutes.' }
});

router.post('/login', loginLimiter, wrap(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

  const user = await one('SELECT * FROM users WHERE email = $1', [email.toLowerCase().trim()]);
  if (!user) return res.status(401).json({ error: 'Invalid email or password' });
  if (user.active === false) return res.status(401).json({ error: 'This login has been switched off. Speak to your admin.' });
  if (!user.password_hash) return res.status(401).json({ error: 'This login has not been set up yet. Use the invite link you were sent, or ask for a new one.' });

  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: 'Invalid email or password' });

  const role = normaliseRole(user.role);
  const token = signToken({ ...user, role });
  setAuthCookie(res, token);
  query('UPDATE users SET last_login = now() WHERE id = $1', [user.id]).catch(() => {});
  res.json({ user: { id: user.id, name: user.name, email: user.email, role } });
}));

// Forgot password. Emails a one-hour link to the set-password page (the same
// one-shot token an invite uses, so no extra tables). The answer is identical
// whether or not the email has a login, so the form cannot be used to find
// out who has an account, and the old password keeps working until a new
// one is actually set.
const RESET_MINUTES = 60;
const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in 15 minutes.' }
});

function baseUrl(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  return `${proto}://${req.get('host')}`;
}

async function sendReset(email, base) {
  if (!mailConfigured()) { console.warn('[forgot] reset requested but email is not configured'); return; }
  const user = await one('SELECT id, name, email, active FROM users WHERE email = $1', [email]);
  if (!user || user.active === false) return;
  const token = crypto.randomBytes(24).toString('base64url');
  const expires = new Date(Date.now() + RESET_MINUTES * 60 * 1000);
  await query('UPDATE users SET invite_token = $1, invite_expires = $2 WHERE id = $3', [token, expires, user.id]);
  const link = `${base}/invite.html?t=${token}&reset=1`;
  const r = await sendMail({
    to: user.email,
    subject: 'Reset your GRS Safety password',
    text: `Hi ${user.name},\n\nSomeone asked to reset the password for your GRS Safety portal login. Choose a new one here:\n\n${link}\n\nThe link works for ${RESET_MINUTES} minutes and can only be used once. If this was not you, ignore this email and your password stays as it is.\n\nGRS Safety, run by Safety Simplified Ltd`
  });
  if (!r.ok) console.error('[forgot] reset email failed:', r.error);
}

router.post('/forgot', forgotLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Enter your email address first' });
  // Answer straight away; the lookup and email carry on in the background
  sendReset(email, baseUrl(req)).catch(e => console.error('[forgot]', e.message));
  res.json({ ok: true });
});

// Logged-in user changes their own password
router.post('/change-password', requireAuth, wrap(async (req, res) => {
  const { current, password } = req.body || {};
  if (!current || !password) return res.status(400).json({ error: 'Current and new password required' });
  if (String(password).length < 8) return res.status(400).json({ error: 'New password needs to be at least 8 characters' });
  const user = await one('SELECT id, password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!user || !user.password_hash) return res.status(401).json({ error: 'Session expired' });
  const ok = await bcrypt.compare(current, user.password_hash);
  if (!ok) return res.status(401).json({ error: 'Current password is wrong' });
  await query('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(password, 10), user.id]);
  res.json({ ok: true });
}));

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export default router;
