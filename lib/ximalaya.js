/**
 * Ximalaya Android encrypted audio (.x2m / .x3m).
 *
 * Only the first 1024 bytes are scrambled and XORed; the remainder is plain
 * audio. The scramble permutation is generated from the logistic map
 * x[n+1] = x[n] * step * (1 - x[n]), then replaced with the rank of each
 * value in the sorted sequence.
 */

const HEADER_LENGTH = 1024;
const TABLE_CACHE = new Map();

export function generateXimalayaScrambleTable(init, step, length = HEADER_LENGTH) {
  const keys = `${init}|${step}|${length}`;
  const cached = TABLE_CACHE.get(keys);
  if (cached) return cached;
  const values = new Array(length);
  let value = init;
  for (let i = 0; i < length; i++) {
    values[i] = value;
    value = value * step * (1 - value);
  }
  const sorted = [...values].sort((a, b) => a - b);
  const table = new Uint16Array(length);
  for (let i = 0; i < length; i++) {
    const index = sorted.indexOf(values[i]);
    table[i] = index;
    sorted[index] = -1;
  }
  TABLE_CACHE.set(keys, table);
  return table;
}

const PROFILES = {
  x2m: {
    init: 0.615243,
    step: 3.837465,
    key: Buffer.from('xmly', 'ascii'),
  },
  x3m: {
    init: 0.726354,
    step: 3.948576,
    key: Buffer.from('3989d111aad5613940f4fc44b639b292', 'ascii'),
  },
};

/** Decrypt an .x2m or .x3m buffer. */
export function decryptXimalaya(buffer, kind) {
  const profile = PROFILES[kind];
  if (!profile) throw new Error(`未知的喜马拉雅格式：${kind}`);
  if (!Buffer.isBuffer(buffer) || buffer.length < HEADER_LENGTH) {
    throw new Error('喜马拉雅加密文件过短');
  }
  const table = generateXimalayaScrambleTable(profile.init, profile.step);
  const out = Buffer.from(buffer);
  const encryptedHeader = Buffer.from(buffer.subarray(0, HEADER_LENGTH));
  for (let i = 0; i < HEADER_LENGTH; i++) {
    out[i] = encryptedHeader[table[i]] ^ profile.key[i % profile.key.length];
  }
  return out;
}
