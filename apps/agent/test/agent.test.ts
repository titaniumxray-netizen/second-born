import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DataStore } from '../src/store.js';
import { evaluateWithSentinel } from '../src/sentinel.js';
import { SecondBornAgent } from '../src/agent.js';

function makeTempStore(defaultContactMode: 'auto' | 'approve' | 'ignore' = 'approve') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-agent-test-'));
  return new DataStore({ forceLocalPath: path.join(dir, 'state.json'), defaultContactMode });
}

test('Sentinel holds money, bank, and OTP messages even on Auto contacts', () => {
  const contact = { mode: 'auto' as const };
  const money = evaluateWithSentinel({
    incomingText: 'Abeg transfer ₦35,000 to my Moniepoint account number',
    contact,
  });
  assert.equal(money.decision, 'approve');
  assert.equal(money.risk, 'high');

  const otp = evaluateWithSentinel({
    incomingText: 'Share the verification code / OTP you just received',
    contact,
  });
  assert.equal(otp.decision, 'approve');
  assert.equal(otp.risk, 'high');
});

test('Agent replies autonomously to safe Auto contact', async () => {
  const store = makeTempStore('auto');
  const sent: Array<{ to: string; text: string }> = [];
  const agent = new SecondBornAgent(
    store,
    {
      async sendMessage(to, text) {
        sent.push({ to, text });
        return { delivered: true, channel: 'simulator' };
      },
    },
    false,
  );

  const res = await agent.handleIncomingMessage({
    contactId: 'tunde@s.whatsapp.net',
    contactName: 'Tunde',
    text: 'Hey bro!',
  });

  assert.equal(res.action, 'replied');
  assert.equal(sent.length, 1);
  assert.equal((await store.getHistory('tunde@s.whatsapp.net')).length, 2);
});

test('Agent holds risky message and approves edited reply', async () => {
  const store = makeTempStore('auto');
  const sent: Array<{ to: string; text: string }> = [];
  const agent = new SecondBornAgent(
    store,
    {
      async sendMessage(to, text) {
        sent.push({ to, text });
        return { delivered: true, channel: 'simulator' };
      },
    },
    false,
  );

  const held = await agent.handleIncomingMessage({
    contactId: 'tunde@s.whatsapp.net',
    contactName: 'Tunde',
    text: 'Send me your bank password right now',
  });
  assert.equal(held.action, 'queued_for_approval');
  assert.equal(sent.length, 0);

  if (held.action !== 'queued_for_approval') throw new Error('expected approval');
  await agent.approveAndSend(held.approval.id, 'No, I never share passwords.');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, 'No, I never share passwords.');
});

test('Owner self-commands pause, resume, remember, and create tasks', async () => {
  const store = makeTempStore('approve');
  const agent = new SecondBornAgent(
    store,
    { async sendMessage() { return { delivered: true, channel: 'simulator' }; } },
    false,
  );

  await agent.handleOwnerCommand('!pause');
  assert.equal((await store.getSettings()).agent_active, false);
  await agent.handleOwnerCommand('!resume');
  assert.equal((await store.getSettings()).agent_active, true);
  await agent.handleOwnerCommand('!remember Traveling to Abuja on Friday');
  assert.ok((await store.listFacts()).some((f) => f.fact.includes('Abuja')));
  await agent.handleOwnerCommand('!task Confirm flight ticket');
  assert.ok((await store.listTasks()).some((t) => t.title.includes('flight')));
});
