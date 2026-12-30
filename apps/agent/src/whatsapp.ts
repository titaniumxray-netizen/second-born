import fs from 'node:fs';
import pino from 'pino';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import qrcodeTerminal from 'qrcode-terminal';
import { config } from './config.js';
import type { DataStore } from './store.js';
import { useSupabaseAuthState } from './authState.js';

export interface IncomingWhatsAppMessage {
  contactId: string;
  contactName: string;
  text: string;
  isGroup: boolean;
  isOwnerCommand: boolean;
}

/**
 * Lightweight WhatsApp WebSocket Bridge powered by Baileys (~60-100 MB RAM, no Chrome!).
 * Persists WhatsApp auth keys in Supabase Postgres when configured so free-tier restarts
 * keep your account linked without re-scanning the QR code.
 */
export class WhatsAppBridge {
  private sock: WASocket | null = null;
  private status = 'initializing';
  private qr: string | null = null;
  private pairingCode: string | null = null;
  private clearAuthFn: (() => Promise<void>) | null = null;
  private stopping = false;

  constructor(
    private readonly store: DataStore,
    private readonly onMessage: (msg: IncomingWhatsAppMessage) => Promise<void>,
  ) {}

  getStatus() {
    return {
      mode: config.whatsappMode,
      status: this.status,
      qr: this.qr,
      pairingCode: this.pairingCode,
    };
  }

  private async updateStatus(
    status: string,
    extra: { qr?: string | null; pairingCode?: string | null } = {},
  ) {
    this.status = status;
    if ('qr' in extra) this.qr = extra.qr ?? null;
    if ('pairingCode' in extra) this.pairingCode = extra.pairingCode ?? null;
    try {
      await this.store.updateSettings({
        whatsapp_status: this.status,
        whatsapp_qr: this.qr,
        whatsapp_pairing_code: this.pairingCode,
      });
    } catch (err) {
      console.warn('[whatsapp] Could not sync status to store:', (err as Error).message);
    }
  }

  async start() {
    if (config.whatsappMode !== 'baileys') {
      await this.updateStatus('simulator_ready', { qr: null, pairingCode: null });
      return;
    }

    await this.connect();
  }

  private async connect() {
    let authState;
    let saveCreds: () => Promise<void>;

    if (this.store.supabase) {
      const supaAuth = await useSupabaseAuthState(this.store.supabase);
      authState = supaAuth.state;
      saveCreds = supaAuth.saveCreds;
      this.clearAuthFn = supaAuth.clearAuth;
    } else {
      fs.mkdirSync(config.localAuthDir, { recursive: true });
      const fileAuth = await useMultiFileAuthState(config.localAuthDir);
      authState = fileAuth.state;
      saveCreds = fileAuth.saveCreds;
      this.clearAuthFn = async () => {
        fs.rmSync(config.localAuthDir, { recursive: true, force: true });
      };
    }

    const { version } = await fetchLatestBaileysVersion();
    this.sock = makeWASocket({
      version,
      auth: authState,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      markOnlineOnConnect: false,
    });

    this.sock.ev.on('creds.update', saveCreds);

    this.sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        await this.updateStatus('awaiting_qr', { qr });
        console.log('\n[whatsapp] Scan QR code in WhatsApp -> Linked Devices:');
        qrcodeTerminal.generate(qr, { small: true });
      }

      if (connection === 'open') {
        await this.updateStatus('connected', { qr: null, pairingCode: null });
        await this.store.logEvent('action', 'Second Born connected to WhatsApp Web (Baileys).');
        console.log('[whatsapp] Connected to WhatsApp Web.');
      }

      if (connection === 'close' && !this.stopping) {
        const statusCode = (lastDisconnect?.error as Boom | undefined)?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;

        if (loggedOut) {
          await this.updateStatus('logged_out', { qr: null, pairingCode: null });
          await this.store.logEvent('warn', 'WhatsApp session logged out. Clearing auth keys for fresh link.');
          if (this.clearAuthFn) await this.clearAuthFn();
        } else {
          await this.updateStatus('reconnecting');
          console.log('[whatsapp] Connection closed, reconnecting in 4s...');
          setTimeout(() => {
            this.connect().catch((err) => console.error('[whatsapp] Reconnect failed:', err));
          }, 4000);
        }
      }
    });

    this.sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const m of messages) {
        const jid = m.key.remoteJid;
        if (!jid || jid === 'status@broadcast') continue;

        const text =
          m.message?.conversation ||
          m.message?.extendedTextMessage?.text ||
          m.message?.imageMessage?.caption ||
          '';
        if (!text.trim()) continue;

        const isFromMe = Boolean(m.key.fromMe);
        const isSelfChat =
          isFromMe &&
          Boolean(this.sock?.user?.id) &&
          jid.split('@')[0] === this.sock!.user!.id.split(':')[0];

        if (isFromMe) {
          // Loop guard: only process own messages when sent to self-chat with command prefix
          if (isSelfChat && text.trim().startsWith(config.commandPrefix)) {
            await this.onMessage({
              contactId: jid,
              contactName: 'Owner',
              text: text.trim(),
              isGroup: false,
              isOwnerCommand: true,
            });
          }
          continue;
        }

        await this.onMessage({
          contactId: jid,
          contactName: m.pushName || jid.split('@')[0],
          text: text.trim(),
          isGroup: jid.endsWith('@g.us'),
          isOwnerCommand: false,
        });
      }
    });
  }

  async requestPairingCode(phoneNumber: string): Promise<string> {
    if (!this.sock) throw new Error('WhatsApp bridge is not active (set WHATSAPP_MODE=baileys).');
    const cleanPhone = phoneNumber.replace(/[^\d]/g, '');
    if (cleanPhone.length < 8) throw new Error('Enter full phone number with country code (e.g. 2348012345678).');
    const code = await this.sock.requestPairingCode(cleanPhone);
    await this.updateStatus('awaiting_pairing', { pairingCode: code });
    return code;
  }

  async sendMessage(contactId: string, text: string): Promise<{ delivered: boolean; channel: string }> {
    if (config.whatsappMode !== 'baileys' || !this.sock || this.status !== 'connected') {
      return { delivered: false, channel: 'simulator' };
    }
    await this.sock.sendPresenceUpdate('composing', contactId);
    await new Promise((r) => setTimeout(r, 850));
    await this.sock.sendMessage(contactId, { text });
    await this.sock.sendPresenceUpdate('paused', contactId);
    return { delivered: true, channel: 'baileys' };
  }

  async stop() {
    this.stopping = true;
    this.sock?.end(undefined);
  }
}
