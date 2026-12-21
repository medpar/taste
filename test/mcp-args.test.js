import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readArgs } from '../src/mcp/args.js';
import { TOOLS, TOOLS_BY_NAME } from '../src/mcp/tools.js';

const styles = TOOLS_BY_NAME.get('taste_update_styles');

test('a list or an object sent as a string of JSON is read as what was meant', () => {
  const a = readArgs(styles, { item: 'home', updates: '[{"nodes": "@3:12", "styles": "{\\"font-size\\": \\"40px\\"}"}]' });
  assert.deepEqual(a, { item: 'home', updates: [{ nodes: ['@3:12'], styles: { 'font-size': '40px' } }] });
});

test('text that looks like JSON stays text', () => {
  const t = TOOLS_BY_NAME.get('taste_set_text');
  const a = readArgs(t, { item: 'home', updates: [{ nodes: ['@1:0'], text: '[draft]' }] });
  assert.equal(a.updates[0].text, '[draft]');
});

test('what is missing is named, with the shape of the call', () => {
  assert.throws(() => readArgs(styles, { item: 'home', nodes: ['@3:12'], styles: { color: 'red' } }), /needs updates\. It takes \{item: string, updates: \[\{nodes: \[string, …\], styles: object\}, …\]\}/);
  assert.throws(() => readArgs(styles, { item: 'home', updates: [{ nodes: ['@3:12'] }] }), /needs updates\[0\]\.styles/);
});

test('a tool with nothing required takes no arguments', () => {
  for (const t of TOOLS) if (!t.inputSchema.required?.length) assert.deepEqual(readArgs(t, undefined), {});
});
