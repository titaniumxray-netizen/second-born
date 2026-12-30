import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { config, type ContactMode } from './config.js';

export type RiskLevel = 'low' | 'medium' | 'high';
export type EventLevel = 'info' | 'action' | 'sentinel' | 'warn' | 'error';

export interface SettingsRow {
  id: string;
  agent_active: boolean;
  default_contact_mode: ContactMode;
  ignore_groups: boolean;
  sentinel_llm_check: boolean;
  persona: string;
  whatsapp_status: string;
  whatsapp_qr: string | null;
  whatsapp_pairing_code: string | null;
  active_provider: string;
  active_model: string;
  last_heartbeat_at: string;
  updated_at: string;
}

export interface ContactRow {
  id: string;
  name: string;
  mode: ContactMode;
  relationship: string;
  notes: string;
  last_message_at: string;
  created_at: string;
}

export interface MessageRow {
  id: string;
  contact_id: string;
  role: 'contact' | 'assistant' | 'owner' | 'system';
  body: string;
  channel: string;
  provider?: string | null;
  approved_by_owner: boolean;
  created_at: string;
}

export interface ApprovalRow {
  id: string;
  contact_id: string;
  contact_name: string;
  incoming_text: string;
  draft_reply: string;
  final_reply?: string | null;
  risk: RiskLevel;
  reasons: string[];
  status: 'pending' | 'approved' | 'rejected' | 'sent' | 'failed';
  provider: string;
  model: string;
  created_at: string;
  resolved_at?: string | null;
}

export interface FactRow {
  id: string;
  fact: string;
  category: string;
  created_at: string;
}

export interface TaskRow {
  id: string;
  title: string;
  contact_id: string | null;
  status: 'open' | 'done';
  created_at: string;
}

export interface EventRow {
  id: string;
  level: EventLevel;
  message: string;
  details: Record<string, unknown>;
  created_at: string;
}

interface LocalDb {
  settings: SettingsRow;
  contacts: Record<string, ContactRow>;
  messages: MessageRow[];
  approvals: ApprovalRow[];
  facts: FactRow[];
  tasks: TaskRow[];
  events: EventRow[];
}

function nowIso() {
  return new Date().toISOString();
}

function loadDefaultPersona(): string {
  try {
    if (fs.existsSync(config.personaPath)) {
      return fs.readFileSync(config.personaPath, 'utf8');
    }
  } catch {
    // ignore
  }
  return '# Second Born — Persona\nKeep replies concise, natural, and true to my style.';
}

/**
 * Unified DataStore:
 *  - Uses Supabase PostgreSQL when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are provided.
 *  - Seamlessly falls back to a local JSON file during offline/unit testing.
 */
export class DataStore {
  public readonly supabase: SupabaseClient | null;
  public readonly mode: 'supabase' | 'local';
  private localPath: string;
  private local: LocalDb;

  constructor(options?: { forceLocalPath?: string; defaultContactMode?: ContactMode }) {
    const useSupabase =
      !options?.forceLocalPath && Boolean(config.supabaseUrl && config.supabaseServiceKey);
    this.mode = useSupabase ? 'supabase' : 'local';
    this.supabase = useSupabase
      ? createClient(config.supabaseUrl, config.supabaseServiceKey, {
          auth: { persistSession: false },
        })
      : null;

    this.localPath = options?.forceLocalPath || config.localStatePath;
    this.local = {
      settings: {
        id: 'primary',
        agent_active: config.agentActive,
        default_contact_mode: options?.defaultContactMode || config.defaultContactMode,
        ignore_groups: config.ignoreGroups,
        sentinel_llm_check: config.sentinelLlmCheck,
        persona: loadDefaultPersona(),
        whatsapp_status: 'simulator_ready',
        whatsapp_qr: null,
        whatsapp_pairing_code: null,
        active_provider: config.aiProvider,
        active_model:
          config.aiProvider === 'gemini'
            ? config.geminiModel
            : config.aiProvider === 'groq'
              ? config.groqModel
              : 'mock-local',
        last_heartbeat_at: nowIso(),
        updated_at: nowIso(),
      },
      contacts: {},
      messages: [],
      approvals: [],
      facts: [
        {
          id: 'fact-init',
          fact: 'Second Born starts in Approve First mode for unknown contacts until you mark trusted chats as Auto.',
          category: 'system',
          created_at: nowIso(),
        },
      ],
      tasks: [],
      events: [],
    };

    if (this.mode === 'local') {
      this.loadLocal();
    }
  }

