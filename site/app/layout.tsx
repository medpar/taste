import type { Metadata } from 'next';
import { Schibsted_Grotesk } from 'next/font/google';
import { Provider } from '@/components/provider';
import { asset } from '@/lib/shared';
import './global.css';

// Downloaded at build time and served with the site: no request to Google from a reader's browser.
const sans = Schibsted_Grotesk({ subsets: ['latin'], variable: '--font-schibsted' });

export const metadata: Metadata = {
  title: { default: 'Taste: the design canvas your coding agent can use', template: '%s | Taste' },
  description: 'Keep your designs as small files in your repo, comment on any element, and let Claude Code, Codex or Gemini edit the file.',
  icons: { icon: asset('/icon.svg') },
};

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={sans.variable} suppressHydrationWarning>
      <body className="flex flex-col min-h-screen">
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}
