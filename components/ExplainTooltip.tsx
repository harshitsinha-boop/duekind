'use client';
import { CTooltip } from '@coreui/react';
import { explain } from '@/lib/explain';

/** <Explain term="risk score">Risk score</Explain> -> label + ⓘ with a one-sentence plain-English tooltip. */
export function Explain({ term, children, text, iconOnly }: { term: string; children?: React.ReactNode; text?: string; /** just the ⓘ, for places where the label itself is a button (a button can't contain a button) */ iconOnly?: boolean }) {
  const tip = text ?? explain(term) ?? `No definition yet for "${term}" – add it to lib/explain.ts`;
  const icon = (
    <CTooltip content={tip} placement="top">
      <button type="button" className="explain-i" aria-label={`What is ${term}? ${tip}`}>
        ⓘ
      </button>
    </CTooltip>
  );
  return iconOnly ? icon : <span>{children ?? term}{icon}</span>;
}
export default Explain;
