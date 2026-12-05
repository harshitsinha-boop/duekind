/**
 * How a follow-up message went, in one phrase: "WhatsApp: ● sent", "○ mocked" or "✕ failed", and the same for the
 * supervisor alert. Mocked means the app is in mock mode: the message is in the Outbox as "would have sent".
 */
type Tips = { sent: string; mocked: string; failed: string; sending: string };

const MARK = { sent: '●', mocked: '○', failed: '✕', sending: '…' } as const;
const CLASS = { sent: 'ds-sent', mocked: 'ds-mocked', failed: 'ds-failed', sending: 'ds-mocked' } as const;
const MOCK_TIP = 'Mock mode: nothing left this app. It is logged in the Outbox as “would have sent”.';
const FAIL_TIP = 'Sending failed. It is logged as failed in the Outbox; the call itself is saved.';
const SENDING_TIP = 'Being sent, or interrupted before it finished.';

export function DeliveryStatus({ label, status, error, tips }: { label: string; status?: string | null; error?: string | null; tips: Tips }) {
  if (!status || !(status in MARK)) return null;
  const s = status as keyof typeof MARK;
  const tip = tips[s];
  return <span className={`ds-status ${CLASS[s]}`} title={error ? `${tip} ${error}` : tip}>{label}: {MARK[s]} {s}</span>;
}

export const WhatsAppStatus = ({ status, error }: { status?: string | null; error?: string | null }) => (
  <DeliveryStatus label="WhatsApp" status={status} error={error} tips={{ sent: 'Sent to the owner’s own WhatsApp, which stands in for the borrower.', mocked: MOCK_TIP, failed: FAIL_TIP, sending: SENDING_TIP }} />
);

export const AlertStatus = ({ status, error }: { status?: string | null; error?: string | null }) => (
  <DeliveryStatus label="Supervisor alert" status={status} error={error} tips={{ sent: 'Posted to the supervisor channel (or the owner’s Telegram chat).', mocked: MOCK_TIP, failed: FAIL_TIP, sending: SENDING_TIP }} />
);
