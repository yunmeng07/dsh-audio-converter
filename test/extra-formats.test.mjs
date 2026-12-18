import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decryptUc } from '../lib/uc.js';
import { decryptXiami } from '../lib/xiami.js';
import { decryptXimalaya, generateXimalayaScrambleTable } from '../lib/ximalaya.js';
import { decryptMigu, recoverMiguKey } from '../lib/migu.js';
import { decryptJoox } from '../lib/joox.js';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

test('UC cache restores bytes by XORing with 0xA3', () => {
  const original = Buffer.from('UC cache test payload');
  const encrypted = Buffer.from(original.map((byte) => byte ^ 0xa3));
  assert.deepEqual(decryptUc(encrypted), original);
  assert.throws(() => decryptUc(Buffer.alloc(4)), /过短/);
});

test('Xiami .xm decrypts the reference fixture to an Ogg stream', () => {
  const decrypted = decryptXiami(fs.readFileSync(path.join(FIXTURES, 'test.xm')));
  assert.equal(decrypted.subarray(0, 4).toString('ascii'), 'OggS');
  assert.equal(decrypted.length, 35012);
  assert.throws(() => decryptXiami(Buffer.alloc(16)), /magic/);
});

test('Migu .mg3d keyless recovery decrypts the reference fixture to an Ogg stream', () => {
  const encrypted = fs.readFileSync(path.join(FIXTURES, 'test.mg3d'));
  assert.ok(recoverMiguKey(encrypted));
  const decrypted = decryptMigu(encrypted);
  assert.equal(decrypted.subarray(0, 4).toString('ascii'), 'OggS');
  assert.equal(decrypted.length, encrypted.length);
});

test('Ximalaya scramble tables match the reference and x2m/x3m round-trip', () => {
  const x2mTable = generateXimalayaScrambleTable(0.615243, 3.837465);
  const x3mTable = generateXimalayaScrambleTable(0.726354, 3.948576);
  assert.deepEqual(Array.from(x2mTable.subarray(0, 15)), [681, 683, 340, 682, 680, 684, 339, 679, 685, 338, 678, 1023, 0, 341, 686]);
  assert.deepEqual(Array.from(x3mTable.subarray(0, 10)), [598, 653, 531, 775, 342, 925, 98, 368, 970, 53]);

  const plain = Buffer.alloc(1536);
  plain.write('OggS', 0, 'ascii');
  for (let i = 4; i < plain.length; i++) plain[i] = (i * 37) & 0xff;
  for (const [kind, table, key] of [
    ['x2m', x2mTable, Buffer.from('xmly', 'ascii')],
    ['x3m', x3mTable, Buffer.from('3989d111aad5613940f4fc44b639b292', 'ascii')],
  ]) {
    const encrypted = Buffer.from(plain);
    for (let i = 0; i < 1024; i++) encrypted[table[i]] = plain[i] ^ key[i % key.length];
    assert.deepEqual(decryptXimalaya(encrypted, kind), plain);
  }
});

test('JOOX E!04 decrypts the reference vector with the install UUID', () => {
  const fixture = Buffer.from('RSEwNAAAAAAAAAALd4H9RelHiI5Ds+CWoWscQQ==', 'base64');
  assert.equal(decryptJoox(fixture, '0'.repeat(32)).toString('utf8'), 'Hello World');
  assert.throws(() => decryptJoox(fixture, ''), /32 位/);
  assert.throws(() => decryptJoox(fixture, '1234'), /32 位/);
  assert.throws(() => decryptJoox(Buffer.from('not-joox-file-but-long-enough'), '0'.repeat(32)), /E!04/);
});

test('JOOX E!04 decryption handles multiple 1 MiB blocks', () => {
  const uuid = '1'.repeat(32);
  const salt = Buffer.from([
    0xa4, 0x0b, 0xc8, 0x34, 0xd6, 0x95, 0xf3, 0x13,
    0x23, 0x23, 0x43, 0x23, 0x54, 0x63, 0x83, 0xf3,
  ]);
  const key = crypto.pbkdf2Sync(Buffer.from(uuid, 'utf8'), salt, 1000, 16, 'sha1');
  const plain = Buffer.alloc(0x100000 + 12345);
  for (let i = 0; i < plain.length; i++) plain[i] = (i * 31 + 7) & 0xff;
  const blocks = [];
  for (let offset = 0; offset < plain.length; offset += 0x100000) {
    const cipher = crypto.createCipheriv('aes-128-ecb', key, null);
    blocks.push(cipher.update(plain.subarray(offset, offset + 0x100000)), cipher.final());
  }
  const header = Buffer.alloc(12);
  Buffer.from('E!04', 'ascii').copy(header, 0);
  header.writeBigUInt64BE(BigInt(plain.length), 4);
  assert.deepEqual(decryptJoox(Buffer.concat([header, ...blocks]), uuid), plain);
});
