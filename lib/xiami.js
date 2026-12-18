/**
 * Xiami Music .xm decryption.
 *
 * Header (16 bytes):
 *   0x00  "ifmt"
 *   0x04  format name (e.g. "FLAC", "Oggs", " MP3")
 *   0x08  0xfe 0xfe 0xfe 0xfe
 *   0x0c  24-bit little-endian count of leading bytes copied as-is
 *   0x0f  file key byte
 *   0x10  audio payload; bytes after the plaintext prefix are transformed
 *         with (key - 1) - byte, modulo 256.
 */

import { XIAMI_MAGIC, XIAMI_PADDING } from './magic.js';

export function decryptXiami(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) throw new Error('虾米 .xm 文件过短');
  if (!buffer.subarray(0, 4).equals(XIAMI_MAGIC) || !buffer.subarray(8, 12).equals(XIAMI_PADDING)) {
    throw new Error('不是有效的虾米 .xm 文件（ifmt magic 不匹配）');
  }
  const copyLength = buffer[0x0c] | (buffer[0x0d] << 8) | (buffer[0x0e] << 16);
  const out = Buffer.from(buffer.subarray(0x10));
  if (copyLength > out.length) throw new Error('虾米 .xm 头部的明文长度超出文件长度');
  const key = (buffer[0x0f] - 1) & 0xff;
  for (let i = copyLength; i < out.length; i++) {
    out[i] = (key - out[i]) & 0xff;
  }
  return out;
}
