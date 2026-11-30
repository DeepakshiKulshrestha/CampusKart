// Local-only fake of Resend's send endpoint. Point the backend at it and every email the app "sends"
// is printed here (with its links) instead of going out, so you can click verification / reset links
// without a verified domain.
//
//   terminal 1:  npm run dev:mailbox
//   backend/.env: RESEND_API_URL=http://127.0.0.1:4010/emails  RESEND_API_KEY=re_dev  EMAIL_FROM=Campus Cart <dev@example.com>
import http from 'node:http';

const PORT = Number(process.env.MAILBOX_PORT || 4010);
let count = 0;

http
  .createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const m = JSON.parse(body);
        count += 1;
        console.log(`\n──────── email #${count} ────────`);
        console.log(`To:      ${m.to?.join(', ')}`);
        console.log(`Subject: ${m.subject}`);
        console.log(`\n${m.text}\n`);
      } catch {
        console.log('[mailbox] received something that was not JSON');
      }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ id: `dev_${count}` }));
    });
  })
  .listen(PORT, '127.0.0.1', () => console.log(`Dev mailbox listening on http://127.0.0.1:${PORT}/emails. Emails print below.`));
