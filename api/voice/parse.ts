import { GoogleGenAI } from '@google/genai';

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

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: 'Voice AI is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets (or Vercel Environment Variables).',
      });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body ?? {};
    const { audioBase64, mimeType, knownCustomers, today } = body;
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
    const refDate =
      typeof today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(today)
        ? today
        : new Date().toISOString().slice(0, 10);

    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const audioAi = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const transcription = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        { type: 'audio', data: cleanBase64, mime_type: cleanMime },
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

    const parsed = JSON.parse((extraction.output_text || '{}').trim());

    return res.status(200).json({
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
        error: 'Please check your GEMINI_API_KEY in Settings > Secrets (or Vercel Environment Variables).',
      });
    }
    return res.status(502).json({
      error: 'Could not process voice note right now. Please try again or fill manually.',
    });
  }
}
