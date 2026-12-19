import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { itemPath } from '../src/core/project.js';
import { GAP, listVersions, readVersion, restoreVersion, versionTracker } from '../src/core/versions.js';
import { history } from '../src/ops/history.js';
import { tempProject } from './helpers.js';

test('a burst of edits leaves one version, and a restore can be undone', (t) => {
  const project = tempProject(t);
  const id = 'app/home.html';
  const file = itemPath(project, id);
  const first = fs.readFileSync(file, 'utf8');
  const track = versionTracker(project);
  const edit = (text, at) => {
    fs.writeFileSync(file, text);
    track.changed(id, at);
  };
  edit(first + '<p>one</p>', 1e12);
  edit(first + '<p>two</p>', 1e12 + 1000); // the same burst
  edit(first + '<p>three</p>', 1e12 + GAP + 5000); // a new one
  const list = listVersions(project, id).filter((x) => x.v !== 'head');
  assert.equal(list.length, 2);
  assert.equal(readVersion(project, id, list[1].v), first);
  assert.equal(readVersion(project, id, list[0].v), first + '<p>two</p>');

  restoreVersion(project, id, list[1].v);
  assert.equal(fs.readFileSync(file, 'utf8'), first);
  assert.equal(readVersion(project, id, listVersions(project, id)[0].v), first + '<p>three</p>');
  assert.match(history(project, { item: id }), /2 earlier versions of app\/home.html/);
});
