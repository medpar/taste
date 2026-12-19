import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { Logo } from '@/components/logo';
import { repoUrl } from './shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <>
          <Logo className="size-5" />
          <span className="font-semibold">Taste</span>
        </>
      ),
    },
    githubUrl: repoUrl,
    links: [{ text: 'Docs', url: '/docs', active: 'nested-url' }],
  };
}