  private loadLocal() {
    try {
      if (fs.existsSync(this.localPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.localPath, 'utf8'));
        this.local = { ...this.local, ...parsed };
      } else {
        this.saveLocal();
      }
    } catch {
      this.saveLocal();
    }
  }

  private saveLocal() {
    try {
      fs.mkdirSync(path.dirname(this.localPath), { recursive: true });
      const tmp = `${this.localPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.local, null, 2), 'utf8');
      fs.renameSync(tmp, this.localPath);
    } catch (err) {
      console.error('[store] Failed saving local state:', (err as Error).message);
    }
  }

  async getSettings(): Promise<SettingsRow> {
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('agent_settings')
        .select('*')
        .eq('id', 'primary')
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (data) return data as SettingsRow;
      const { data: inserted, error: insertErr } = await this.supabase
        .from('agent_settings')
        .insert({ id: 'primary', persona: loadDefaultPersona() })
        .select()
        .single();
      if (insertErr) throw new Error(insertErr.message);
      return inserted as SettingsRow;
    }
    return this.local.settings;
  }

  async updateSettings(patch: Partial<SettingsRow>): Promise<SettingsRow> {
    const cleanPatch = { ...patch, updated_at: nowIso() };
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('agent_settings')
        .upsert({ id: 'primary', ...cleanPatch }, { onConflict: 'id' })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as SettingsRow;
    }
    this.local.settings = { ...this.local.settings, ...cleanPatch };
    this.saveLocal();
    return this.local.settings;
  }

  async heartbeat(): Promise<void> {
    try {
      await this.updateSettings({ last_heartbeat_at: nowIso() });
    } catch (err) {
      console.warn('[store] Heartbeat skipped:', (err as Error).message);
    }
  }

  async ensureContact(contactId: string, name: string): Promise<ContactRow> {
    const settings = await this.getSettings();
    const displayName = name.trim() || contactId;
    if (this.supabase) {
      const { data: existing } = await this.supabase
        .from('contacts')
        .select('*')
        .eq('id', contactId)
        .maybeSingle();
      if (existing) {
        const updatePayload: Partial<ContactRow> = { last_message_at: nowIso() };
        if (existing.name === contactId && displayName !== contactId) {
          updatePayload.name = displayName;
        }
        const { data: updated, error } = await this.supabase
          .from('contacts')
          .update(updatePayload)
          .eq('id', contactId)
          .select()
          .single();
        if (error) throw new Error(error.message);
        return updated as ContactRow;
      }
      const { data: created, error } = await this.supabase
        .from('contacts')
        .insert({
          id: contactId,
          name: displayName,
          mode: settings.default_contact_mode,
          last_message_at: nowIso(),
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return created as ContactRow;
    }

    if (!this.local.contacts[contactId]) {
      this.local.contacts[contactId] = {
        id: contactId,
        name: displayName,
        mode: settings.default_contact_mode,
        relationship: '',
        notes: '',
        last_message_at: nowIso(),
        created_at: nowIso(),
      };
    } else if (this.local.contacts[contactId].name === contactId && displayName !== contactId) {
      this.local.contacts[contactId].name = displayName;
    }
    this.local.contacts[contactId].last_message_at = nowIso();
    this.saveLocal();
    return this.local.contacts[contactId];
  }

  async updateContact(contactId: string, patch: Partial<Pick<ContactRow, 'name' | 'mode' | 'relationship' | 'notes'>>): Promise<ContactRow> {
    await this.ensureContact(contactId, patch.name || contactId);
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('contacts')
        .update(patch)
        .eq('id', contactId)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as ContactRow;
    }
    this.local.contacts[contactId] = { ...this.local.contacts[contactId], ...patch };
    this.saveLocal();
    return this.local.contacts[contactId];
  }

  async listContacts(): Promise<ContactRow[]> {
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('contacts')
        .select('*')
        .order('last_message_at', { ascending: false })
        .limit(100);
      if (error) throw new Error(error.message);
      return (data || []) as ContactRow[];
    }
    return Object.values(this.local.contacts).sort((a, b) =>
      b.last_message_at.localeCompare(a.last_message_at),
    );
  }

  async addMessage(input: Omit<MessageRow, 'id' | 'created_at'>): Promise<MessageRow> {
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('messages')
        .insert(input)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as MessageRow;
    }
    const row: MessageRow = { id: crypto.randomUUID(), created_at: nowIso(), ...input };
    this.local.messages.push(row);
    if (this.local.messages.length > 500) {
      this.local.messages.splice(0, this.local.messages.length - 500);
    }
    this.saveLocal();
    return row;
  }

  async getHistory(contactId: string, limit = 16): Promise<MessageRow[]> {
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('messages')
        .select('*')
        .eq('contact_id', contactId)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw new Error(error.message);
      return ((data || []) as MessageRow[]).reverse();
    }
    return this.local.messages.filter((m) => m.contact_id === contactId).slice(-limit);
  }

  async createApproval(
    input: Omit<ApprovalRow, 'id' | 'created_at' | 'resolved_at' | 'status'>,
  ): Promise<ApprovalRow> {
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('approvals')
        .insert({ ...input, status: 'pending' })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as ApprovalRow;
    }
    const row: ApprovalRow = {
      id: crypto.randomUUID(),
      status: 'pending',
      created_at: nowIso(),
      resolved_at: null,
      ...input,
    };
    this.local.approvals.unshift(row);
    this.saveLocal();
    return row;
  }

  async getApproval(id: string): Promise<ApprovalRow | null> {
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('approvals')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data || null) as ApprovalRow | null;
    }
    return this.local.approvals.find((a) => a.id === id) || null;
  }

  async resolveApproval(
    id: string,
    status: ApprovalRow['status'],
    finalReply?: string,
  ): Promise<ApprovalRow> {
    const patch: Partial<ApprovalRow> = { status, resolved_at: nowIso() };
    if (finalReply !== undefined) patch.final_reply = finalReply;
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('approvals')
        .update(patch)
        .eq('id', id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as ApprovalRow;
    }
    const found = this.local.approvals.find((a) => a.id === id);
    if (!found) throw new Error('Approval not found');
    Object.assign(found, patch);
    this.saveLocal();
    return found;
  }

  async listApprovals(status?: ApprovalRow['status']): Promise<ApprovalRow[]> {
    if (this.supabase) {
      let query = this.supabase
        .from('approvals')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(60);
      if (status) query = query.eq('status', status);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return (data || []) as ApprovalRow[];
    }
    return status
      ? this.local.approvals.filter((a) => a.status === status)
      : this.local.approvals;
  }

  async listFacts(): Promise<FactRow[]> {
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('memory_facts')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw new Error(error.message);
      return (data || []) as FactRow[];
    }
    return this.local.facts;
  }

  async addFact(fact: string, category = 'general'): Promise<FactRow> {
    const cleaned = fact.trim();
    if (!cleaned) throw new Error('Fact cannot be empty');
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('memory_facts')
        .insert({ fact: cleaned, category })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as FactRow;
    }
    const row: FactRow = { id: crypto.randomUUID(), fact: cleaned, category, created_at: nowIso() };
    this.local.facts.unshift(row);
    this.saveLocal();
    return row;
  }

  async deleteFact(id: string): Promise<void> {
    if (this.supabase) {
      const { error } = await this.supabase.from('memory_facts').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return;
    }
    this.local.facts = this.local.facts.filter((f) => f.id !== id);
    this.saveLocal();
  }

  async listTasks(): Promise<TaskRow[]> {
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('tasks')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw new Error(error.message);
      return (data || []) as TaskRow[];
    }
    return this.local.tasks;
  }

  async addTask(title: string, contactId: string | null = null): Promise<TaskRow> {
    const cleaned = title.trim();
    if (!cleaned) throw new Error('Task title cannot be empty');
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('tasks')
        .insert({ title: cleaned, contact_id: contactId, status: 'open' })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as TaskRow;
    }
    const row: TaskRow = {
      id: crypto.randomUUID(),
      title: cleaned,
      contact_id: contactId,
      status: 'open',
      created_at: nowIso(),
    };
    this.local.tasks.unshift(row);
    this.saveLocal();
    return row;
  }

  async toggleTask(id: string): Promise<TaskRow> {
    const existing = (await this.listTasks()).find((t) => t.id === id);
    if (!existing) throw new Error('Task not found');
    const nextStatus = existing.status === 'open' ? 'done' : 'open';
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('tasks')
        .update({ status: nextStatus })
        .eq('id', id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as TaskRow;
    }
    existing.status = nextStatus;
    this.saveLocal();
    return existing;
  }

  async logEvent(level: EventLevel, message: string, details: Record<string, unknown> = {}): Promise<void> {
    if (this.supabase) {
      await this.supabase.from('events').insert({ level, message, details });
      return;
    }
    this.local.events.unshift({
      id: crypto.randomUUID(),
      level,
      message,
      details,
      created_at: nowIso(),
    });
    if (this.local.events.length > 120) this.local.events.length = 120;
    this.saveLocal();
  }

  async listEvents(limit = 40): Promise<EventRow[]> {
    if (this.supabase) {
      const { data, error } = await this.supabase
        .from('events')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw new Error(error.message);
      return (data || []) as EventRow[];
    }
    return this.local.events.slice(0, limit);
  }

  async getSnapshot() {
    const [settings, contacts, approvals, facts, tasks, events] = await Promise.all([
      this.getSettings(),
      this.listContacts(),
      this.listApprovals(),
      this.listFacts(),
      this.listTasks(),
      this.listEvents(40),
    ]);
    return { storeMode: this.mode, settings, contacts, approvals, facts, tasks, events };
  }
}
