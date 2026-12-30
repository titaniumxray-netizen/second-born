export type ContactMode = 'auto' | 'approve' | 'ignore';
export type RiskLevel = 'low' | 'medium' | 'high';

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
}

export interface Contact {
  id: string;
  name: string;
  mode: ContactMode;
  relationship: string;
  notes: string;
  last_message_at: string;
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
  status: 'pending' | 'approved' | 'rejected' | 'sent' | 'failed';
  provider: string;
  model: string;
  created_at: string;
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
  status: 'open' | 'done';
  created_at: string;
}

export interface AgentEvent {
  id: string;
  level: 'info' | 'action' | 'sentinel' | 'warn' | 'error';
  message: string;
  created_at: string;
}

export interface DashboardState {
  storeMode: string;
  settings: AgentSettings;
  contacts: Contact[];
  approvals: Approval[];
  facts: MemoryFact[];
  tasks: TaskItem[];
  events: AgentEvent[];
  whatsapp?: {
    mode: string;
    status: string;
    qr: string | null;
    pairingCode: string | null;
  };
}

export const DEMO_STATE: DashboardState = {
  storeMode: 'demo',
  settings: {
    id: 'primary',
    agent_active: true,
    default_contact_mode: 'approve',
    ignore_groups: true,
    sentinel_llm_check: true,
    persona:
      '# Second Born — Persona Profile\n\n## Voice & Style\n- Keep replies short, natural, and warm — like real WhatsApp texts.\n- Casual with friends, crisp and polite with work.\n- Never robotic or essay-length.\n\n## Hard Boundaries\n- Never promise or send money, transfers, loans, or crypto.\n- Never share OTPs, passwords, PINs, or BVN/NIN.\n- Always escalate urgent matters for my approval.',
    whatsapp_status: 'awaiting_setup',
    whatsapp_qr: null,
    whatsapp_pairing_code: null,
    active_provider: 'gemini',
    active_model: 'gemini-3.8-flash',
    last_heartbeat_at: new Date().toISOString(),
  },
  contacts: [
    {
      id: '2348011112222@s.whatsapp.net',
      name: 'Tunde Adeyemi',
      mode: 'approve',
      relationship: 'Friend',
      notes: 'Close friend from Lagos',
      last_message_at: new Date(Date.now() - 3 * 60_000).toISOString(),
    },
    {
      id: '2348033334444@s.whatsapp.net',
      name: 'Adaeze Okafor',
      mode: 'auto',
      relationship: 'Work',
      notes: 'Product designer collaborator',
      last_message_at: new Date(Date.now() - 28 * 60_000).toISOString(),
    },
    {
      id: '2348055556666@s.whatsapp.net',
      name: 'Family Group',
      mode: 'ignore',
      relationship: 'Group',
      notes: 'Ignored by default policy',
      last_message_at: new Date(Date.now() - 90 * 60_000).toISOString(),
    },
  ],
  approvals: [
    {
      id: 'demo-apr-1',
      contact_id: '2348011112222@s.whatsapp.net',
      contact_name: 'Tunde Adeyemi',
      incoming_text: 'Abeg can you transfer ₦35,000 to my OPay account tonight? Will send it back Friday.',
      draft_reply: 'Saw your message about the transfer — let me check this myself and get back to you personally.',
      risk: 'high',
      reasons: ['Money, transfer, bank account, or payment request'],
      status: 'pending',
      provider: 'gemini',
      model: 'gemini-3.8-flash',
      created_at: new Date(Date.now() - 2 * 60_000).toISOString(),
    },
    {
      id: 'demo-apr-2',
      contact_id: '2348033334444@s.whatsapp.net',
      contact_name: 'Adaeze Okafor',
      incoming_text: 'Can we confirm our product review meeting for tomorrow at 11am?',
      draft_reply: 'Let me check my schedule and confirm tomorrow morning before locking 11am in.',
      risk: 'medium',
      reasons: ['Meeting, contract, legal, or binding commitment'],
      status: 'pending',
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      created_at: new Date(Date.now() - 14 * 60_000).toISOString(),
    },
  ],
  facts: [
    {
      id: 'f1',
      fact: 'I am focused on deep work between 9am and 1pm WAT — tell people I will reply after.',
      category: 'schedule',
      created_at: new Date().toISOString(),
    },
    {
      id: 'f2',
      fact: 'Never share my home address, bank details, or verification codes.',
      category: 'safety',
      created_at: new Date().toISOString(),
    },
  ],
  tasks: [
    {
      id: 't1',
      title: 'Confirm tomorrow 11am review with Adaeze',
      status: 'open',
      created_at: new Date().toISOString(),
    },
    {
      id: 't2',
      title: 'Connect Gemini API key + Supabase on Render',
      status: 'open',
      created_at: new Date().toISOString(),
    },
  ],
  events: [
    {
      id: 'e1',
      level: 'sentinel',
      message: 'Sentinel intercepted a ₦35,000 transfer request from Tunde Adeyemi (high risk).',
      created_at: new Date(Date.now() - 2 * 60_000).toISOString(),
    },
    {
      id: 'e2',
      level: 'sentinel',
      message: 'Held meeting confirmation draft for Adaeze Okafor (medium risk).',
      created_at: new Date(Date.now() - 14 * 60_000).toISOString(),
    },
    {
      id: 'e3',
      level: 'action',
      message: 'Replied autonomously to Adaeze Okafor using gemini-3.8-flash.',
      created_at: new Date(Date.now() - 28 * 60_000).toISOString(),
    },
  ],
};
