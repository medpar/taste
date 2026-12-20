export const appName = 'Taste';
export const docsRoute = '/docs';

export const gitConfig = {
  user: 'medpar',
  repo: 'taste',
  branch: 'main',
};

export const repoUrl = `https://github.com/${gitConfig.user}/${gitConfig.repo}`;

/** The Mac app of the latest release. */
export const macDownloadUrl = `${repoUrl}/releases/latest/download/Taste.dmg`;

/** Where the site is served from: `/taste` on GitHub Pages, nothing locally. */
export const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

/** A file in public/, with the base path in front, for plain <img> and fetch. */
export const asset = (path: string) => `${basePath}${path}`;
