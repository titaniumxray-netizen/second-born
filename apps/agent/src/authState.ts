import type { SupabaseClient } from '@supabase/supabase-js';
import {
  BufferJSON,
  initAuthCreds,
  proto,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataTypeMap,
} from '@whiskeysockets/baileys';

/**
 * Stores Baileys multi-device WhatsApp auth keys in Supabase Postgres
 * (`public.whatsapp_auth_keys`), so free cloud servers without persistent disks
 * (like Render Free) keep your WhatsApp session alive across restarts.
 */
export async function useSupabaseAuthState(supabase: SupabaseClient): Promise<{
  state: AuthenticationState;
  saveCreds: () => Promise<void>;
  clearAuth: () => Promise<void>;
}> {
  const writeData = async (key: string, data: unknown) => {
    const serialized = JSON.parse(JSON.stringify(data, BufferJSON.replacer));
    const { error } = await supabase
      .from('whatsapp_auth_keys')
      .upsert(
        { key, value: serialized, updated_at: new Date().toISOString() },
        { onConflict: 'key' },
      );
    if (error) {
      console.error(`[authState] Failed to write key "${key}":`, error.message);
    }
  };

  const readData = async (key: string) => {
    const { data, error } = await supabase
      .from('whatsapp_auth_keys')
      .select('value')
      .eq('key', key)
      .maybeSingle();
    if (error || !data) return null;
    return JSON.parse(JSON.stringify(data.value), BufferJSON.reviver);
  };

  const removeData = async (key: string) => {
    await supabase.from('whatsapp_auth_keys').delete().eq('key', key);
  };

  const creds: AuthenticationCreds = (await readData('creds')) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const result: { [id: string]: SignalDataTypeMap[T] } = {};
          await Promise.all(
            ids.map(async (id) => {
              let value = await readData(`${type}-${id}`);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              if (value) result[id] = value;
            }),
          );
          return result;
        },
        set: async (data) => {
          const tasks: Promise<void>[] = [];
          for (const category of Object.keys(data) as Array<keyof SignalDataTypeMap>) {
            const entries = data[category];
            if (!entries) continue;
            for (const id of Object.keys(entries)) {
              const value = entries[id];
              const key = `${category}-${id}`;
              tasks.push(value ? writeData(key, value) : removeData(key));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: () => writeData('creds', creds),
    clearAuth: async () => {
      await supabase.from('whatsapp_auth_keys').delete().neq('key', '');
    },
  };
}
