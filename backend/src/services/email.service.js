// Sends real email through Resend's HTTPS API (https://resend.com/docs/api-reference/emails/send-email).
// Needs RESEND_API_KEY and EMAIL_FROM (an address on a domain verified in Resend). Nothing is simulated:
// when the key is missing, sendEmail reports a failure instead of pretending the mail went out.
// Message text is never logged, only the recipient's domain and the error.

// RESEND_API_URL exists so automated tests can point the real sending code at a local fake mail server
const RESEND_URL = process.env.RESEND_API_URL || 'https://api.resend.com/emails';

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function appUrl() {
  // The frontend base URL used in email links: first entry of FRONTEND_URL, without a trailing slash
  const first = (process.env.APP_URL || process.env.FRONTEND_URL || 'http://localhost:5173').split(',')[0].trim();
  return first.replace(/\/+$/, '');
}

// Returns { ok: true, id } or { ok: false, error }. Never throws, so callers can record the failure and carry on.
async function sendEmail({ to, subject, text, html }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    const error = 'Email is not configured (RESEND_API_KEY / EMAIL_FROM missing)';
    console.error(`[email] not sent: ${error}`);
    return { ok: false, error };
  }

  try {
    const res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text, html }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = `Resend ${res.status}: ${data.message || data.name || 'request failed'}`;
      console.error(`[email] failed (${to.split('@')[1]}): ${error}`);
      return { ok: false, error };
    }
    return { ok: true, id: data.id };
  } catch (err) {
    console.error(`[email] failed (${to.split('@')[1]}): ${err.message}`);
    return { ok: false, error: err.message };
  }
}

// Shared layout so every email looks the same. `lines` are plain paragraphs; `button` is { label, url }.
function layout({ heading, lines, button }) {
  const paragraphs = lines.map((l) => `<p style="margin:0 0 14px;line-height:1.6">${escapeHtml(l)}</p>`).join('');
  const cta = button
    ? `<p style="margin:22px 0"><a href="${escapeHtml(button.url)}" style="background:#0638C9;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:700">${escapeHtml(button.label)}</a></p>
       <p style="margin:0 0 14px;font-size:12px;color:#62666F">If the button does not work, copy this link into your browser:<br>${escapeHtml(button.url)}</p>`
    : '';
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#111">
    <h2 style="margin:0 0 18px">${escapeHtml(heading)}</h2>${paragraphs}${cta}
    <p style="margin:24px 0 0;color:#62666F">Team Campus Cart</p></div>`;
}

function plain(lines, button) {
  return [...lines, ...(button ? [`${button.label}: ${button.url}`] : []), 'Team Campus Cart'].join('\n\n');
}

function sendVerificationEmail(user, token) {
  const url = `${appUrl()}/verify-email?token=${encodeURIComponent(token)}`;
  const lines = [
    `Hello ${user.name},`,
    'Please confirm that this is your Thapar email address to finish setting up your Campus Cart account. The link works once and expires in 24 hours.',
  ];
  const button = { label: 'Verify my email', url };
  return sendEmail({
    to: user.email,
    subject: 'Verify your Campus Cart email',
    text: plain(lines, button),
    html: layout({ heading: 'Verify your email', lines, button }),
  });
}

function sendWelcomeEmail(user) {
  const lines = [
    'Welcome to Campus Cart!',
    'Your account has been successfully registered.',
    `Registered email: ${user.email}`,
    'Thank you for joining Campus Cart, the marketplace built exclusively for the Thapar University community.',
    'You can now explore listings, connect with buyers and sellers, and discover great deals within your campus community. Once you have verified your email you can log in.',
    'Happy Shopping!',
  ];
  return sendEmail({
    to: user.email,
    subject: 'Welcome to Campus Cart – Registration Successful!',
    text: plain(lines),
    html: layout({ heading: 'Welcome to Campus Cart!', lines: lines.slice(1) }),
  });
}

function sendPasswordResetEmail(user, token) {
  const url = `${appUrl()}/reset-password?token=${encodeURIComponent(token)}`;
  const lines = [
    `Hello ${user.name},`,
    'We received a request to reset your Campus Cart password. The link works once and expires in 30 minutes.',
    'If you did not ask for this, you can ignore this email: your password stays the same.',
  ];
  const button = { label: 'Reset my password', url };
  return sendEmail({
    to: user.email,
    subject: 'Reset your Campus Cart password',
    text: plain(lines, button),
    html: layout({ heading: 'Reset your password', lines, button }),
  });
}

function sendNewMessageEmail({ recipient, productTitle, preview }) {
  const lines = [
    `Hello ${recipient.name},`,
    `You have received a new message regarding your listing: ${productTitle}.`,
    `Message preview: ${preview}`,
    'Log in to Campus Cart to view and reply to this conversation.',
  ];
  const button = { label: 'Open Campus Cart', url: `${appUrl()}/chat` };
  return sendEmail({
    to: recipient.email,
    subject: 'New Message – Campus Cart',
    text: plain(lines, button),
    html: layout({ heading: 'New message', lines, button }),
  });
}

function sendNewReplyEmail({ recipient, senderName, productTitle }) {
  const lines = [
    `Hello ${recipient.name},`,
    `${senderName} has replied to your conversation regarding ${productTitle}.`,
    'Log in to Campus Cart to view the latest reply.',
  ];
  const button = { label: 'Open Campus Cart', url: `${appUrl()}/chat` };
  return sendEmail({
    to: recipient.email,
    subject: 'New Reply – Campus Cart',
    text: plain(lines, button),
    html: layout({ heading: 'New reply', lines, button }),
  });
}

export {
  sendEmail,
  sendVerificationEmail,
  sendWelcomeEmail,
  sendPasswordResetEmail,
  sendNewMessageEmail,
  sendNewReplyEmail,
};
