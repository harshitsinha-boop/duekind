/** One header for every inner page: a small label saying what the page is for, the title, and one plain sentence. */
export function PageHeader({ eyebrow, title, children, actions }: { eyebrow: string; title: React.ReactNode; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="sh-pagehead sh-rise">
      <span className="sh-eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      {children && <p className="lead">{children}</p>}
      {actions && <div className="mt-3 d-flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}
export default PageHeader;
