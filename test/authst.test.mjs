import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAuthstCandidates } from '../lib/ekey.js';

test('normalizeAuthstCandidates keeps every scanned token, deduplicated and longest first', () => {
  const shortToken = 'A'.repeat(40);
  const longToken = 'B'.repeat(120);
  const mediumToken = `${'C'.repeat(80)}=`;
  const urlSafeToken = `${'E'.repeat(21)}+_/`;
  const text = [
    '\uFEFF',
    shortToken,
    longToken,
    mediumToken,
    shortToken,
    'not a token because it has spaces',
    'D'.repeat(20),
    urlSafeToken,
  ].join('\r\n');
  assert.deepEqual(normalizeAuthstCandidates(text), [
    longToken,
    mediumToken,
    shortToken,
    urlSafeToken,
  ]);
});

test('normalizeAuthstCandidates returns an empty array when no valid token is present', () => {
  assert.deepEqual(normalizeAuthstCandidates(''), []);
  assert.deepEqual(normalizeAuthstCandidates('too-short\nhas spaces\n\uFEFF\n'), []);
});
