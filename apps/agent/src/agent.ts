import { config } from './config.js';
import type { DataStore } from './store.js';
import { evaluateWithSentinel } from './sentinel.js';
import { generateReply, runSentinelLlmReview } from './brain.js';

export interface OutboundSender {
  sendMessage(contactId: string, text: string): Promise<{ delivered: boolean; channel: string }>;
}

function randomDelay(minMs: number, maxMs: number) {
  const low = Math.max(0, minMs);
  const high = Math.max(low, maxMs);
  return Math.floor(low + Math.random() * (high - low));
}

export class SecondBornAgent {
  constructor(
    private readonly store: DataStore,
    private readonly sender: OutboundSender,
    private readonly simulateDelay = true,
  ) {}

  async handleOwnerCommand(rawText: string): Promise<string> {
    const prefix = config.commandPrefix;
    const trimmed = rawText.trim();
    const body = trimmed.startsWith(prefix) ? trimmed.slice(prefix.length).trim() : trimmed;
    const [cmdRaw, ...rest] = body.split(/\s+/);
    const cmd = (cmdRaw || '').toLowerCase();
    const arg = rest.join(' ').trim();

    if (cmd === 'pause') {
      await this.store.updateSettings({ agent_active: false });
      await this.store.logEvent('action', 'Owner paused Second Born via command.');
      return 'Second Born paused. Send !resume whenever you want me back.';
    }

    if (cmd === 'resume') {
      await this.store.updateSettings({ agent_active: true });
      await this.store.logEvent('action', 'Owner resumed Second Born via command.');
      return 'Second Born is active again.';
    }

    if (cmd === 'status') {
      const [settings, pending, facts] = await Promise.all([
        this.store.getSettings(),
        this.store.listApprovals('pending'),
        this.store.listFacts(),
      ]);
      return `Status: ${settings.agent_active ? 'ACTIVE' : 'PAUSED'} | Pending approvals: ${pending.length} | Memory facts: ${facts.length} | AI: ${settings.active_provider}/${settings.active_model}`;
    }

    if (cmd === 'remember') {
      if (!arg) return `Usage: ${prefix}remember <fact>`;
      const fact = await this.store.addFact(arg);
      await this.store.logEvent('info', 'Added Active Memory fact.', { fact: fact.fact });
      return `Saved to Active Memory: "${fact.fact}"`;
    }

    if (cmd === 'task') {
      if (!arg) return `Usage: ${prefix}task <title>`;
      const task = await this.store.addTask(arg);
      await this.store.logEvent('info', 'Added follow-up task.', { task: task.title });
      return `Task saved: "${task.title}"`;
    }

    return [
      `${prefix}pause — Pause autonomous replies`,
      `${prefix}resume — Resume autonomous replies`,
      `${prefix}status — Live status & pending queue`,
      `${prefix}remember <fact> — Save to Active Memory`,
      `${prefix}task <title> — Save a follow-up task`,
    ].join('\n');
  }

