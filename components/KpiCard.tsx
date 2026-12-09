import { CCard, CCardBody } from '@coreui/react';
import { Explain } from './ExplainTooltip';

export function KpiCard({
  label,
  value,
  sub,
  term,
  tone = 'primary',
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
  /** glossary term → adds an ⓘ tooltip to the label */
  term?: string;
  tone?: 'primary' | 'success' | 'warning' | 'danger' | 'info';
}) {
  return (
    <CCard className="h-100 kpi-card" data-tone={tone}>
      <CCardBody>
        <div className="kpi-label">{term ? <Explain term={term}>{label}</Explain> : label}</div>
        <div className="kpi-value">{value}</div>
        {sub && <div className="text-body-secondary small">{sub}</div>}
      </CCardBody>
    </CCard>
  );
}
export default KpiCard;
