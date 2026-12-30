import React, { useEffect, useState } from 'react';
import {
  SafeAreaView,
  ScrollView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { colors } from './src/theme';
import { callAgentViaWeb, isMobileSupabaseReady, supabase } from './src/lib/supabase';

type Tab = 'approvals' | 'contacts' | 'memory' | 'control';
type ContactMode = 'auto' | 'approve' | 'ignore';

interface Approval {
  id: string;
  contact_name: string;
  incoming_text: string;
  draft_reply: string;
  risk: 'low' | 'medium' | 'high';
  reasons: string[];
  status: string;
}

interface Contact {
  id: string;
  name: string;
  mode: ContactMode;
  relationship: string;
}

interface Fact {
  id: string;
  fact: string;
}

const DEMO_APPROVALS: Approval[] = [
  {
    id: 'm1',
    contact_name: 'Tunde Adeyemi',
    incoming_text: 'Abeg transfer ₦35,000 to my OPay account tonight? Will send back Friday.',
    draft_reply: 'Saw your message about the transfer — let me check this myself and reply personally.',
    risk: 'high',
    reasons: ['Money / transfer / bank account request'],
    status: 'pending',
  },
  {
    id: 'm2',
    contact_name: 'Adaeze Okafor',
    incoming_text: 'Confirm our meeting tomorrow at 11am?',
    draft_reply: 'Let me check my schedule and confirm tomorrow morning.',
    risk: 'medium',
    reasons: ['Meeting or schedule commitment'],
    status: 'pending',
  },
];

const DEMO_CONTACTS: Contact[] = [
  { id: '2348011112222@s.whatsapp.net', name: 'Tunde Adeyemi', mode: 'approve', relationship: 'Friend' },
  { id: '2348033334444@s.whatsapp.net', name: 'Adaeze Okafor', mode: 'auto', relationship: 'Work' },
  { id: '2348055556666@s.whatsapp.net', name: 'Family Group', mode: 'ignore', relationship: 'Group' },
];

const DEMO_FACTS: Fact[] = [
  { id: 'f1', fact: 'Focused on deep work between 9am and 1pm WAT.' },
  { id: 'f2', fact: 'Never share OTPs, passwords, or bank details.' },
];

export default function App() {
  const [tab, setTab] = useState<Tab>('approvals');
  const [isDemo, setIsDemo] = useState(!isMobileSupabaseReady);
  const [agentActive, setAgentActive] = useState(true);
  const [waStatus, setWaStatus] = useState('awaiting_setup');
  const [activeModel, setActiveModel] = useState('gemini-3.8-flash');
  const [approvals, setApprovals] = useState<Approval[]>(DEMO_APPROVALS);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [contacts, setContacts] = useState<Contact[]>(DEMO_CONTACTS);
  const [facts, setFacts] = useState<Fact[]>(DEMO_FACTS);
  const [newFact, setNewFact] = useState('');
  const [phone, setPhone] = useState('');
  const [pairingCode, setPairingCode] = useState<string | null>(null);

  const loadAll = async () => {
    if (!supabase) return;
    const [s, a, c, f] = await Promise.all([
      supabase.from('agent_settings').select('*').eq('id', 'primary').maybeSingle(),
      supabase.from('approvals').select('*').eq('status', 'pending').order('created_at', { ascending: false }),
      supabase.from('contacts').select('*').order('last_message_at', { ascending: false }),
      supabase.from('memory_facts').select('*').order('created_at', { ascending: false }),
    ]);
    if (s.data) {
      setIsDemo(false);
      setAgentActive(Boolean(s.data.agent_active));
      setWaStatus(s.data.whatsapp_status || 'disconnected');
      setActiveModel(s.data.active_model || 'gemini-3.8-flash');
      setPairingCode(s.data.whatsapp_pairing_code || null);
      setApprovals((a.data || []) as Approval[]);
      setContacts((c.data || []) as Contact[]);
      setFacts((f.data || []) as Fact[]);
    }
  };

  useEffect(() => {
    if (!supabase) return;
    loadAll().catch(() => setIsDemo(true));
    const channel = supabase
      .channel('sb-mobile-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agent_settings' }, loadAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'approvals' }, loadAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contacts' }, loadAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'memory_facts' }, loadAll)
      .subscribe();
    return () => {
      supabase?.removeChannel(channel);
    };
  }, []);

  const approveItem = async (item: Approval) => {
    const reply = drafts[item.id] ?? item.draft_reply;
    if (isDemo) {
      setApprovals((prev) => prev.filter((x) => x.id !== item.id));
      Alert.alert('Approved (Preview)', 'Connect Supabase & Vercel proxy to send live on WhatsApp.');
      return;
    }
    try {
      await callAgentViaWeb(`approvals/${encodeURIComponent(item.id)}/approve`, 'POST', { reply });
      await loadAll();
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
    }
  };

  const rejectItem = async (id: string) => {
    if (isDemo) {
      setApprovals((prev) => prev.filter((x) => x.id !== id));
      return;
    }
    await callAgentViaWeb(`approvals/${encodeURIComponent(id)}/reject`, 'POST');
    await loadAll();
  };

  const setContactMode = async (id: string, mode: ContactMode) => {
    if (isDemo) {
      setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, mode } : c)));
      return;
    }
    await callAgentViaWeb(`contacts/${encodeURIComponent(id)}`, 'POST', { mode });
    await loadAll();
  };

  const addFact = async () => {
    if (!newFact.trim()) return;
    if (isDemo) {
      setFacts((prev) => [{ id: `f-${Date.now()}`, fact: newFact.trim() }, ...prev]);
      setNewFact('');
      return;
    }
    await callAgentViaWeb('facts', 'POST', { fact: newFact.trim() });
    setNewFact('');
    await loadAll();
  };

  const toggleActive = async () => {
    const next = !agentActive;
    if (isDemo) {
      setAgentActive(next);
      return;
    }
    await callAgentViaWeb('settings', 'POST', { agent_active: next });
    await loadAll();
  };

  const requestPair = async () => {
    if (!phone.trim()) return;
    if (isDemo) {
      setPairingCode('DEMO-8492');
      return;
    }
    try {
      const res = await callAgentViaWeb('whatsapp/pair', 'POST', { phone: phone.trim() });
      setPairingCode(res.pairingCode);
    } catch (err) {
      Alert.alert('Pairing Error', (err as Error).message);
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />

      {/* Header */}
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={styles.mark}>
            <Text style={styles.markText}>SB</Text>
          </View>
          <View>
            <Text style={styles.title}>Second Born</Text>
            <Text style={styles.subtitle}>
              {agentActive ? 'Active' : 'Paused'} · {activeModel}
            </Text>
          </View>
        </View>
        <View style={[styles.dot, { backgroundColor: agentActive ? colors.emerald : colors.amber }]} />
      </View>

      {isDemo && (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>
            Preview mode — add Supabase &amp; Vercel URL in apps/mobile/.env to go live.
          </Text>
        </View>
      )}

      <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: 28 }}>
        {tab === 'approvals' && (
          <View>
            <Text style={styles.sectionTitle}>Approvals ({approvals.length})</Text>
            {approvals.length === 0 ? (
              <Text style={styles.empty}>All clear — no messages waiting for approval.</Text>
            ) : (
              approvals.map((item) => {
                const riskColor =
                  item.risk === 'high'
                    ? colors.rose
                    : item.risk === 'medium'
                      ? colors.amber
                      : colors.emerald;
                const riskBg =
                  item.risk === 'high'
                    ? colors.roseSoft
                    : item.risk === 'medium'
                      ? colors.amberSoft
                      : colors.emeraldSoft;

                return (
                  <View key={item.id} style={styles.card}>
                    <View style={styles.cardHead}>
                      <Text style={styles.cardTitle}>{item.contact_name}</Text>
                      <View style={[styles.badge, { backgroundColor: riskBg }]}>
                        <Text style={[styles.badgeText, { color: riskColor }]}>{item.risk}</Text>
                      </View>
                    </View>
                    <Text style={styles.incoming}>{item.incoming_text}</Text>
                    {item.reasons.map((r, i) => (
                      <Text key={i} style={styles.reason}>• {r}</Text>
                    ))}
                    <TextInput
                      multiline
                      style={styles.textarea}
                      value={drafts[item.id] ?? item.draft_reply}
                      onChangeText={(txt) => setDrafts((prev) => ({ ...prev, [item.id]: txt }))}
                      placeholderTextColor={colors.muted}
                    />
                    <View style={styles.rowBtns}>
                      <TouchableOpacity style={styles.btnPrimary} onPress={() => approveItem(item)}>
                        <Text style={styles.btnPrimaryText}>Approve &amp; Send</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.btnGhost} onPress={() => rejectItem(item.id)}>
                        <Text style={styles.btnDangerText}>Reject</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}

        {tab === 'contacts' && (
          <View>
            <Text style={styles.sectionTitle}>Contacts &amp; Rules</Text>
            {contacts.map((c) => (
              <View key={c.id} style={styles.card}>
                <Text style={styles.cardTitle}>{c.name}</Text>
                <Text style={styles.meta}>{c.relationship || 'Contact'}</Text>
                <View style={styles.modeRow}>
                  {(['auto', 'approve', 'ignore'] as ContactMode[]).map((mode) => (
                    <TouchableOpacity
                      key={mode}
                      style={[
                        styles.modeBtn,
                        c.mode === mode && styles.modeBtnActive,
                      ]}
                      onPress={() => setContactMode(c.id, mode)}
                    >
                      <Text
                        style={[
                          styles.modeText,
                          c.mode === mode && { color: colors.ink, fontWeight: '600' },
                        ]}
                      >
                        {mode.toUpperCase()}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ))}
          </View>
        )}

        {tab === 'memory' && (
          <View>
            <Text style={styles.sectionTitle}>Active Memory</Text>
            <View style={styles.addRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Add a fact to remember..."
                placeholderTextColor={colors.muted}
                value={newFact}
                onChangeText={setNewFact}
              />
              <TouchableOpacity style={styles.btnPrimary} onPress={addFact}>
                <Text style={styles.btnPrimaryText}>Add</Text>
              </TouchableOpacity>
            </View>
            {facts.map((f) => (
              <View key={f.id} style={styles.card}>
                <Text style={styles.bodyText}>{f.fact}</Text>
              </View>
            ))}
          </View>
        )}

        {tab === 'control' && (
          <View>
            <Text style={styles.sectionTitle}>Control Center</Text>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Agent Status</Text>
              <Text style={styles.meta}>
                {agentActive
                  ? 'Second Born is actively monitoring incoming messages.'
                  : 'Second Born is paused. Incoming chats are logged only.'}
              </Text>
              <TouchableOpacity
                style={[styles.btnPrimary, { marginTop: 12 }]}
                onPress={toggleActive}
              >
                <Text style={styles.btnPrimaryText}>
                  {agentActive ? 'Pause Second Born' : 'Resume Second Born'}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>WhatsApp Link ({waStatus.replace(/_/g, ' ')})</Text>
              <Text style={styles.meta}>Enter phone with country code to generate a pairing code.</Text>
              <View style={[styles.addRow, { marginTop: 10 }]}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  placeholder="2348012345678"
                  placeholderTextColor={colors.muted}
                  keyboardType="phone-pad"
                  value={phone}
                  onChangeText={setPhone}
                />
                <TouchableOpacity style={styles.btnPrimary} onPress={requestPair}>
                  <Text style={styles.btnPrimaryText}>Pair</Text>
                </TouchableOpacity>
              </View>
              {pairingCode && (
                <View style={styles.codeBox}>
                  <Text style={styles.codeText}>{pairingCode}</Text>
                </View>
              )}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Bottom Tab Bar */}
      <View style={styles.tabBar}>
        {(
          [
            ['approvals', 'Inbox'],
            ['contacts', 'Contacts'],
            ['memory', 'Memory'],
            ['control', 'Control'],
          ] as Array<[Tab, string]>
        ).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            style={styles.tabBtn}
            onPress={() => setTab(key)}
          >
            <Text
              style={[
                styles.tabLabel,
                tab === key && { color: colors.ink, fontWeight: '600' },
              ]}
            >
              {label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  mark: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markText: { color: colors.bg, fontWeight: '800', fontSize: 13 },
  title: { color: colors.ink, fontSize: 16, fontWeight: '600' },
  subtitle: { color: colors.muted, fontSize: 12, marginTop: 1 },
  dot: { width: 9, height: 9, borderRadius: 99 },
  banner: {
    marginHorizontal: 16,
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bannerText: { color: colors.secondary, fontSize: 12 },
  scroll: { flex: 1, paddingHorizontal: 16, paddingTop: 16 },
  sectionTitle: {
    color: colors.ink,
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 12,
    letterSpacing: -0.3,
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  cardTitle: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  badge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99 },
  badgeText: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  incoming: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
    backgroundColor: colors.input,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 9,
    padding: 10,
    marginBottom: 8,
  },
  reason: { color: colors.amber, fontSize: 12, marginBottom: 3 },
  textarea: {
    marginTop: 8,
    minHeight: 72,
    color: colors.ink,
    backgroundColor: colors.input,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 9,
    padding: 10,
    fontSize: 13.5,
  },
  rowBtns: { flexDirection: 'row', gap: 10, marginTop: 10 },
  btnPrimary: {
    backgroundColor: colors.ink,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimaryText: { color: colors.bg, fontWeight: '700', fontSize: 13 },
  btnGhost: {
    borderWidth: 1,
    borderColor: colors.roseSoft,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDangerText: { color: colors.rose, fontWeight: '600', fontSize: 13 },
  meta: { color: colors.muted, fontSize: 12.5, marginTop: 3 },
  bodyText: { color: colors.ink, fontSize: 14, lineHeight: 20 },
  modeRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  modeBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    backgroundColor: colors.input,
  },
  modeBtnActive: { backgroundColor: colors.surfaceAlt, borderColor: colors.borderStrong },
  modeText: { color: colors.muted, fontSize: 11.5 },
  addRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  input: {
    backgroundColor: colors.input,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.ink,
    fontSize: 14,
  },
  codeBox: {
    marginTop: 12,
    padding: 14,
    backgroundColor: colors.input,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 10,
    alignItems: 'center',
  },
  codeText: { color: colors.ink, fontSize: 22, fontWeight: '700', letterSpacing: 4 },
  empty: { color: colors.muted, fontSize: 14, paddingVertical: 20 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.rail,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: 12,
  },
  tabBtn: { flex: 1, alignItems: 'center' },
  tabLabel: { color: colors.muted, fontSize: 13 },
});
