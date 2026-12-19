// Copies docs/FORMAT.md into the site as the "File format" page, so the
// repository keeps one copy of the format. Runs before every build.

import fs from 'node:fs';

const src = new URL('../../docs/FORMAT.md', import.meta.url);
const dest = new URL('../content/docs/format.md', import.meta.url);

const body = fs.readFileSync(src, 'utf8').replace(/^# .*\n+/, '');
const page = `---
title: File format
description: The taste/ folder, file by file. Other projects commit these files, so Taste keeps reading every shape described here.
---

<!-- Generated from docs/FORMAT.md by scripts/sync-docs.mjs. Edit that file. -->

${body}`;
fs.writeFileSync(dest, page);
