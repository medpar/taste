import type { Metadata } from 'next';
import { Intel_One_Mono } from 'next/font/google';
import localFont from 'next/font/local';
import { Provider } from '@/components/provider';
import { asset } from '@/lib/shared';
import './global.css';

// Absans sets the home page and every title. Ronzino, from the same foundry, sets the docs: it has a bold and an
// italic. Both are by Collletttivo, under the SIL Open Font License (fonts/*-OFL.txt). Everything is served with
// the site: no request to a font host from a reader's browser.
const absans = localFont({ src: './fonts/absans-400.woff2', weight: '400', variable: '--font-absans' });
const ronzino = localFont({
  src: [
    { path: './fonts/ronzino-400.woff2', weight: '400' }, { path: './fonts/ronzino-400-italic.woff2', weight: '400', style: 'italic' },
    { path: './fonts/ronzino-500.woff2', weight: '500' }, { path: './fonts/ronzino-700.woff2', weight: '700' },
  ],
  variable: '--font-ronzino', preload: false,
});
const mono = Intel_One_Mono({ subsets: ['latin'], variable: '--font-intel' });

export const metadata: Metadata = {
  title: { default: 'Taste: the design canvas your coding agent can use', template: '%s | Taste' },
  description: 'Keep your designs as small files in your repo, comment on any element, and let Claude Code, Codex or Gemini edit the file.',
  icons: { icon: asset('/icon.svg') },
};

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${absans.variable} ${ronzino.variable} ${mono.variable}`} suppressHydrationWarning>
      <body className="flex flex-col min-h-screen">
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}