  async handleIncomingMessage(params: {
    contactId: string;
    contactName: string;
    text: string;
    isGroup?: boolean;
    isOwnerCommand?: boolean;
  }) {
    const cleanText = params.text.trim();
    if (!cleanText) return { action: 'ignored' as const };

    if (params.isOwnerCommand) {
      const reply = await this.handleOwnerCommand(cleanText);
      await this.sender.sendMessage(params.contactId, reply);
      return { action: 'command' as const, reply };
    }

    const contact = await this.store.ensureContact(params.contactId, params.contactName);
    await this.store.addMessage({
      contact_id: contact.id,
      role: 'contact',
      body: cleanText,
      channel: config.whatsappMode,
      approved_by_owner: false,
    });

    const settings = await this.store.getSettings();
    if (!settings.agent_active) {
      await this.store.logEvent('info', `Paused — logged message from ${contact.name}.`);
      return { action: 'paused' as const, contact };
    }

    // Fast policy pre-check before spending AI tokens
    const preCheck = evaluateWithSentinel({
      incomingText: cleanText,
      contact,
      isGroup: Boolean(params.isGroup),
      ignoreGroups: settings.ignore_groups,
    });
    if (preCheck.decision === 'ignore') {
      await this.store.logEvent('sentinel', `Ignored message from ${contact.name}.`, {
        reasons: preCheck.reasons,
      });
      return { action: 'ignored' as const, sentinel: preCheck, contact };
    }

    const [historyRows, facts] = await Promise.all([
      this.store.getHistory(contact.id, 16),
      this.store.listFacts(),
    ]);
    const history = historyRows.slice(0, -1); // exclude just-logged incoming message

    const draft = await generateReply({
      persona: settings.persona,
      contact,
      facts,
      history,
      incomingText: cleanText,
    });

    let sentinel = evaluateWithSentinel({
      incomingText: cleanText,
      draftReply: draft.text,
      contact,
      isGroup: Boolean(params.isGroup),
      ignoreGroups: settings.ignore_groups,
    });

    const aiCheck = await runSentinelLlmReview({
      enabled: settings.sentinel_llm_check,
      incomingText: cleanText,
      draftReply: draft.text,
    });
    if (aiCheck && aiCheck.risk !== 'low') {
      sentinel = {
        decision: 'approve',
        risk: aiCheck.risk,
        reasons: [...sentinel.reasons, `Sentinel AI: ${aiCheck.reason}`],
      };
    }

    if (sentinel.decision === 'approve') {
      const approval = await this.store.createApproval({
        contact_id: contact.id,
        contact_name: contact.name,
        incoming_text: cleanText,
        draft_reply: draft.text,
        risk: sentinel.risk,
        reasons: sentinel.reasons,
        provider: draft.provider,
        model: draft.model,
      });
      await this.store.logEvent(
        'sentinel',
        `Held reply to ${contact.name} for approval (${sentinel.risk} risk).`,
        { approvalId: approval.id, reasons: sentinel.reasons },
      );
      return { action: 'queued_for_approval' as const, approval, sentinel, contact };
    }

    if (this.simulateDelay && config.replyDelayMaxMs > 0) {
      await new Promise((r) => setTimeout(r, randomDelay(config.replyDelayMinMs, config.replyDelayMaxMs)));
    }

    const delivery = await this.sender.sendMessage(contact.id, draft.text);
    await this.store.addMessage({
      contact_id: contact.id,
      role: 'assistant',
      body: draft.text,
      channel: delivery.channel,
      provider: `${draft.provider}/${draft.model}`,
      approved_by_owner: false,
    });
    await this.store.logEvent('action', `Replied to ${contact.name} autonomously.`, {
      contactId: contact.id,
      provider: draft.provider,
      model: draft.model,
    });

    return { action: 'replied' as const, reply: draft.text, delivery, sentinel, contact };
  }

  async approveAndSend(approvalId: string, editedReply?: string | null) {
    const approval = await this.store.getApproval(approvalId);
    if (!approval || approval.status !== 'pending') {
      throw new Error('Approval not found or already resolved.');
    }

    const text = editedReply && editedReply.trim() ? editedReply.trim() : approval.draft_reply;
    const delivery = await this.sender.sendMessage(approval.contact_id, text);
    await this.store.addMessage({
      contact_id: approval.contact_id,
      role: 'assistant',
      body: text,
      channel: delivery.channel,
      provider: approval.provider,
      approved_by_owner: true,
    });
    const resolved = await this.store.resolveApproval(approvalId, 'approved', text);
    await this.store.logEvent('action', `Owner approved & sent reply to ${approval.contact_name}.`);
    return { approval: resolved, delivery };
  }

  async rejectApproval(approvalId: string) {
    const approval = await this.store.getApproval(approvalId);
    if (!approval || approval.status !== 'pending') {
      throw new Error('Approval not found or already resolved.');
    }
    const resolved = await this.store.resolveApproval(approvalId, 'rejected');
    await this.store.logEvent('info', `Owner rejected draft to ${approval.contact_name}.`);
    return resolved;
  }
}
