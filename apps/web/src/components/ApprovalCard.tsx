'use client';

import { useState } from 'react';
import { Check, X } from 'lucide-react';
import type { Approval } from '@/lib/types';

function formatRelative(iso: string) {
  const diffMin = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

export function ApprovalCard({
  approval,
  onApprove,
  onReject,
}: {
  approval: Approval;
  onApprove: (id: string, editedReply: string) => Promise<void>;
  onReject: (id: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(approval.draft_reply);
  const [busy, setBusy] = useState(false);

  const handleApprove = async () => {
    setBusy(true);
    try {
      await onApprove(approval.id, draft);
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async () => {
    setBusy(true);
    try {
      await onReject(approval.id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="approval-item" id={`approval-${approval.id}`}>
      <div className="approval-top">
        <div>
          <span className="approval-name">{approval.contact_name}</span>
          <span className="approval-time">{formatRelative(approval.created_at)}</span>
        </div>
        <span className={`risk-tag risk-${approval.risk}`}>{approval.risk} risk</span>
      </div>

      <div className="incoming-quote">{approval.incoming_text}</div>

      {approval.reasons?.length > 0 && (
        <ul className="reason-list">
          {approval.reasons.map((r, i) => (
            <li key={i}>• {r}</li>
          ))}
        </ul>
      )}

      <label className="label" htmlFor={`draft-${approval.id}`}>
        Draft reply ({approval.model})
      </label>
      <textarea
        id={`draft-${approval.id}`}
        className="textarea"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />

      <div className="action-bar">
        <button
          id={`approve-btn-${approval.id}`}
          className="btn btn-primary btn-sm"
          onClick={handleApprove}
          disabled={busy}
        >
          <Check size={14} />
          Approve &amp; Send
        </button>
        <button
          id={`reject-btn-${approval.id}`}
          className="btn btn-danger btn-sm"
          onClick={handleReject}
          disabled={busy}
        >
          <X size={14} />
          Reject
        </button>
      </div>
    </div>
  );
}
