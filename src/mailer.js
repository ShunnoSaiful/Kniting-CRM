const nodemailer = require('nodemailer');
const settings = require('./settings');

// Mail details come from the Admin's Settings page. SMTP_URL and MAIL_FROM in the environment still work
// as a fallback. With neither, the message is printed to the server log (fine for development).
async function sendMail({ to, subject, text }) {
  const s = await settings.getAll();
  let transport = null;
  if (s.smtp_host) {
    transport = nodemailer.createTransport({
      host: s.smtp_host,
      port: Number(s.smtp_port) || (s.smtp_secure === 'true' ? 465 : 587),
      secure: s.smtp_secure === 'true',
      auth: s.smtp_user ? { user: s.smtp_user, pass: s.smtp_pass } : undefined,
    });
  } else if (process.env.SMTP_URL) {
    transport = nodemailer.createTransport(process.env.SMTP_URL);
  }
  if (!transport) {
    console.log(`[mail not sent: no mail server set]\nTo: ${to}\nSubject: ${subject}\n${text}`);
    return { sent: false };
  }
  await transport.sendMail({ from: s.mail_from || process.env.MAIL_FROM || 'no-reply@localhost', to, subject, text });
  return { sent: true };
}

module.exports = { sendMail };
