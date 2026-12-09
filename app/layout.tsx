import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import '@coreui/coreui/dist/css/coreui.min.css';
import './globals.css';
import './superhuman.css';
import { APP } from '@/app.config';
import { AppShell } from '@/components/AppShell';

/** Inter stands in for Super Sans VF (the reference's custom face). It is a variable font, so the signature weight 460 renders exactly. */
const inter = Inter({ subsets: ['latin', 'latin-ext'], variable: '--font-sans', display: 'swap' });

export const metadata: Metadata = {
  title: { default: `${APP.name} – ${APP.tagline}`, template: `%s · ${APP.name}` },
  description: APP.tagline,
};

const themeScript = `try{var t=localStorage.getItem('coreui-theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.setAttribute('data-coreui-theme',t)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
