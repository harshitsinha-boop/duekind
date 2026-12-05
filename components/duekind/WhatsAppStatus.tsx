/** "WhatsApp: ● sent / ○ mocked / ✕ failed": how the confirmation after a promise to pay went. */
const LOOK: Record<string, { mark: string; word: string; cls: string; tip: string }> = {
  sent: { mark: '●', word: 'sent', cls: 'wa-sent', tip: 'Sent to the owner’s own WhatsApp, which stands in for the borrower.' },
  mocked: { mark: '○', word: 'mocked', cls: 'wa-mocked', tip: 'Mock mode: nothing left this app. It is logged in the Outbox as “would have sent”.' },
  failed: { mark: '✕', word: 'failed', cls: 'wa-failed', tip: 'Sending failed. It is logged as failed in the Outbox; the call itself is saved.' },
  sending: { mark: '…', word: 'sending', cls: 'wa-mocked', tip: 'Being sent, or interrupted before it finished.' },
};

export function WhatsAppStatus({ status, error }: { status?: string | null; error?: string | null }) {
  const l = status ? LOOK[status] : undefined;
  if (!l) return null;
  return <span className={`wa-status ${l.cls}`} title={error ? `${l.tip} ${error}` : l.tip}>WhatsApp: {l.mark} {l.word}</span>;
}
export default WhatsAppStatus;
