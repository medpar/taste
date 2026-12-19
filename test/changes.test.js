import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { designChanges } from '../src/core/changes.js';
import { tempProject } from './helpers.js';

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' });

test('lists the design edits since a commit, with the line that changed', (t) => {
  const project = tempProject(t);
  const repo = path.dirname(project.root);
  git(repo, 'init', '-q');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'designs');
  const home = path.join(project.root, 'pages/app/home.html');
  fs.writeFileSync(home, fs.readFileSync(home, 'utf8').replace('<h1>', '<h1 style="font-size: 40px">'));
  fs.writeFileSync(path.join(project.root, 'pages/app/second.html'), '<p>two</p>\n');
  fs.writeFileSync(path.join(project.root, 'pages/app/layout.json'), '{"home.html":{"x":10}}\n');

  const { files } = designChanges(project);
  const byFile = Object.fromEntries(files.map((f) => [f.file, f]));
  assert.equal(byFile['pages/app/home.html'].status, 'changed');
  assert.equal(byFile['pages/app/home.html'].id, 'app/home.html');
  assert.ok(byFile['pages/app/home.html'].diff.includes('+  <h1 style="font-size: 40px">Welcome</h1>'));
  assert.ok(byFile['pages/app/home.html'].diff.includes('-  <h1>Welcome</h1>'));
  assert.equal(byFile['pages/app/second.html'].status, 'added');
  assert.equal(byFile['pages/app/layout.json'].note, 'positions on the canvas only');

  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'edits');
  assert.equal(designChanges(project).files.length, 0);
  assert.equal(designChanges(project, { since: 'HEAD~1' }).files.length, 3);
  assert.throws(() => designChanges(project, { since: 'nope' }), /no commit "nope"/);
});
