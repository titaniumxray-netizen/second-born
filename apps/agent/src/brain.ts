import { config } from './config.js';
import type { ContactRow, FactRow, MessageRow, RiskLevel } from './store.js';

export interface BrainResponse {
  text: string;
  provider: string;
  model: string;
}

function buildSystemPrompt(params: {
  persona: string;
  contact: Pick<ContactRow, 'id' | 'name' | 'relationship' | 'notes'>;
  facts: FactRow[];
}) {
  const factBlock = params.facts.length
    ? params.facts.map((f) => `- ${f.fact}`).join('\n')
    : '- (No long-term facts saved yet.)';

  const contactBlock = [
    `Name: ${params.contact.name || params.contact.id}`,
    params.contact.relationship ? `Relationship: ${params.contact.relationship}` : null,
    params.contact.notes ? `Notes: ${params.contact.notes}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  return [
    'You are Second Born, acting on behalf of your owner on WhatsApp.',
    'Write ONE natural WhatsApp reply. Do not wrap in quotes. Keep it concise (1-3 sentences).',
    'Follow the persona and hard boundaries strictly:',
    params.persona,
    `Active Memory facts:\n${factBlock}`,
    `Current contact:\n${contactBlock}`,
  ].join('\n\n');
}

function generateMockReply(incomingText: string, contactName: string): string {
  const text = incomingText.toLowerCase();
  const first = (contactName || 'there').split(/\s+/)[0];

  if (/\b(otp|code|password|pin|bvn|nin)\b/.test(text)) {
    return "I can't share codes or passwords — I've flagged this for me to check directly.";
  }
  if (/\b(send|transfer|money|acct|account|borrow|loan|pay|opay|kuda)\b/.test(text)) {
    return "Saw your message about money/payment — I'll review this myself and reply personally.";
  }
  if (/\b(are you a bot|are you ai|is this ai)\b/.test(text)) {
    return "This is Second Born, an AI assistant helping handle messages while I'm away. I can flag anything urgent.";
  }
  if (/\b(hi|hello|hey|sup|yo|good morning|good afternoon|good evening)\b/.test(text)) {
    return `Hey ${first}! I'm away from my phone right now, what's up?`;
  }
  if (/\b(call|free|meet|tonight|tomorrow|today)\b/.test(text)) {
    return `Let me check my schedule and get back to you shortly, ${first}.`;
  }
  return `Got your message, ${first} — I'm tied up at the moment, I'll follow up once I'm free.`;
}

async function callGemini(params: {
  model: string;
  systemPrompt: string;
  history: MessageRow[];
  incomingText: string;
}): Promise<string> {
  if (!config.geminiApiKey) throw new Error('GEMINI_API_KEY is not configured');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

  const contents = params.history.map((m) => ({
    role: m.role === 'assistant' || m.role === 'owner' ? 'model' : 'user',
    parts: [{ text: m.body }],
  }));
  contents.push({ role: 'user', parts: [{ text: params.incomingText }] });

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: params.systemPrompt }] },
      contents,
      generationConfig: { temperature: 0.7, maxOutputTokens: 260 },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini (${params.model}) HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const reply = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!reply) throw new Error(`Gemini (${params.model}) returned empty content`);
  return reply;
}

