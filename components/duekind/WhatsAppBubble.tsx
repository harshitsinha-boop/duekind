/** Preview of the WhatsApp confirmation (not actually sent in the demo). */
export function WhatsAppBubble({ text, rtl }: { text: string; rtl?: boolean }) {
  return (
    <div className="wa-wrap" aria-label="WhatsApp confirmation preview">
      <div className="wa-head">🟢 WhatsApp preview <span className="small opacity-75">(not sent in the demo)</span></div>
      <div className="wa-bubble" dir={rtl ? 'rtl' : undefined}>{text}<span className="wa-time">✓✓</span></div>
    </div>
  );
}
export default WhatsAppBubble;
