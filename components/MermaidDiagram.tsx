'use client';
import { useEffect, useId, useState } from 'react';

export function MermaidDiagram({ chart }: { chart: string }) {
  const id = 'mmd' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const [svg, setSvg] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const mermaid = (await import('mermaid')).default;
        const dark = document.documentElement.getAttribute('data-coreui-theme') === 'dark';
        mermaid.initialize({
          startOnLoad: false, securityLevel: 'strict', theme: 'base',
          // the app's palette: lilac nodes, ink lines, parchment/cocoa ground
          themeVariables: dark
            ? { background: '#221b1c', primaryColor: '#3a2f45', primaryTextColor: '#f2f0eb', primaryBorderColor: '#bda6f5', lineColor: '#b4aca7', secondaryColor: '#2b1217', tertiaryColor: '#221b1c', fontFamily: 'inherit' }
            : { background: '#ffffff', primaryColor: '#e9e2ff', primaryTextColor: '#292827', primaryBorderColor: '#714cb6', lineColor: '#666666', secondaryColor: '#f2f0eb', tertiaryColor: '#ffffff', fontFamily: 'inherit' },
        });
        const { svg } = await mermaid.render(id, chart);
        if (alive) setSvg(svg);
      } catch (e) {
        if (alive) setErr((e as Error).message);
      }
    })();
    return () => { alive = false; };
  }, [chart, id]);
  if (err) return <pre className="small text-danger">{err}</pre>;
  if (!svg) return <div className="text-body-secondary small" aria-busy>Rendering diagram…</div>;
  return <div className="mermaid-wrap" role="img" aria-label="Architecture diagram" dangerouslySetInnerHTML={{ __html: svg }} />;
}
export default MermaidDiagram;
