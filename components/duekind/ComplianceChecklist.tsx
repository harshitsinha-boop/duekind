import compliance from '@/config/compliance.json';

/** The 7 fair-collection rules, ticked for this call. "Guard fixed" = the raw reply would have broken it, but was rewritten before speaking. */
export function ComplianceChecklist({ flags, violations }: { flags: string[]; violations: string[] }) {
  return (
    <div className="mt-2">
      <div className="small fw-semibold mb-1">Rules check</div>
      <ul className="list-unstyled small mb-0 compliance-list">
        {compliance.rules.map((r) => {
          const broke = violations.includes(r.id);
          const fixed = !broke && flags.includes(r.id);
          return <li key={r.id}>{broke ? '❌' : fixed ? '🛡️' : '✅'} {r.label}{fixed && <span className="text-body-secondary"> – guard fixed a reply</span>}</li>;
        })}
      </ul>
    </div>
  );
}
export default ComplianceChecklist;
