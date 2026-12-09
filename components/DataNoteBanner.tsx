'use client';
import { useEffect, useState } from 'react';
import { APP } from '@/app.config';

const KEY = 'data-note-dismissed';

/** The data-honesty note, as a dismissible wine strip at the very top of every page: one line, full detail on demand. */
export function DataNoteBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => setShow(localStorage.getItem(KEY) !== '1'), []);
  if (!show) return null;
  const n = APP.dataNote;
  return (
    <div className="sh-announce" role="region" aria-label="Data honesty note">
      <div className="sh-page">
        <details>
          <summary>
            <strong>Data honesty note:</strong> real payment histories, simulated people.
            <span className="more-link">Read the details</span>
          </summary>
          <div>
            <b>Source:</b> {n.source} <b>Licence:</b> {n.license} <b>Real:</b> {n.real} <b>Simulated / re-labelled:</b> {n.simulated}
          </div>
        </details>
        <button type="button" className="x" aria-label="Dismiss the data note" onClick={() => { localStorage.setItem(KEY, '1'); setShow(false); }}>✕</button>
      </div>
    </div>
  );
}
export default DataNoteBanner;
