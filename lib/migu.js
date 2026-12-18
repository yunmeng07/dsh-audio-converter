/**
 * Migu Music .mg3d (keyless variant).
 *
 * Each byte is shifted by subtracting a 32-byte key byte at the same
 * position modulo 32. For keyless files the key consists of uppercase hex
 * characters and can be recovered from the first 4 KiB: for every key index,
 * pick the most frequent uppercase-hex byte at positions congruent to that
 * index.
 */

const ANALYSIS_SIZE = 0x1000;
const KEY_LENGTH = 32;

function isUpperHex(byte) {
  return (byte >= 0x30 && byte <= 0x39) || (byte >= 0x41 && byte <= 0x46);
}

/** Recover a keyless Migu key from the first 4 KiB, or return null. */
export function recoverMiguKey(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < ANALYSIS_SIZE) return null;
  const counts = Array.from({ length: KEY_LENGTH }, () => new Map());
  for (let i = 0; i < ANALYSIS_SIZE; i++) {
    const byte = buffer[i];
    if (!isUpperHex(byte)) continue;
    const map = counts[i % KEY_LENGTH];
    map.set(byte, (map.get(byte) || 0) + 1);
  }
  const key = Buffer.allocUnsafe(KEY_LENGTH);
  for (let i = 0; i < KEY_LENGTH; i++) {
    const map = counts[i];
    if (map.size === 0) return null;
    // Match the reference C++ map iteration: on equal frequency pick the
    // numerically smallest byte (the first maximum in byte order).
    let best = -1;
    let bestCount = -1;
    for (let byte = 0; byte < 256; byte++) {
      const count = map.get(byte) || 0;
      if (count > bestCount) {
        best = byte;
        bestCount = count;
      }
    }
    key[i] = best;
  }
  return key;
}

export function decryptMigu(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < ANALYSIS_SIZE) {
    throw new Error('Migu .mg3d 文件过短或损坏');
  }
  const key = recoverMiguKey(buffer);
  if (!key) throw new Error('无法从 Migu .mg3d 文件头恢复密钥，可能不是 keyless 版本');
  const out = Buffer.allocUnsafe(buffer.length);
  for (let i = 0; i < buffer.length; i++) {
    out[i] = (buffer[i] - key[i % KEY_LENGTH]) & 0xff;
  }
  return out;
}
