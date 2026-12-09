'use client';
import { useEffect, useState } from 'react';
import { CCard, CCardBody, CCardHeader } from '@coreui/react';
import { CChart } from '@coreui/react-chartjs';

export function ChartCard({
  title,
  subtitle,
  type = 'bar',
  data,
  options,
  height = 260,
  fill = true,
}: {
  title: React.ReactNode;
  subtitle?: string;
  type?: 'bar' | 'line' | 'doughnut' | 'pie' | 'radar';
  data: any;
  options?: any;
  height?: number;
  /** Stretch to the height of the row (default). Turn off when the card sits in a column with other cards. */
  fill?: boolean;
}) {
  // Chart.js draws on a canvas, so CSS cannot recolour its text: follow the theme attribute ourselves.
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () => setDark(document.documentElement.getAttribute('data-coreui-theme') === 'dark');
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-coreui-theme'] });
    return () => mo.disconnect();
  }, []);
  const ink = dark ? '#b4aca7' : '#666666';
  const grid = dark ? '#3a2f31' : '#e3e3e2';
  const axis = type === 'doughnut' || type === 'pie' || type === 'radar' ? {} : { scales: { y: { beginAtZero: true, grid: { color: grid }, border: { display: false } }, x: { grid: { display: false } } } };
  return (
    <CCard className={fill ? 'h-100' : undefined}>
      <CCardHeader>
        <strong>{title}</strong>
        {subtitle && <div className="small text-body-secondary">{subtitle}</div>}
      </CCardHeader>
      <CCardBody>
        <div style={{ height }}>
          <CChart type={type} data={data} options={{ maintainAspectRatio: false, color: ink, font: { family: 'inherit' }, plugins: { legend: { display: type !== 'bar' && type !== 'line', position: type === 'doughnut' || type === 'pie' ? 'right' : 'top', labels: { usePointStyle: true, boxWidth: 8 } } }, ...axis, ...options }} />
        </div>
      </CCardBody>
    </CCard>
  );
}
export default ChartCard;
