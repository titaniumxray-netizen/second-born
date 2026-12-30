export type ContactMode = 'auto' | 'approve' | 'ignore';
export type RiskLevel = 'low' | 'medium' | 'high';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'sent' | 'failed';
export type EventLevel = 'info' | 'action' | 'sentinel' | 'warn' | 'error';

export interface AgentSettings {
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

export interface Contact {
  id: string;
  name: string;
  mode: ContactMode;
  relationship: string;
  notes: string;
  last_message_at: string;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  contact_id: string;
  role: 'contact' | 'assistant' | 'owner' | 'system';
  body: string;
  channel: string;
  provider?: string | null;
  approved_by_owner: boolean;
  created_at: string;
}

export interface Approval {
  id: string;
  contact_id: string;
  contact_name: string;
  incoming_text: string;
  draft_reply: string;
  final_reply?: string | null;
  risk: RiskLevel;
  reasons: string[];
  status: ApprovalStatus;
  provider: string;
  model: string;
  created_at: string;
  resolved_at?: string | null;
}

export interface MemoryFact {
  id: string;
  fact: string;
  category: string;
  created_at: string;
}

export interface TaskItem {
  id: string;
  title: string;
  contact_id: string | null;
  status: 'open' | 'done';
  created_at: string;
}

export interface AgentEvent {
  id: string;
  level: EventLevel;
  message: string;
  details: Record<string, unknown>;
  created_at: string;
}
