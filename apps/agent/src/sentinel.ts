import type { ContactRow, RiskLevel } from './store.js';

export interface SentinelResult {
  decision: 'send' | 'approve' | 'ignore';
  risk: RiskLevel;
  reasons: string[];
}

const RULES: Array<{ id: string; risk: RiskLevel; label: string; pattern: RegExp }> = [
  {
    id: 'credentials',
    risk: 'high',
    label: 'Credential, OTP, PIN, or password request',
    pattern:
      /\b(otp|one[- ]time|passcode|password|pin\b|cvv|bvn|nin|verification code|2fa|seed phrase|private key)\b/i,
  },
  {
    id: 'money',
    risk: 'high',
    label: 'Money, transfer, bank account, or payment request',
    pattern:
      /\b(send me|transfer|wire|bank account|account number|acct no|opay|palmpay|kuda|moniepoint|zelle|venmo|cashapp|paypal|crypto|usdt|btc|borrow|loan|urgent money|pay now|invoice)\b|[$€£₦]\s?\d/i,
  },
  {
    id: 'emergency',
    risk: 'high',
    label: 'Possible emergency or urgent safety issue',
    pattern:
      /\b(emergency|hospital|accident|ambulance|police|arrested|robbed|fire|call me right now|pick up asap|bleeding)\b/i,
  },
  {
    id: 'commitment',
    risk: 'medium',
    label: 'Meeting, contract, legal, or binding commitment',
    pattern:
      /\b(contract|sign this|agree to|confirm our meeting|deal is done|book the|flight|legal|lawyer|court|deadline today|resign)\b/i,
  },
  {
    id: 'ai_disclosure',
    risk: 'medium',
    label: 'Sender asked directly if replying with AI / a bot',
    pattern: /\b(are you a bot|are you ai|is this ai|is this a bot|chatgpt|talking to ai|automated reply)\b/i,
  },
];

/**
 * Sentinel Safety Gate — inspired by Meta Muse's isolated Sentinel permissions agent.
 */
export function evaluateWithSentinel(params: {
  incomingText: string;
  draftReply?: string;
  contact: Pick<ContactRow, 'mode'>;
  isGroup?: boolean;
  ignoreGroups?: boolean;
}): SentinelResult {
  const { incomingText, draftReply = '', contact, isGroup = false, ignoreGroups = true } = params;

  if (isGroup && ignoreGroups) {
    return {
      decision: 'ignore',
      risk: 'low',
      reasons: ['Group chats are ignored by policy.'],
    };
  }

  if (contact.mode === 'ignore') {
    return {
      decision: 'ignore',
      risk: 'low',
      reasons: ['Contact is set to Ignore mode.'],
    };
  }

  const reasons: string[] = [];
  let risk: RiskLevel = 'low';
  const combined = `${incomingText}\n${draftReply}`;

  for (const rule of RULES) {
    if (rule.pattern.test(combined)) {
      reasons.push(rule.label);
      if (rule.risk === 'high' || risk === 'low') {
        risk = rule.risk;
      }
    }
  }

  if (/\b\d{6,}\b/.test(draftReply)) {
    reasons.push('Draft reply contains a 6+ digit number (possible code or account number).');
    risk = 'high';
  }

  // Medium or high risk ALWAYS requires owner approval — even for Auto contacts.
  if (risk === 'high' || risk === 'medium') {
    return { decision: 'approve', risk, reasons };
  }

  if (contact.mode === 'approve') {
    reasons.push('Contact requires manual approval before sending.');
    return { decision: 'approve', risk: 'low', reasons };
  }

  return {
    decision: 'send',
    risk: 'low',
    reasons: ['Passed Sentinel safety checks for an Auto-allowed contact.'],
  };
}
