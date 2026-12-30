-- =====================================================================
-- Second Born — Supabase PostgreSQL Schema
-- Paste this into Supabase Dashboard -> SQL Editor -> Run
-- =====================================================================

create extension if not exists pgcrypto;

-- 1. Agent Settings (single-row config synced live across Web, Mobile & Agent)
create table if not exists public.agent_settings (
  id text primary key default 'primary',
  agent_active boolean not null default true,
  default_contact_mode text not null default 'approve' check (default_contact_mode in ('auto', 'approve', 'ignore')),
  ignore_groups boolean not null default true,
  sentinel_llm_check boolean not null default true,
  persona text not null default '',
  whatsapp_status text not null default 'disconnected',
  whatsapp_qr text,
  whatsapp_pairing_code text,
  active_provider text not null default 'gemini',
  active_model text not null default 'gemini-3.8-flash',
  last_heartbeat_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.agent_settings (id, persona)
values (
  'primary',
  E'# Second Born — Persona Profile\n\n## Identity\n- Name: Second Born (acting as my personal WhatsApp AI assistant).\n- Keep replies concise, natural, and true to how I text.\n\n## Style\n- Match the person''s energy: warm/casual with friends, crisp and polite with work.\n- Keep messages short (1-3 sentences max) — never robotic essays.\n- Never use phrases like "Certainly!" or "As an AI language model".\n\n## Hard Boundaries\n- Never promise or send money, transfers, loans, or crypto.\n- Never share OTPs, passwords, PINs, IDs, or private addresses.\n- Never make binding commitments without my approval.\n- If asked directly whether this is an assistant/AI, answer honestly and offer to flag me.'
)
on conflict (id) do nothing;

-- 2. Contacts & Per-Contact Sentinel Permission Rules
create table if not exists public.contacts (
  id text primary key, -- WhatsApp JID e.g. 2348012345678@s.whatsapp.net
  name text not null,
  mode text not null default 'approve' check (mode in ('auto', 'approve', 'ignore')),
  relationship text not null default '',
  notes text not null default '',
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- 3. Conversation Messages
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  contact_id text not null references public.contacts(id) on delete cascade,
  role text not null check (role in ('contact', 'assistant', 'owner', 'system')),
  body text not null,
  channel text not null default 'whatsapp',
  provider text,
  approved_by_owner boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_contact_created
  on public.messages (contact_id, created_at desc);

-- 4. Sentinel Approval Queue
create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  contact_id text not null references public.contacts(id) on delete cascade,
  contact_name text not null,
  incoming_text text not null,
  draft_reply text not null,
  final_reply text,
  risk text not null default 'low' check (risk in ('low', 'medium', 'high')),
  reasons jsonb not null default '[]'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'sent', 'failed')),
  provider text not null default 'gemini',
  model text not null default 'gemini-3.8-flash',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists idx_approvals_status_created
  on public.approvals (status, created_at desc);

-- 5. Active Memory Facts (remembered across every conversation)
create table if not exists public.memory_facts (
  id uuid primary key default gen_random_uuid(),
  fact text not null,
  category text not null default 'general',
  created_at timestamptz not null default now()
);

-- 6. Follow-Up Tasks
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  contact_id text references public.contacts(id) on delete set null,
  status text not null default 'open' check (status in ('open', 'done')),
  created_at timestamptz not null default now()
);

-- 7. Activity / Sentinel Audit Log
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  level text not null default 'info' check (level in ('info', 'action', 'sentinel', 'warn', 'error')),
  message text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_events_created on public.events (created_at desc);

-- 8. Persistent Baileys WhatsApp Auth Store (survives free-tier container restarts!)
--    Private table: ONLY accessible via service_role on apps/agent.
create table if not exists public.whatsapp_auth_keys (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- =====================================================================
-- Row Level Security (RLS)
-- =====================================================================
alter table public.agent_settings enable row level security;
alter table public.contacts enable row level security;
alter table public.messages enable row level security;
alter table public.approvals enable row level security;
alter table public.memory_facts enable row level security;
alter table public.tasks enable row level security;
alter table public.events enable row level security;
alter table public.whatsapp_auth_keys enable row level security;

-- Lock whatsapp_auth_keys strictly to service_role (no anon/authenticated access)
-- (No policies needed = denied to anon & authenticated, allowed to service_role.)

-- Authenticated owner access policies (recommended: create ONE user in Supabase Auth)
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'agent_settings',
    'contacts',
    'messages',
    'approvals',
    'memory_facts',
    'tasks',
    'events'
  ]
  loop
    execute format('drop policy if exists "owner_full_access_%s" on public.%I;', tbl, tbl);
    execute format(
      'create policy "owner_full_access_%s" on public.%I for all to authenticated using (true) with check (true);',
      tbl,
      tbl
    );
  end loop;
end $$;

-- =====================================================================
-- Enable Supabase Realtime so Web & Mobile stay synced live
-- =====================================================================
alter publication supabase_realtime add table public.agent_settings;
alter publication supabase_realtime add table public.contacts;
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.approvals;
alter publication supabase_realtime add table public.memory_facts;
alter publication supabase_realtime add table public.tasks;
alter publication supabase_realtime add table public.events;
