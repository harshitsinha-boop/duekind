'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { APP } from '@/app.config';
import { DataNoteBanner } from './DataNoteBanner';
import { GuidedTour, startTour } from './GuidedTour';
import { ToastProvider } from './OutboxToast';

const THEME_KEY = 'coreui-theme';
const isActive = (path: string, href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(href + '/'));

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [menu, setMenu] = useState(false);
  const [dark, setDark] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => { setDark(document.documentElement.getAttribute('data-coreui-theme') === 'dark'); }, []);
  useEffect(() => { setMenu(false); }, [pathname]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 4);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);

  const toggleTheme = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.setAttribute('data-coreui-theme', next);
    localStorage.setItem(THEME_KEY, next);
    setDark(!dark);
  };

  const portUrl = process.env.NEXT_PUBLIC_PORT_URL || '#';
  return (
    <ToastProvider>
      <a href="#main" className="skip-link">Skip to content</a>
      <DataNoteBanner />
      <header className={`sh-header${scrolled ? ' scrolled' : ''}`}>
        <div className="sh-page">
          <div className="bar">
            <Link href="/" className="sh-brand" aria-label={`${APP.name} home`}><span className="sh-mark" aria-hidden="true" />{APP.name}</Link>
            <nav aria-label="Main"><ul className="sh-nav">
              {APP.nav.map((n) => (
                <li key={n.href}>
                  <Link href={n.href} className={isActive(pathname, n.href) ? 'active' : undefined} aria-current={isActive(pathname, n.href) ? 'page' : undefined} data-tour={n.href === '/how-it-works' ? 'nav-how' : undefined}>{n.label}</Link>
                </li>
              ))}
            </ul></nav>
            <div className="sh-actions">
              <a className="btn btn-sm btn-outline-secondary d-none d-xxl-inline-flex" href={portUrl} {...(portUrl === '#' ? { title: 'Portfolio hub link coming soon' } : { target: '_blank', rel: 'noreferrer' })}>Part of Harshit&apos;s Port ↗</a>
              <button type="button" className="btn btn-sm btn-secondary sh-hide-sm" onClick={startTour}>▶ 60-second tour</button>
              <button type="button" className="btn btn-sm btn-link text-decoration-none" style={{ color: 'var(--sh-text)' }} onClick={toggleTheme} aria-label="Toggle light or dark mode">{dark ? '☀ Light' : '🌙 Dark'}</button>
              <button type="button" className="sh-burger" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-controls="sh-mobile" aria-label="Toggle navigation">{menu ? '✕' : '☰'}</button>
            </div>
          </div>
        </div>
        {menu && (
          <nav id="sh-mobile" className="sh-mobile" aria-label="Mobile"><div className="sh-page"><ul>
            {APP.nav.map((n) => <li key={n.href}><Link href={n.href} className={isActive(pathname, n.href) ? 'active' : undefined}>{n.label}</Link></li>)}
            <li><button type="button" className="btn btn-secondary mt-3 w-100" onClick={() => { setMenu(false); startTour(); }}>▶ 60-second tour</button></li>
          </ul></div></nav>
        )}
      </header>

      <main id="main" className="sh-main">
        <div className="sh-page">{children}</div>
      </main>

      <footer className="sh-footer">
        <div className="sh-page">
          <div className="row g-5">
            <div className="col-lg-5">
              <div className="brand">{APP.name}</div>
              <p className="mt-2 mb-0">{APP.tagline}</p>
              <span className="free-tier">Built on free tiers: <b>Vercel · Neon · Gemini · GitHub</b></span>
            </div>
            <div className="col-6 col-lg-2 offset-lg-1">
              <h2>Product</h2>
              <ul>{APP.nav.slice(0, 4).map((n) => <li key={n.href}><Link href={n.href}>{n.label}</Link></li>)}</ul>
            </div>
            <div className="col-6 col-lg-2">
              <h2>Under the hood</h2>
              <ul>{APP.nav.slice(4).map((n) => <li key={n.href}><Link href={n.href}>{n.label}</Link></li>)}<li><Link href="/evals/review">Hand review</Link></li></ul>
            </div>
            <div className="col-6 col-lg-2">
              <h2>Source</h2>
              <ul>
                <li><a href={APP.repoUrl} target="_blank" rel="noreferrer">View on GitHub ↗</a></li>
                <li><a href="https://coreui.io" target="_blank" rel="noreferrer">CoreUI (MIT) ↗</a></li>
              </ul>
            </div>
          </div>
          <div className="legal">
            <span>Portfolio demo with simulated borrowers. Not a real lender, and no real borrower is ever called.</span>
            <span>Visual style inspired by Superhuman&apos;s editorial design; not affiliated with Superhuman.</span>
          </div>
        </div>
      </footer>
      <GuidedTour />
    </ToastProvider>
  );
}
export default AppShell;
