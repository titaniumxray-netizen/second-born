import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

export const isMobileSupabaseReady = Boolean(url && anonKey);
export const supabase = isMobileSupabaseReady ? createClient(url, anonKey) : null;

export const WEB_API_BASE = (process.env.EXPO_PUBLIC_WEB_API_URL || '').replace(/\/$/, '');

export async function callAgentViaWeb(path: string, method = 'POST', body?: Record<string, unknown>) {
  if (!WEB_API_BASE) {
    throw new Error('Set EXPO_PUBLIC_WEB_API_URL in apps/mobile/.env');
  }
  const res = await fetch(`${WEB_API_BASE}/api/agent/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
