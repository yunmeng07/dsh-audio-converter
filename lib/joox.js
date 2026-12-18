/**
 * JOOX encrypted downloads (.ofl_en, encryption version E!04).
 *
 * Layout: 4-byte "E!04" magic + 8-byte big-endian original size, followed by
 * AES-128-ECB/PKCS7 blocks of at most 1 MiB of plaintext + 16 bytes padding.
 * The AES key is PBKDF2-HMAC-SHA1(password = JOOX install UUID, default salt,
 * 1000 iterations, 16 bytes).
 */

import crypto from 'node:crypto';

const MAGIC = Buffer.from('E!04', 'ascii');
const SALT = Buffer.from([
  0xa4, 0x0b, 0xc8, 0x34, 0xd6, 0x95, 0xf3, 0x13,
  0x23, 0x23, 0x43, 0x23, 0x54, 0x63, 0x83, 0xf3,
]);
const BLOCK_SIZE = 0x100000 + 0x10; // 1 MiB plaintext + PKCS7 padding block

export function jooxInstallUuid(value) {
  const uuid = String(value ?? '').trim();
  if (!uuid) {
    throw new Error('JOOX .ofl_en 需要 32 位安装 UUID（在页面的 JOOX UUID 输入框、插件配置 jooxUuid 或环境变量 DSH_JOOX_UUID 中提供）。');
  }
  if (uuid.length !== 32) {
    throw new Error('JOOX 安装 UUID 应为 32 位字符。请确认复制完整，不要包含额外空格。');
  }
  return uuid;
}

export function decryptJoox(buffer, seed) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 28) throw new Error('JOOX 文件过短');
  if (!buffer.subarray(0, 4).equals(MAGIC)) throw new Error('不是有效的 JOOX E!04 文件');
  const uuid = jooxInstallUuid(seed);
  const key = crypto.pbkdf2Sync(Buffer.from(uuid, 'utf8'), SALT, 1000, 16, 'sha1');
  const chunks = [];
  for (let offset = 12; offset < buffer.length; offset += BLOCK_SIZE) {
    const block = buffer.subarray(offset, Math.min(offset + BLOCK_SIZE, buffer.length));
    if (block.length === 0 || block.length % 16 !== 0) throw new Error('JOOX 加密块长度异常');
    const decipher = crypto.createDecipheriv('aes-128-ecb', key, null);
    chunks.push(Buffer.concat([decipher.update(block), decipher.final()]));
  }
  return Buffer.concat(chunks);
}
