import http from 'node:http';
import { config } from './config.js';
import { DataStore } from './store.js';
import { WhatsAppBridge } from './whatsapp.js';
import { SecondBornAgent } from './agent.js';

const store = new DataStore();
let agent: SecondBornAgent;

const bridge = new WhatsAppBridge(store, async (msg) => {
  await agent.handleIncomingMessage(msg);
});

agent = new SecondBornAgent(store, bridge, config.whatsappMode === 'baileys');

function applyCors(req: http.IncomingMessage, res: http.ServerResponse) {
  const origin = req.headers.origin || '';
  if (
    origin &&
    (config.allowedOrigins.includes('*') || config.allowedOrigins.includes(origin))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  }
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function isAuthorized(req: http.IncomingMessage): boolean {
  if (!config.apiSecret) return true; // open only in local dev when secret is blank
  const header = req.headers.authorization || '';
  return header === `Bearer ${config.apiSecret}`;
}

function readJson(req: http.IncomingMessage, maxBytes = 256 * 1024): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text) as Record<string, unknown>);
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  applyCors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method || 'GET';

    // Public health check (keeps Render/Railway aware server is alive)
    if (method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, {
        ok: true,
        service: 'second-born-agent',
        store: store.mode,
        whatsapp: bridge.getStatus().status,
        ai: `${config.aiProvider}/${config.geminiModel}`,
      });
    }

    if (!isAuthorized(req)) {
      return sendJson(res, 401, { error: 'Unauthorized: missing or invalid Bearer token.' });
    }

    if (method === 'GET' && pathname === '/api/state') {
      const snapshot = await store.getSnapshot();
      return sendJson(res, 200, { ...snapshot, whatsapp: bridge.getStatus() });
    }

    if (method === 'POST' && pathname === '/api/settings') {
      const body = await readJson(req);
      const settings = await store.updateSettings(body);
      return sendJson(res, 200, { settings });
    }

    if (method === 'POST' && pathname === '/api/whatsapp/pair') {
      const body = await readJson(req);
      const code = await bridge.requestPairingCode(String(body.phone || ''));
      return sendJson(res, 200, { pairingCode: code });
    }

    if (method === 'POST' && pathname === '/api/simulate') {
      const body = await readJson(req);
      const result = await agent.handleIncomingMessage({
        contactId: String(body.contactId || 'demo@s.whatsapp.net'),
        contactName: String(body.contactName || 'Tunde'),
        text: String(body.text || ''),
        isGroup: Boolean(body.isGroup),
        isOwnerCommand: Boolean(body.isOwnerCommand),
      });
      return sendJson(res, 200, { result, state: await store.getSnapshot() });
    }

    const approveMatch = pathname.match(/^\/api\/approvals\/([^/]+)\/approve$/);
    if (method === 'POST' && approveMatch) {
      const id = decodeURIComponent(approveMatch[1]);
      const body = await readJson(req);
      const outcome = await agent.approveAndSend(
        id,
        typeof body.reply === 'string' ? body.reply : null,
      );
      return sendJson(res, 200, { outcome, state: await store.getSnapshot() });
    }

    const rejectMatch = pathname.match(/^\/api\/approvals\/([^/]+)\/reject$/);
    if (method === 'POST' && rejectMatch) {
      const id = decodeURIComponent(rejectMatch[1]);
      const approval = await agent.rejectApproval(id);
      return sendJson(res, 200, { approval, state: await store.getSnapshot() });
    }

    const contactMatch = pathname.match(/^\/api\/contacts\/([^/]+)$/);
    if (method === 'POST' && contactMatch) {
      const id = decodeURIComponent(contactMatch[1]);
      const body = await readJson(req);
      const contact = await store.updateContact(id, body);
      return sendJson(res, 200, { contact, state: await store.getSnapshot() });
    }

    if (method === 'POST' && pathname === '/api/facts') {
      const body = await readJson(req);
      const fact = await store.addFact(String(body.fact || ''), String(body.category || 'general'));
      return sendJson(res, 200, { fact, state: await store.getSnapshot() });
    }

    const factDel = pathname.match(/^\/api\/facts\/([^/]+)$/);
    if (method === 'DELETE' && factDel) {
      await store.deleteFact(decodeURIComponent(factDel[1]));
      return sendJson(res, 200, { ok: true, state: await store.getSnapshot() });
    }

    if (method === 'POST' && pathname === '/api/tasks') {
      const body = await readJson(req);
      const task = await store.addTask(String(body.title || ''), null);
      return sendJson(res, 200, { task, state: await store.getSnapshot() });
    }

    const taskToggle = pathname.match(/^\/api\/tasks\/([^/]+)\/toggle$/);
    if (method === 'POST' && taskToggle) {
      const task = await store.toggleTask(decodeURIComponent(taskToggle[1]));
      return sendJson(res, 200, { task, state: await store.getSnapshot() });
    }

    return sendJson(res, 404, { error: 'Route not found' });
  } catch (err) {
    return sendJson(res, 400, { error: (err as Error).message || 'Request failed' });
  }
});

async function boot() {
  server.listen(config.port, config.host, () => {
    console.log(`\n  Second Born Agent API listening on http://${config.host}:${config.port}`);
    console.log(`  Store mode   : ${store.mode}`);
    console.log(`  WhatsApp     : ${config.whatsappMode}`);
    console.log(`  AI primary   : ${config.aiProvider} (${config.geminiModel})\n`);
  });

  // Periodic Supabase heartbeat (prevents free-tier 7-day auto-pause)
  setInterval(() => {
    store.heartbeat();
  }, 5 * 60 * 1000);

  await bridge.start();
}

boot().catch((err) => {
  console.error('[boot] Fatal error:', err);
  process.exit(1);
});
