export default function handler(_req: any, res: any) {
  const user = (process.env.GMAIL_USER || '').trim();
  const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  const recipients = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim())
    .filter((e) => e.includes('@'));
  const cronSecret = (process.env.CRON_SECRET || '').trim();

  res.status(200).json({
    configured: Boolean(user && pass && recipients.length > 0),
    hasGmailUser: Boolean(user),
    hasAppPassword: Boolean(pass),
    recipientCount: recipients.length,
    hasCronSecret: Boolean(cronSecret),
    schedule: '07:00 Africa/Nairobi (04:00 UTC)',
  });
}
