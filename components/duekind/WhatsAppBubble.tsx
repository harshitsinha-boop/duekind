import { waLink } from '@/lib/integrations/walink';
import { WhatsAppStatus } from './WhatsAppStatus';

const NOTE: Record<string, string> = {
  sent: 'Delivered to the demo owner’s own WhatsApp, which stands in for the borrower. DueKind never messages a number from the dataset.',
  mocked: 'Mock mode: nothing was sent. It is in the Outbox as “would have sent”, and goes out for real once WhatsApp keys are added.',
  failed: 'Sending failed, so the Outbox shows it as failed. The call and this text are saved.',
  sending: 'Being sent…',
};

/** The WhatsApp confirmation after a promise, in the borrower's language, with how its delivery went. */
export function WhatsAppBubble({ text, rtl, status, error, callId }: { text: string; rtl?: boolean; status?: string | null; error?: string | null; callId?: string }) {
  return (
    <div className="wa-wrap" aria-label="WhatsApp confirmation">
      <div className="wa-head d-flex flex-wrap justify-content-between align-items-center gap-2">
        <span>🟢 WhatsApp confirmation</span>
        <WhatsAppStatus status={status} error={error} />
      </div>
      <div className="wa-bubble" dir={rtl ? 'rtl' : undefined}>{text}{status === 'sent' && <span className="wa-time">✓✓</span>}</div>
      <p className="wa-note">{status ? NOTE[status] : 'Preview only: this run never sends a message.'}{status === 'failed' && error ? ` ${error}` : ''}</p>
      <div className="wa-actions">
        <a href={waLink(text)} target="_blank" rel="noopener noreferrer">Open in WhatsApp</a>
        {callId && <a href={`/api/call/${callId}/ics`}>Add to calendar</a>}
      </div>
    </div>
  );
}
export default WhatsAppBubble;
