import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import nodemailer from 'nodemailer';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Shared Gemini client for structured JSON extraction
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta Gemini client for audio transcription (gemini-3.5-transcribe)
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/webm;codecs=opus',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/ogg;codecs=opus',
]);

function normalizeMime(raw: string): string {
  const clean = String(raw || '').split(';')[0].trim().toLowerCase();
  if (clean === 'audio/m4a' || clean === 'audio/x-m4a') return 'audio/mp4';
  if (clean === 'audio/x-wav') return 'audio/wav';
  return clean;
}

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

function getEmailConfig() {
  const user = (process.env.GMAIL_USER || '').trim();
  const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  const recipients = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim())
    .filter((e) => e.includes('@'));
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  return { user, pass, recipients, cronSecret };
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
    <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#FAF0F2;padding:20px;color:#1E1E1E;">
      <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:2px solid #1E1E1E;border-radius:16px;padding:20px;">
        <h1 style="margin:0 0 4px;font-size:24px;color:#155FA8;">majimaji</h1>
        <p style="margin:0 0 16px;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#8F6300;font-weight:700;">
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
        <p style="margin:18px 0 0;font-size:12px;color:#5A4B45;">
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

async function createServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'majimaji' });
  });

  // ── Gemini Voice Entry Parser (Two-Stage: Transcribe → Structured JSON) ──
  app.post('/api/voice/parse', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({
          error: 'Voice AI is not configured yet. Please check GEMINI_API_KEY in Settings > Secrets.',
        });
      }

      const { audioBase64, mimeType, knownCustomers, today } = req.body ?? {};
      if (typeof audioBase64 !== 'string' || !audioBase64.trim()) {
        return res.status(400).json({ error: 'Missing recorded audio.' });
      }
      if (audioBase64.length > 9_000_000) {
        return res.status(413).json({ error: 'Recording is too long. Please keep voice notes under 60 seconds.' });
      }

      const rawMime = typeof mimeType === 'string' ? mimeType.trim().toLowerCase() : 'audio/webm';
      if (!ALLOWED_AUDIO_MIMES.has(rawMime) && !ALLOWED_AUDIO_MIMES.has(normalizeMime(rawMime))) {
        return res.status(400).json({ error: `Unsupported audio format: ${rawMime}` });
      }
      const cleanMime = normalizeMime(rawMime);

      const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, '');
      const customerList = Array.isArray(knownCustomers)
        ? knownCustomers
            .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
            .slice(0, 120)
        : [];
      const refDate = typeof today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(today)
        ? today
        : new Date().toISOString().slice(0, 10);

      // Stage 1: Accurate Swahili / English / mixed transcription via gemini-3.5-transcribe
      const transcription = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: cleanBase64,
            mime_type: cleanMime,
          },
          {
            type: 'text',
            text:
              'Transcribe this Kenyan Nairobi water shop voice note verbatim. ' +
              'It may be in English, Swahili, or a mix (e.g., "mitungi" means jerrycans, "hakulipa" means did not pay, "akalipa" means paid, "shilingi" means KSh). ' +
              `Known customer names include: ${customerList.join(', ') || 'none'}. Output only the transcript text.`,
          },
        ],
        store: false,
      });

      const transcript = (transcription.output_text || '').trim();
      if (!transcript) {
        return res.status(422).json({
          error: 'Could not hear clear speech. Please speak closer to the mic or fill manually.',
        });
      }

      // Stage 2: Strict structured extraction via gemini-helium (app applies pricing rules!)
      const extraction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You extract structured water ledger fields from a short English, Swahili, or mixed Nairobi voice note. ' +
          'NEVER calculate water charges or balances — extract only what the speaker explicitly stated. ' +
          'Swahili guide: "mitungi" = jerrycans, "akachota/alichota/amechukua" = took jerrycans, ' +
          '"hakulipa" = paid 0 (note: "hakulipa 20" means did NOT pay, so amountPaid = 0!), ' +
          '"akalipa/alilipa" = paid, "in advance / mbele / advance" = advance payment (isAdvance = true), ' +
          '"kesho" = tomorrow, "jumatatu/jumanne/etc" = next weekday relative to today. ' +
          `Today is ${refDate}. Known customers: ${JSON.stringify(customerList)}. ` +
          'If a customer name is missing, unclear, or could match multiple customers, explain in ambiguityNote instead of guessing.',
        input: `Transcript: "${transcript}"`,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              customerName: {
                type: 'string',
                description: 'Spoken customer name or number (e.g. "Mama Lucy", "Number 12"). Empty string if unclear.',
              },
              jerrycansTaken: {
                type: 'integer',
                description: 'Number of jerrycans taken (0 if payment/advance only).',
              },
              amountPaid: {
                type: 'number',
                description: 'Cash actually paid in KSh (0 if unpaid or "hakulipa").',
              },
              isAdvance: {
                type: 'boolean',
                description: 'True if the speaker explicitly says the payment is in advance.',
              },
              promisedDate: {
                type: 'string',
                description: 'Promised payment date as YYYY-MM-DD if stated, otherwise empty string.',
              },
              description: {
                type: 'string',
                description: 'Short clear English note summarizing what happened.',
              },
              ambiguityNote: {
                type: 'string',
                description: 'Short question if anything important is missing, unclear, or matches multiple customers; otherwise empty string.',
              },
            },
            required: [
              'customerName',
              'jerrycansTaken',
              'amountPaid',
              'isAdvance',
              'promisedDate',
              'description',
              'ambiguityNote',
            ],
          },
        },
      });

      const rawJson = (extraction.output_text || '{}').trim();
      const parsed = JSON.parse(rawJson);

      return res.json({
        transcript,
        parsed: {
          customerName: typeof parsed.customerName === 'string' ? parsed.customerName.trim().slice(0, 80) : '',
          jerrycansTaken: Math.max(0, Math.min(500, Math.round(Number(parsed.jerrycansTaken) || 0))),
          amountPaid: Math.max(0, Math.min(500000, Number(parsed.amountPaid) || 0)),
          isAdvance: Boolean(parsed.isAdvance),
          promisedDate:
            typeof parsed.promisedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.promisedDate)
              ? parsed.promisedDate
              : '',
          description: typeof parsed.description === 'string' ? parsed.description.trim().slice(0, 200) : '',
          ambiguityNote: typeof parsed.ambiguityNote === 'string' ? parsed.ambiguityNote.trim().slice(0, 200) : '',
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('Voice parse error:', msg);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        return res.status(429).json({
          error: 'Voice AI quota reached. Please use manual entry for now or check your Gemini plan.',
        });
      }
      if (msg.includes('401') || msg.includes('403') || msg.includes('API_KEY_INVALID')) {
        return res.status(403).json({
          error: 'Please check your GEMINI_API_KEY in Settings > Secrets.',
        });
      }
      return res.status(502).json({
        error: 'Could not process voice note right now. Please try again or fill manually.',
      });
    }
  });

  // ── Daily Email Reminder Status (never exposes secret values) ─────────
  app.get('/api/reminders/status', (_req, res) => {
    const cfg = getEmailConfig();
    res.json({
      configured: Boolean(cfg.user && cfg.pass && cfg.recipients.length > 0),
      hasGmailUser: Boolean(cfg.user),
      hasAppPassword: Boolean(cfg.pass),
      recipientCount: cfg.recipients.length,
      hasCronSecret: Boolean(cfg.cronSecret),
      schedule: '07:00 Africa/Nairobi (04:00 UTC)',
    });
  });

  // ── Send Daily Reminder Email (Cron or Admin Trigger) ──────────────────
  app.post('/api/reminders/send-daily', async (req, res) => {
    try {
      const cfg = getEmailConfig();
      const authHeader = String(req.headers.authorization || '');
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const isInAppTrigger = req.body?.mode === 'manual_test';

      // Enforce CRON_SECRET when called as scheduled cron, or always if not manual_test
      if (cfg.cronSecret) {
        const tokenValid = bearerToken && safeEqual(bearerToken, cfg.cronSecret);
        if (!tokenValid && !isInAppTrigger) {
          return res.status(401).json({ error: 'Unauthorized reminder request.' });
        }
        // For in-app manual test, verify same-origin host match
        if (isInAppTrigger && !tokenValid) {
          const origin = String(req.headers.origin || '');
          const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
          const sameOrigin = origin && host && origin.includes(host);
          if (!sameOrigin && req.headers['x-requested-with'] !== 'Majimaji-App') {
            return res.status(403).json({ error: 'Origin check failed.' });
          }
        }
      }

      if (!cfg.user || !cfg.pass || cfg.recipients.length === 0) {
        return res.status(503).json({
          error:
            'Email reminders need GMAIL_USER, GMAIL_APP_PASSWORD, and ADMIN_EMAILS set in Settings > Secrets.',
        });
      }

      const summary = req.body?.summary ?? {};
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
        auth: {
          user: cfg.user,
          pass: cfg.pass,
        },
      });

      await transporter.sendMail({
        from: `Majimaji Water Book <${cfg.user}>`,
        to: cfg.recipients.join(', '),
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      });

      return res.json({
        ok: true,
        sentAt: new Date().toISOString(),
        recipientCount: cfg.recipients.length,
        subject: mail.subject,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('Reminder email error:', msg);
      return res.status(502).json({
        error: 'Failed to send reminder email. Verify Gmail address and App Password in Secrets.',
      });
    }
  });

  // ── Vite Dev Middleware / Production Static SPA ────────────────────────
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Majimaji server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start Majimaji server:', err);
  process.exit(1);
});
