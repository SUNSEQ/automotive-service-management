import { describe, expect, test } from 'vitest';
import { escapeHtml } from './html';

describe('escapeHtml', () => {
  test('escapes & < > " and apostrophe', () => {
    expect(escapeHtml(`O'Brien & Sons <b>`)).toBe('O&#39;Brien &amp; Sons &lt;b&gt;');
    expect(escapeHtml('say "hi"')).toBe('say &quot;hi&quot;');
  });
});
