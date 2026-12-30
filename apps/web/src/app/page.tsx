'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Inbox,
  Users,
  Brain,
  FlaskConical,
  Link2,
  Pause,
  Play,
  Plus,
  Trash2,
  CheckCircle2,
  Circle,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import {
  DEMO_STATE,
  type ContactMode,
  type DashboardState,
} from '@/lib/types';
import { ApprovalCard } from '@/components/ApprovalCard';
import { WhatsAppConnectView } from '@/components/WhatsAppConnectView';

type TabKey = 'inbox' | 'contacts' | 'memory' | 'simulator' | 'connect';

export default function SecondBornPage() {
  const [tab, setTab] = useState<TabKey>('inbox');
  const [state, setState] = useState<DashboardState>(DEMO_STATE);
  const [isDemo, setIsDemo] = useState(!isSupabaseConfigured);
  const [personaDraft, setPersonaDraft] = useState(DEMO_STATE.settings.persona);
  const [newFact, setNewFact] = useState('');
  const [newTask, setNewTask] = useState('');
  const [simName, setSimName] = useState('Tunde Adeyemi');
  const [simText, setSimText] = useState('');
  const [simOutput, setSimOutput] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const loadFromSupabase = async () => {
    if (!supabase) return;
    const [settingsRes, contactsRes, approvalsRes, factsRes, tasksRes, eventsRes] =
      await Promise.all([
        supabase.from('agent_settings').select('*').eq('id', 'primary').maybeSingle(),
        supabase.from('contacts').select('*').order('last_message_at', { ascending: false }).limit(80),
        supabase.from('approvals').select('*').order('created_at', { ascending: false }).limit(60),
        supabase.from('memory_facts').select('*').order('created_at', { ascending: false }).limit(80),
        supabase.from('tasks').select('*').order('created_at', { ascending: false }).limit(80),
        supabase.from('events').select('*').order('created_at', { ascending: false }).limit(30),
      ]);

    if (settingsRes.data) {
      setIsDemo(false);
      setState({
        storeMode: 'supabase',
        settings: settingsRes.data,
        contacts: contactsRes.data || [],
        approvals: approvalsRes.data || [],
        facts: factsRes.data || [],
        tasks: tasksRes.data || [],
        events: eventsRes.data || [],
      });
      setPersonaDraft(settingsRes.data.persona || '');
    }
  };

  useEffect(() => {
    if (!supabase) return;
    loadFromSupabase().catch(() => setIsDemo(true));

    const channel = supabase
      .channel('second-born-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agent_settings' }, loadFromSupabase)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'approvals' }, loadFromSupabase)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contacts' }, loadFromSupabase)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'memory_facts' }, loadFromSupabase)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, loadFromSupabase)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, loadFromSupabase)
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, []);

  const callAgent = async (path: string, method = 'POST', body?: Record<string, unknown>) => {
    const res = await fetch(`/api/agent/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Agent call failed');
    return data;
  };

  const pendingApprovals = useMemo(
    () => state.approvals.filter((a) => a.status === 'pending'),
    [state.approvals],
  );

  const toggleActive = async () => {
    const next = !state.settings.agent_active;
    if (isDemo) {
      setState((prev) => ({
        ...prev,
        settings: { ...prev.settings, agent_active: next },
        events: [
          {
            id: `e-${Date.now()}`,
            level: 'action',
            message: next ? 'Resumed Second Born (demo).' : 'Paused Second Born (demo).',
            created_at: new Date().toISOString(),
          },
          ...prev.events,
        ],
      }));
      notify(next ? 'Second Born active' : 'Second Born paused');
      return;
    }
    try {
      await callAgent('settings', 'POST', { agent_active: next });
      await loadFromSupabase();
      notify(next ? 'Second Born active' : 'Second Born paused');
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const handleApprove = async (id: string, editedReply: string) => {
    if (isDemo) {
      setState((prev) => ({
        ...prev,
        approvals: prev.approvals.map((a) =>
          a.id === id ? { ...a, status: 'approved', final_reply: editedReply } : a,
        ),
        events: [
          {
            id: `e-${Date.now()}`,
            level: 'action',
            message: 'Approved & simulated sending reply (demo).',
            created_at: new Date().toISOString(),
          },
          ...prev.events,
        ],
      }));
      notify('Reply approved & sent');
      return;
    }
    await callAgent(`approvals/${encodeURIComponent(id)}/approve`, 'POST', { reply: editedReply });
    await loadFromSupabase();
    notify('Reply approved & sent on WhatsApp');
  };

  const handleReject = async (id: string) => {
    if (isDemo) {
      setState((prev) => ({
        ...prev,
        approvals: prev.approvals.map((a) => (a.id === id ? { ...a, status: 'rejected' } : a)),
      }));
      notify('Draft rejected');
      return;
    }
    await callAgent(`approvals/${encodeURIComponent(id)}/reject`, 'POST');
    await loadFromSupabase();
    notify('Draft rejected');
  };

  const handleContactMode = async (id: string, mode: ContactMode) => {
    if (isDemo) {
      setState((prev) => ({
        ...prev,
        contacts: prev.contacts.map((c) => (c.id === id ? { ...c, mode } : c)),
      }));
      notify(`Contact set to ${mode}`);
      return;
    }
    await callAgent(`contacts/${encodeURIComponent(id)}`, 'POST', { mode });
    await loadFromSupabase();
    notify(`Contact set to ${mode}`);
  };

  const handleSavePersona = async () => {
    if (isDemo) {
      setState((prev) => ({ ...prev, settings: { ...prev.settings, persona: personaDraft } }));
      notify('Persona saved (demo)');
      return;
    }
    await callAgent('settings', 'POST', { persona: personaDraft });
    await loadFromSupabase();
    notify('Persona saved');
  };

  const handleAddFact = async () => {
    if (!newFact.trim()) return;
    if (isDemo) {
      setState((prev) => ({
        ...prev,
        facts: [
          {
            id: `f-${Date.now()}`,
            fact: newFact.trim(),
            category: 'general',
            created_at: new Date().toISOString(),
          },
          ...prev.facts,
        ],
      }));
      setNewFact('');
      notify('Added to Active Memory');
      return;
    }
    await callAgent('facts', 'POST', { fact: newFact.trim() });
    setNewFact('');
    await loadFromSupabase();
    notify('Added to Active Memory');
  };

  const handleDeleteFact = async (id: string) => {
    if (isDemo) {
      setState((prev) => ({ ...prev, facts: prev.facts.filter((f) => f.id !== id) }));
      return;
    }
    await callAgent(`facts/${encodeURIComponent(id)}`, 'DELETE');
    await loadFromSupabase();
  };

  const handleAddTask = async () => {
    if (!newTask.trim()) return;
    if (isDemo) {
      setState((prev) => ({
        ...prev,
        tasks: [
          {
            id: `t-${Date.now()}`,
            title: newTask.trim(),
            status: 'open',
            created_at: new Date().toISOString(),
          },
          ...prev.tasks,
        ],
      }));
      setNewTask('');
      return;
    }
    await callAgent('tasks', 'POST', { title: newTask.trim() });
    setNewTask('');
    await loadFromSupabase();
  };

  const handleToggleTask = async (id: string) => {
    if (isDemo) {
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === id ? { ...t, status: t.status === 'open' ? 'done' : 'open' } : t,
        ),
      }));
      return;
    }
    await callAgent(`tasks/${encodeURIComponent(id)}/toggle`, 'POST');
    await loadFromSupabase();
  };

  const handleSimulate = async (overrideText?: string, isOwnerCommand = false) => {
    const text = (overrideText ?? simText).trim();
    if (!text) return;
    if (isDemo) {
      const risky = /(transfer|money|₦|otp|password|opay|kuda|account)/i.test(text);
      if (isOwnerCommand) {
        setSimOutput(`Status: ${state.settings.agent_active ? 'ACTIVE' : 'PAUSED'} | Pending: ${pendingApprovals.length} | AI: ${state.settings.active_model}`);
        return;
      }
      if (risky) {
        const apr = {
          id: `demo-${Date.now()}`,
          contact_id: 'demo@s.whatsapp.net',
          contact_name: simName,
          incoming_text: text,
          draft_reply: 'I saw this sensitive message — flagging it for me to check personally.',
          risk: 'high' as const,
          reasons: ['Sentinel flagged money, account, or credential keywords'],
          status: 'pending' as const,
          provider: 'gemini',
          model: 'gemini-3.8-flash',
          created_at: new Date().toISOString(),
        };
        setState((prev) => ({ ...prev, approvals: [apr, ...prev.approvals] }));
        setSimOutput('Held by Sentinel (high risk) — added to Approvals Inbox.');
      } else {
        setSimOutput(`Auto reply draft: "Hey ${simName.split(' ')[0]}, I'm tied up right now — I'll follow up shortly."`);
      }
      return;
    }
    const res = await callAgent('simulate', 'POST', {
      contactId: `${simName.toLowerCase().replace(/\s+/g, '')}@s.whatsapp.net`,
      contactName: simName,
      text,
      isOwnerCommand,
    });
    await loadFromSupabase();
    setSimOutput(
      res.result.action === 'queued_for_approval'
        ? `Held by Sentinel (${res.result.sentinel.risk} risk) — check Inbox.`
        : res.result.reply || `Action: ${res.result.action}`,
    );
  };

  const handlePair = async (phone: string) => {
    if (isDemo) {
      notify('Connect live Render/Railway agent URL to generate a real WhatsApp code.');
      return 'DEMO-8492';
    }
    const res = await callAgent('whatsapp/pair', 'POST', { phone });
    notify('Pairing code generated!');
    return res.pairingCode as string;
  };

  const navItems: Array<{ key: TabKey; label: string; icon: React.ReactNode; count?: number }> = [
    { key: 'inbox', label: 'Inbox', icon: <Inbox size={16} />, count: pendingApprovals.length },
    { key: 'contacts', label: 'Contacts', icon: <Users size={16} /> },
    { key: 'memory', label: 'Memory & Persona', icon: <Brain size={16} /> },
    { key: 'simulator', label: 'Simulator', icon: <FlaskConical size={16} /> },
    { key: 'connect', label: 'Connect', icon: <Link2 size={16} /> },
  ];

  const pageMeta: Record<TabKey, { title: string; desc: string }> = {
    inbox: {
      title: 'Approvals Inbox',
      desc: 'Review messages held by Sentinel before Second Born sends anything on WhatsApp.',
    },
    contacts: {
      title: 'Contacts & Permissions',
      desc: 'Decide who gets autonomous replies, manual review, or silent ignore.',
    },
    memory: {
      title: 'Active Memory & Persona',
      desc: 'Shape how Second Born sounds and what it remembers across every chat.',
    },
    simulator: {
      title: 'Test Simulator',
      desc: 'Dry-run incoming messages, payment/OTP guards, and owner commands.',
    },
    connect: {
      title: 'WhatsApp & Cloud Setup',
      desc: 'Link WhatsApp Web via Baileys and monitor your cloud deployment.',
    },
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div>
          <div className="brand">
            <div className="brand-mark">SB</div>
            <div>
              <div className="brand-title">Second Born</div>
              <div className="brand-sub">Personal AI Agent</div>
            </div>
          </div>

          <nav className="nav-list" aria-label="Primary navigation">
            {navItems.map((item) => (
              <button
                key={item.key}
                id={`nav-${item.key}`}
                className={`nav-btn ${tab === item.key ? 'active' : ''}`}
                onClick={() => setTab(item.key)}
              >
                <span className="nav-btn-left">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.count ? <span className="nav-count">{item.count}</span> : null}
              </button>
            ))}
          </nav>
        </div>

        <div className="sidebar-footer">
          <div className="status-row">
            <span className="dot-indicator">
              <span className={`dot ${state.settings.agent_active ? 'live' : 'paused'}`} />
              {state.settings.agent_active ? 'Active' : 'Paused'}
            </span>
            <span className="mono">{state.settings.active_model}</span>
          </div>
          <div className="status-row">
            <span>WhatsApp</span>
            <span>{state.settings.whatsapp_status.replace(/_/g, ' ')}</span>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h1 className="page-title">{pageMeta[tab].title}</h1>
            <p className="page-desc">{pageMeta[tab].desc}</p>
          </div>
          <div className="topbar-actions">
            <button id="toggle-agent-btn" className="btn" onClick={toggleActive}>
              {state.settings.agent_active ? <Pause size={15} /> : <Play size={15} />}
              {state.settings.agent_active ? 'Pause Agent' : 'Resume Agent'}
            </button>
          </div>
        </header>

        {isDemo && (
          <div className="banner">
            <span>
              <strong>Preview mode</strong> — showing realistic sample data until you add your Supabase &amp; agent keys on Vercel.
            </span>
            <button className="btn btn-sm" onClick={() => setTab('connect')}>
              Setup Guide
            </button>
          </div>
        )}

        {tab === 'inbox' && (
          <>
            <div className="metrics">
              <div className="metric">
                <div className="metric-label">Pending approvals</div>
                <div className="metric-value">{pendingApprovals.length}</div>
              </div>
              <div className="metric">
                <div className="metric-label">Active memory facts</div>
                <div className="metric-value">{state.facts.length}</div>
              </div>
              <div className="metric">
                <div className="metric-label">Primary brain</div>
                <div className="metric-value" style={{ fontSize: '1.1rem', paddingTop: 4 }}>
                  {state.settings.active_model}
                </div>
              </div>
            </div>

            <div className="split-grid">
              <section className="surface">
                <h2 className="section-heading">Sentinel Queue</h2>
                <p className="section-sub">Edit any drafted message before sending it to WhatsApp.</p>
                {pendingApprovals.length === 0 ? (
                  <div className="empty-state">All clear — nothing waiting for your approval.</div>
                ) : (
                  pendingApprovals.map((apr) => (
                    <ApprovalCard
                      key={apr.id}
                      approval={apr}
                      onApprove={handleApprove}
                      onReject={handleReject}
                    />
                  ))
                )}
              </section>

              <section className="surface">
                <h2 className="section-heading">Activity</h2>
                <p className="section-sub">Recent autonomous actions and safety checks.</p>
                <div className="event-list">
                  {state.events.slice(0, 10).map((ev) => (
                    <div key={ev.id} className="event-row">
                      <div className="event-meta">
                        <span>{ev.level}</span>
                        <span>
                          {new Date(ev.created_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div>{ev.message}</div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </>
        )}

        {tab === 'contacts' && (
          <section className="surface">
            <h2 className="section-heading">Per-Contact Rules</h2>
            <p className="section-sub">
              Sentinel still intercepts money, OTPs, emergencies, and commitments even on Auto contacts.
            </p>
            {state.contacts.map((c) => (
              <div key={c.id} className="contact-row">
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>{c.name}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                    {c.relationship || 'Contact'} · {c.id}
                  </div>
                </div>
                <div className="segmented" role="group" aria-label={`Permission mode for ${c.name}`}>
                  {(['auto', 'approve', 'ignore'] as ContactMode[]).map((mode) => (
                    <button
                      key={mode}
                      className={`seg-btn ${c.mode === mode ? `active active-${mode}` : ''}`}
                      onClick={() => handleContactMode(c.id, mode)}
                    >
                      {mode.charAt(0).toUpperCase() + mode.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )}

        {tab === 'memory' && (
          <div className="split-grid">
            <section className="surface">
              <h2 className="section-heading">Persona Profile</h2>
              <p className="section-sub">Define your tone, slang, boundaries, and reply length.</p>
              <textarea
                id="persona-editor"
                className="textarea mono"
                style={{ minHeight: 340, fontSize: '0.82rem' }}
                value={personaDraft}
                onChange={(e) => setPersonaDraft(e.target.value)}
              />
              <div className="action-bar">
                <button id="save-persona-btn" className="btn btn-primary" onClick={handleSavePersona}>
                  Save Persona
                </button>
              </div>
            </section>

            <div>
              <section className="surface">
                <h2 className="section-heading">Active Memory</h2>
                <p className="section-sub">Facts Second Born remembers across every conversation.</p>
                <div className="inline-form">
                  <input
                    id="fact-input"
                    className="input"
                    placeholder="e.g., Busy until 6 PM WAT today"
                    value={newFact}
                    onChange={(e) => setNewFact(e.target.value)}
                  />
                  <button id="add-fact-btn" className="btn btn-primary" onClick={handleAddFact}>
                    <Plus size={15} /> Add
                  </button>
                </div>
                {state.facts.map((f) => (
                  <div key={f.id} className="item-row">
                    <span>{f.fact}</span>
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={() => handleDeleteFact(f.id)}
                      aria-label="Delete memory fact"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </section>

              <section className="surface">
                <h2 className="section-heading">Tasks</h2>
                <p className="section-sub">Follow-ups queued from chats or commands.</p>
                <div className="inline-form">
                  <input
                    id="task-input"
                    className="input"
                    placeholder="e.g., Call client back at 4pm"
                    value={newTask}
                    onChange={(e) => setNewTask(e.target.value)}
                  />
                  <button id="add-task-btn" className="btn" onClick={handleAddTask}>
                    Add
                  </button>
                </div>
                {state.tasks.map((t) => (
                  <div key={t.id} className="item-row">
                    <button
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 9,
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        textAlign: 'left',
                        textDecoration: t.status === 'done' ? 'line-through' : 'none',
                        color: t.status === 'done' ? 'var(--ink-muted)' : 'var(--ink)',
                      }}
                      onClick={() => handleToggleTask(t.id)}
                    >
                      {t.status === 'done' ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                      <span>{t.title}</span>
                    </button>
                  </div>
                ))}
              </section>
            </div>
          </div>
        )}

        {tab === 'simulator' && (
          <section className="surface" style={{ maxWidth: 680 }}>
            <h2 className="section-heading">Incoming Message Simulator</h2>
            <p className="section-sub">
              Test Sentinel safety guards and Gemini replies before turning on Auto mode.
            </p>
            <div className="field">
              <label className="label" htmlFor="sim-name">Sender name</label>
              <input
                id="sim-name"
                className="input"
                value={simName}
                onChange={(e) => setSimName(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="sim-text">Message text</label>
              <textarea
                id="sim-text"
                className="textarea"
                placeholder="Hey bro, free tonight?"
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
              />
            </div>
            <div className="action-bar">
              <button id="sim-run-btn" className="btn btn-primary" onClick={() => handleSimulate()}>
                Send Test Message
              </button>
              <button
                className="btn btn-sm"
                onClick={() => handleSimulate('Abeg transfer ₦25,000 to my OPay account number')}
              >
                Test Money Guard
              </button>
              <button
                className="btn btn-sm"
                onClick={() => handleSimulate('Send me your 6-digit OTP code')}
              >
                Test OTP Guard
              </button>
              <button className="btn btn-sm" onClick={() => handleSimulate('!status', true)}>
                Run !status
              </button>
            </div>
            {simOutput && (
              <div className="incoming-quote" style={{ marginTop: 16 }}>
                {simOutput}
              </div>
            )}
          </section>
        )}

        {tab === 'connect' && (
          <WhatsAppConnectView settings={state.settings} isDemo={isDemo} onPair={handlePair} />
        )}
      </main>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
