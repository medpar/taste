import assert from 'node:assert/strict';
import test from 'node:test';
import { T, join, leave, move, tidy } from '../ui/js/split/model.js';

// The canvas's tab row as data (ui/js/split/model.js): plain functions, no page needed.
const tab = (page) => ({ repo: '/r', page });
const row = () => T.tabs.map((t) => t.page).join(' ');
const panes = () => T.splits.map((s) => s.panes.map((p) => p.page).join('|'));
const start = (...pages) => Object.assign(T, { tabs: pages.map(tab), splits: [], active: null });

test('a split keeps its tabs together in the row, in the order of its panes', () => {
  start('A', 'B', 'C', 'D', 'E');
  assert.ok(join(tab('D'), tab('A'), 'after'));
  assert.equal(row(), 'A D B C E');
  assert.deepEqual(T.splits[0].sizes, [0.5, 0.5]);
  assert.ok(join(tab('E'), tab('A'), 'before'));
  assert.equal(row(), 'E A D B C');
  assert.deepEqual(panes(), ['E|A|D']);
  // In a pane's place: the tab it replaced stays open, outside the split.
  assert.ok(join(tab('B'), tab('D'), 'replace'));
  assert.deepEqual(panes(), ['E|A|B']);
  assert.ok(T.tabs.some((t) => t.page === 'D'));
  // Two panes of one split trade places.
  assert.ok(join(tab('E'), tab('B'), 'replace'));
  assert.deepEqual(panes(), ['B|A|E']);
  // Four panes at most.
  assert.ok(join(tab('C'), tab('A'), 'after'));
  assert.equal(join(tab('D'), tab('A'), 'after'), false);
  assert.deepEqual(panes(), ['B|A|C|E']);
});

test('moving, leaving and closing tabs keep the splits whole', () => {
  start('A', 'B', 'C', 'D');
  join(tab('B'), tab('A'), 'after');
  join(tab('C'), tab('B'), 'after');
  assert.equal(row(), 'A B C D');
  // Between two of its split's tabs a tab changes the panes' order; at an end it leaves.
  move(tab('A'), 1);
  assert.deepEqual(panes(), ['B|A|C']);
  move(tab('C'), 3);
  assert.deepEqual(panes(), ['B|A']);
  assert.equal(row(), 'B A D C');
  // Any other tab goes round a split, not into it.
  move(tab('D'), 1);
  assert.equal(row(), 'B A D C');
  leave(tab('B'));
  assert.deepEqual(panes(), []);
  start('A', 'B', 'C');
  join(tab('C'), tab('A'), 'after');
  T.tabs = T.tabs.filter((t) => t.page !== 'A');
  tidy();
  assert.deepEqual(panes(), []);
});