async function callGroq(params: {
  model: string;
  systemPrompt: string;
  history: MessageRow[];
  incomingText: string;
}): Promise<string> {
  if (!config.groqApiKey) throw new Error('GROQ_API_KEY is not configured');
  const messages = [
    { role: 'system', content: params.systemPrompt },
    ...params.history.map((m) => ({
      role: m.role === 'assistant' || m.role === 'owner' ? 'assistant' : 'user',
      content: m.body,
    })),
    { role: 'user', content: params.incomingText },
  ];

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.groqApiKey}`,
    },
    body: JSON.stringify({
      model: params.model,
      messages,
      temperature: 0.7,
      max_tokens: 260,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Groq (${params.model}) HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const reply = data.choices?.[0]?.message?.content?.trim();
  if (!reply) throw new Error(`Groq (${params.model}) returned empty content`);
  return reply;
}

/**
 * Generates a reply with automatic free-tier fallback:
 *   1. Gemini primary (gemini-3.8-flash)
 *   2. Gemini fast fallback (gemini-3.5-flash-lite)
 *   3. Groq fallback (if GROQ_API_KEY is set)
 */
export async function generateReply(params: {
  persona: string;
  contact: Pick<ContactRow, 'id' | 'name' | 'relationship' | 'notes'>;
  facts: FactRow[];
  history: MessageRow[];
  incomingText: string;
}): Promise<BrainResponse> {
  const systemPrompt = buildSystemPrompt(params);

  if (config.aiProvider === 'mock' || (!config.geminiApiKey && !config.groqApiKey)) {
    return {
      text: generateMockReply(params.incomingText, params.contact.name),
      provider: 'mock',
      model: 'mock-local',
    };
  }

  const attempts: Array<{ provider: string; model: string; run: () => Promise<string> }> = [];

  if (config.aiProvider === 'groq' && config.groqApiKey) {
    attempts.push({
      provider: 'groq',
      model: config.groqModel,
      run: () => callGroq({ model: config.groqModel, systemPrompt, history: params.history, incomingText: params.incomingText }),
    });
  }

  if (config.geminiApiKey) {
    attempts.push({
      provider: 'gemini',
      model: config.geminiModel,
      run: () => callGemini({ model: config.geminiModel, systemPrompt, history: params.history, incomingText: params.incomingText }),
    });
    if (config.geminiFastModel && config.geminiFastModel !== config.geminiModel) {
      attempts.push({
        provider: 'gemini',
        model: config.geminiFastModel,
        run: () => callGemini({ model: config.geminiFastModel, systemPrompt, history: params.history, incomingText: params.incomingText }),
      });
    }
  }

  if (config.aiProvider !== 'groq' && config.groqApiKey) {
    attempts.push({
      provider: 'groq',
      model: config.groqModel,
      run: () => callGroq({ model: config.groqModel, systemPrompt, history: params.history, incomingText: params.incomingText }),
    });
  }

  let lastError: Error | null = null;
  for (const attempt of attempts) {
    try {
      const text = await attempt.run();
      return { text, provider: attempt.provider, model: attempt.model };
    } catch (err) {
      lastError = err as Error;
      console.warn(`[brain] Fallback after ${attempt.provider}/${attempt.model} failed:`, lastError.message);
    }
  }

  throw lastError || new Error('No AI provider succeeded.');
}

/**
 * Second-pass Sentinel AI check using Gemini Flash-Lite.
 */
export async function runSentinelLlmReview(params: {
  enabled: boolean;
  incomingText: string;
  draftReply: string;
}): Promise<{ risk: RiskLevel; reason: string } | null> {
  if (!params.enabled || !config.geminiApiKey || config.aiProvider === 'mock') {
    return null;
  }

  try {
    const prompt = [
      'You are Sentinel, a strict safety reviewer for an autonomous WhatsApp assistant.',
      'Classify risk as JSON ONLY: {"risk":"low"|"medium"|"high","reason":"short reason"}.',
      'Flag medium/high for money, bank details, OTPs, passwords, emergencies, privacy leaks, or major commitments.',
      `Incoming message: ${params.incomingText}`,
      `Draft reply: ${params.draftReply}`,
    ].join('\n');

    const raw = await callGemini({
      model: config.geminiFastModel,
      systemPrompt: 'Respond with valid JSON only.',
      history: [],
      incomingText: prompt,
    });

    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]) as { risk?: string; reason?: string };
    if (parsed.risk === 'low' || parsed.risk === 'medium' || parsed.risk === 'high') {
      return { risk: parsed.risk, reason: String(parsed.reason || 'Flagged by Sentinel AI') };
    }
  } catch (err) {
    console.warn('[sentinel] LLM review skipped:', (err as Error).message);
  }
  return null;
}
