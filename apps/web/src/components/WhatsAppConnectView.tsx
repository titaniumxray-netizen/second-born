'use client';

import { useState } from 'react';
import { Smartphone, QrCode, ShieldCheck } from 'lucide-react';
import type { AgentSettings } from '@/lib/types';

export function WhatsAppConnectView({
  settings,
  isDemo,
  onPair,
}: {
  settings: AgentSettings;
  isDemo: boolean;
  onPair: (phone: string) => Promise<string | null>;
}) {
  const [phone, setPhone] = useState('');
  const [pairingCode, setPairingCode] = useState<string | null>(settings.whatsapp_pairing_code);
  const [busy, setBusy] = useState(false);

  const handleRequestCode = async () => {
    setBusy(true);
    try {
      const code = await onPair(phone);
      if (code) setPairingCode(code);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="split-grid">
      <div className="surface">
        <h2 className="section-heading">Link WhatsApp (Baileys WebSocket)</h2>
        <p className="section-sub">
          Second Born runs without Chrome using Baileys (~80 MB RAM) and persists your login session in Supabase so cloud restarts keep you connected.
        </p>

        <div className="field">
          <label className="label" htmlFor="pair-phone">
            Option A — Link with Phone Number (best if you only have 1 phone)
          </label>
          <div className="inline-form">
            <input
              id="pair-phone"
              className="input"
              placeholder="2348012345678 (country code + number)"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <button
              id="request-pair-btn"
              className="btn btn-primary"
              onClick={handleRequestCode}
              disabled={busy || !phone.trim()}
            >
              <Smartphone size={15} />
              Get Code
            </button>
          </div>
          {pairingCode && (
            <div>
              <div className="code-box">{pairingCode}</div>
              <p className="section-sub" style={{ marginBottom: 0 }}>
                Open WhatsApp → <strong>Linked Devices</strong> → <strong>Link a device</strong> → <strong>Link with phone number</strong> and enter this code.
              </p>
            </div>
          )}
        </div>

        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16, marginTop: 16 }}>
          <div className="label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <QrCode size={14} /> Option B — QR Code Status
          </div>
          {settings.whatsapp_qr ? (
            <div className="incoming-quote mono" style={{ fontSize: '0.72rem', wordBreak: 'break-all' }}>
              QR ready on agent server. Check Render/Railway logs to scan cleanly or use Phone Pairing above.
            </div>
          ) : (
            <p className="section-sub" style={{ marginBottom: 0 }}>
              Current status: <strong style={{ color: 'var(--ink)' }}>{settings.whatsapp_status.replace(/_/g, ' ')}</strong>
              {isDemo ? ' (connect your live agent backend on Render/Railway to generate a real code).' : ''}
            </p>
          )}
        </div>
      </div>

      <div className="surface">
        <h2 className="section-heading" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <ShieldCheck size={16} /> Cloud Deployment Checklist
        </h2>
        <p className="section-sub">100% free setup — keep secret keys private inside each dashboard.</p>
        <div className="event-list">
          <div className="event-row">
            <div className="event-meta"><span>Step 1</span><span>Supabase</span></div>
            Run <code>supabase/schema.sql</code> in SQL Editor to create tables, Realtime &amp; auth persistence.
          </div>
          <div className="event-row">
            <div className="event-meta"><span>Step 2</span><span>Google AI Studio</span></div>
            Grab a free <code>GEMINI_API_KEY</code> (<code>gemini-3.8-flash</code> + <code>gemini-3.5-flash-lite</code>).
          </div>
          <div className="event-row">
            <div className="event-meta"><span>Step 3</span><span>Render / Railway</span></div>
            Deploy <code>apps/agent</code> with <code>WHATSAPP_MODE=baileys</code> and your Supabase service role key.
          </div>
          <div className="event-row">
            <div className="event-meta"><span>Step 4</span><span>Vercel &amp; Expo</span></div>
            Connect <code>apps/web</code> and <code>apps/mobile</code> to the same Supabase URL &amp; anon key.
          </div>
        </div>
      </div>
    </div>
  );
}
