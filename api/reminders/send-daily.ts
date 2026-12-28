import crypto from 'crypto';
import nodemailer from 'nodemailer';

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

interface ReminderCustomerInput {
  name: string;
  balance: number;
  jerrycansOwed: number;
  promisedDate: string;
  isOverdue: boolean;
  owesOverLimit: boolean;
  pastPromisedDate: boolean;
  daysPastDue: number;
}

function buildReminderEmail(input: {
  today: string;
  totalOwed: number;
  totalCredit: number;
  totalCansOwed: number;
  flagged: ReminderCustomerInput[];
}) {
  const rows = input.flagged
    .map((c) => {
      const reasons: string[] = [];
      if (c.owesOverLimit) reasons.push('Over KSh 100');
      if (c.pastPromisedDate) reasons.push(`${c.daysPastDue}d past ${c.promisedDate}`);
      return `
        <tr>
          <td style="padding:10px 12px;border-bottom:1px solid #e6dadc;font-weight:700;color:#11477D;">${escapeHtml(c.name)}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e6dadc;font-weight:700;color:#AE2525;text-align:right;">KSh ${Math.round(c.balance).toLocaleString('en-KE')}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e6dadc;color:#8F6300;">${escapeHtml(reasons.join(' · ') || 'Follow up')}</td>
        </tr>`;
    })
    .join('');

  const html = `
    <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#E6EFEF;padding:20px;color:#1E1E1E;">
      <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:2px solid #1E1E1E;border-radius:16px;padding:20px;">
        <h1 style="margin:0 0 4px;font-size:24px;color:#155FA8;">majimaji</h1>
        <p style="margin:0 0 16px;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#785200;font-weight:700;">
          Morning water book reminder · ${escapeHtml(input.today)}
        </p>
        <div style="display:flex;gap:12px;margin-bottom:16px;">
          <div style="flex:1;padding:12px;border:1.5px solid #1E1E1E;border-radius:10px;background:#FDECEC;">
            <div style="font-size:11px;text-transform:uppercase;color:#AE2525;font-weight:700;">Total owed</div>
            <div style="font-size:22px;font-weight:800;color:#7F1B1B;">KSh ${Math.round(input.totalOwed).toLocaleString('en-KE')}</div>
          </div>
          <div style="flex:1;padding:12px;border:1.5px solid #1E1E1E;border-radius:10px;background:#EAF4EE;">
            <div style="font-size:11px;text-transform:uppercase;color:#246144;font-weight:700;">Cans owed</div>
            <div style="font-size:22px;font-weight:800;color:#1A4B34;">${Math.round(input.totalCansOwed)}</div>
          </div>
        </div>
        ${
          input.flagged.length
            ? `<table style="width:100%;border-collapse:collapse;font-size:14px;">
                <thead>
                  <tr>
                    <th style="text-align:left;padding:8px 12px;border-bottom:2px solid #1E1E1E;color:#11477D;">Customer</th>
                    <th style="text-align:right;padding:8px 12px;border-bottom:2px solid #1E1E1E;color:#11477D;">Owes</th>
                    <th style="text-align:left;padding:8px 12px;border-bottom:2px solid #1E1E1E;color:#11477D;">Reason</th>
                  </tr>
                </thead>
                <tbody>${rows}</tbody>
              </table>`
            : `<p style="font-size:14px;color:#246144;font-weight:700;">All clear today. No overdue accounts or debts over KSh 100.</p>`
        }
        <p style="margin:18px 0 0;font-size:12px;color:#4B4742;">
          Total advance credit held: KSh ${Math.round(input.totalCredit).toLocaleString('en-KE')}. Daily schedule: 07:00 Africa/Nairobi.
        </p>
      </div>
    </div>
  `;

  const textLines = [
    `Majimaji Morning Reminder (${input.today})`,
    `Total owed: KSh ${Math.round(input.totalOwed)}`,
    `Total credit held: KSh ${Math.round(input.totalCredit)}`,
    `Total jerrycans owed to customers: ${Math.round(input.totalCansOwed)}`,
    '',
    ...(input.flagged.length
      ? input.flagged.map((c) => {
          const reasons: string[] = [];
          if (c.owesOverLimit) reasons.push('over KSh 100');
          if (c.pastPromisedDate) reasons.push(`${c.daysPastDue}d past ${c.promisedDate}`);
          return `- ${c.name}: Owes KSh ${Math.round(c.balance)} (${reasons.join(', ')})`;
        })
      : ['All clear today — no overdue customers or debts over KSh 100.']),
  ];

  return {
    subject: input.flagged.length
      ? `Majimaji (${input.today}): ${input.flagged.length} to follow up · KSh ${Math.round(input.totalOwed)} owed`
      : `Majimaji (${input.today}): All clear · KSh ${Math.round(input.totalOwed)} owed`,
    text: textLines.join('\n'),
    html,
  };
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const user = (process.env.GMAIL_USER || '').trim();
    const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
    const recipients = (process.env.ADMIN_EMAILS || '')
      .split(',')
      .map((e) => e.trim())
      .filter((e) => e.includes('@'));
    const cronSecret = (process.env.CRON_SECRET || '').trim();

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body ?? {};
    const authHeader = String(req.headers.authorization || '');
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const isInAppTrigger = body?.mode === 'manual_test';

    if (cronSecret) {
      const tokenValid = bearerToken && safeEqual(bearerToken, cronSecret);
      if (!tokenValid && !isInAppTrigger) {
        return res.status(401).json({ error: 'Unauthorized reminder request.' });
      }
      if (isInAppTrigger && !tokenValid) {
        const origin = String(req.headers.origin || '');
        const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
        const sameOrigin = origin && host && origin.includes(host);
        if (!sameOrigin && req.headers['x-requested-with'] !== 'Majimaji-App') {
          return res.status(403).json({ error: 'Origin check failed.' });
        }
      }
    }

    if (!user || !pass || recipients.length === 0) {
      return res.status(503).json({
        error: 'Email reminders need GMAIL_USER, GMAIL_APP_PASSWORD, and ADMIN_EMAILS set in Environment Variables.',
      });
    }

    const summary = body?.summary ?? {};
    const today =
      typeof summary.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(summary.today)
        ? summary.today
        : new Date().toISOString().slice(0, 10);
    const totalOwed = Math.max(0, Number(summary.totalOwed) || 0);
    const totalCredit = Math.max(0, Number(summary.totalCredit) || 0);
    const totalCansOwed = Math.max(0, Number(summary.totalCansOwed) || 0);
    const flagged: ReminderCustomerInput[] = Array.isArray(summary.flagged)
      ? summary.flagged.slice(0, 100).map((item: Record<string, unknown>) => ({
          name: String(item.name || 'Customer').slice(0, 80),
          balance: Math.max(0, Number(item.balance) || 0),
          jerrycansOwed: Math.max(0, Number(item.jerrycansOwed) || 0),
          promisedDate: String(item.promisedDate || '').slice(0, 16),
          isOverdue: Boolean(item.isOverdue),
          owesOverLimit: Boolean(item.owesOverLimit),
          pastPromisedDate: Boolean(item.pastPromisedDate),
          daysPastDue: Math.max(0, Math.round(Number(item.daysPastDue) || 0)),
        }))
      : [];

    const mail = buildReminderEmail({ today, totalOwed, totalCredit, totalCansOwed, flagged });

    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass },
    });

    await transporter.sendMail({
      from: `Majimaji Water Book <${user}>`,
      to: recipients.join(', '),
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });

    return res.status(200).json({
      ok: true,
      sentAt: new Date().toISOString(),
      recipientCount: recipients.length,
      subject: mail.subject,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Reminder email error:', msg);
    return res.status(502).json({
      error: 'Failed to send reminder email. Verify Gmail address and App Password in Environment Variables.',
    });
  }
}
