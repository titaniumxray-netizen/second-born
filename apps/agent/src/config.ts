import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Works from both src/ (tsx) and dist/src/ (compiled)
export const AGENT_ROOT = fs.existsSync(path.resolve(__dirname, '../data'))
  ? path.resolve(__dirname, '..')
  : path.resolve(__dirname, '../..');
export const DATA_DIR = path.join(AGENT_ROOT, 'data');

function loadDotEnv(filePath: string) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadDotEnv(path.join(AGENT_ROOT, '.env'));

const parseBool = (val: string | undefined, fallback: boolean) =>
  val === undefined || val === ''
    ? fallback
    : ['true', '1', 'yes', 'on'].includes(val.toLowerCase());

const parseNum = (val: string | undefined, fallback: number) => {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};

export type ContactMode = 'auto' | 'approve' | 'ignore';

const rawDefaultMode = process.env.DEFAULT_CONTACT_MODE || 'approve';
const defaultContactMode: ContactMode =
  rawDefaultMode === 'auto' || rawDefaultMode === 'ignore' ? rawDefaultMode : 'approve';

export const config = {
  port: parseNum(process.env.PORT, 10000),
  host: process.env.HOST || '0.0.0.0',
  apiSecret: process.env.AGENT_API_SECRET || '',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  whatsappMode: (process.env.WHATSAPP_MODE || 'simulator').toLowerCase() as 'baileys' | 'simulator',
  agentActive: parseBool(process.env.AGENT_ACTIVE, true),
  defaultContactMode,
  ignoreGroups: parseBool(process.env.IGNORE_GROUPS, true),
  commandPrefix: process.env.COMMAND_PREFIX || '!',
  replyDelayMinMs: parseNum(process.env.REPLY_DELAY_MIN_MS, 1800),
  replyDelayMaxMs: parseNum(process.env.REPLY_DELAY_MAX_MS, 4200),
  aiProvider: (process.env.AI_PROVIDER || 'gemini').toLowerCase() as 'gemini' | 'groq' | 'mock',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
  geminiFastModel: process.env.GEMINI_FAST_MODEL || 'gemini-3.5-flash-lite',
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
  sentinelLlmCheck: parseBool(process.env.SENTINEL_LLM_CHECK, true),
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  personaPath: path.join(DATA_DIR, 'persona.md'),
  localStatePath: path.join(DATA_DIR, 'local_state.json'),
  localAuthDir: path.join(DATA_DIR, 'local_auth'),
};
