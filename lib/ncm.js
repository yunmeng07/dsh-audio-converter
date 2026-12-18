/**
 * NetEase Cloud Music .ncm container decryption.
 *
 * Layout:
 *   magic "CTENFDAM" + 2 bytes + keyLen(u32le) + keyData
 *   metaLen(u32le) + metaData
 *   5 bytes + imageSpace(u32le) + imageLen(u32le) + imageSpace bytes
 *   audio ciphertext (XOR with a 256-byte keystream)
 *
 * The keyData is XOR 0x64 then AES-128-ECB. Its plaintext starts with
 * "neteasecloudmusic" followed by the actual stream key.
 */
import crypto from 'node:crypto';
import { NCM_MAGIC } from './magic.js';

const CORE_KEY = Buffer.from('687A4852416D736F356B496E62617857', 'hex'); // hzHRAmso5kInbaxW
const KEY_PREFIX = Buffer.from('neteasecloudmusic', 'ascii');

export function isNcm(data) {
  return Buffer.isBuffer(data) && data.length >= 8 && data.subarray(0, 8).equals(NCM_MAGIC);
}

function aesEcbDecryptNoPad(key, data) {
  const decipher = crypto.createDecipheriv('aes-128-ecb', key, null);
  decipher.setAutoPadding(false);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

function unpadPkcs7(data) {
  if (data.length === 0) throw new Error('NCM 密钥数据为空');
  const pad = data[data.length - 1];
  if (pad < 1 || pad > 16 || pad > data.length) throw new Error('NCM 密钥填充非法');
  for (let i = data.length - pad; i < data.length; i++) {
    if (data[i] !== pad) throw new Error('NCM 密钥填充非法');
  }
  return data.subarray(0, data.length - pad);
}

/** Build the 256-byte NCM audio keystream from the stream key. */
export function buildNcmKeystream(audioKey) {
  if (!audioKey || audioKey.length === 0) throw new Error('NCM 音频密钥为空');
  const box = new Uint8Array(256);
  for (let i = 0; i < 256; i++) box[i] = i;
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + box[i] + (audioKey[i % audioKey.length] & 0xff)) & 0xff;
    const tmp = box[i];
    box[i] = box[j];
    box[j] = tmp;
  }
  const stream = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const index = (i + 1) & 0xff;
    const a = box[index];
    stream[i] = box[(a + box[(a + index) & 0xff]) & 0xff];
  }
  return stream;
}

export function decryptNcm(buffer) {
  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (!isNcm(data)) throw new Error('不是有效的网易云音乐 NCM 文件（magic 不匹配）');
  if (data.length < 0x40) throw new Error('NCM 文件过短');

  let pos = 10;
  if (pos + 4 > data.length) throw new Error('NCM 音频密钥长度字段被截断');
  const keyLen = data.readUInt32LE(pos);
  pos += 4;
  if (keyLen <= 0 || keyLen > 4096 || pos + keyLen > data.length) {
    throw new Error('NCM 音频密钥长度异常');
  }
  const keyCipher = Buffer.from(data.subarray(pos, pos + keyLen));
  pos += keyLen;
  for (let i = 0; i < keyCipher.length; i++) keyCipher[i] ^= 0x64;
  if (keyCipher.length % 16 !== 0) throw new Error('NCM 音频密钥密文长度异常');
  const keyPlain = unpadPkcs7(aesEcbDecryptNoPad(CORE_KEY, keyCipher));
  if (keyPlain.length <= KEY_PREFIX.length || !keyPlain.subarray(0, KEY_PREFIX.length).equals(KEY_PREFIX)) {
    throw new Error('NCM 音频密钥无效（核心密钥不匹配）');
  }
  const audioKey = keyPlain.subarray(KEY_PREFIX.length);

  if (pos + 4 > data.length) throw new Error('NCM 元数据长度字段被截断');
  const metaLen = data.readUInt32LE(pos);
  pos += 4;
  if (pos + metaLen > data.length) throw new Error('NCM 元数据长度异常');
  pos += metaLen;

  // 5 reserved bytes, image frame space, actual cover length, cover data + padding.
  if (pos + 13 > data.length) throw new Error('NCM 封面区长度异常');
  pos += 5;
  const imageSpace = data.readUInt32LE(pos);
  pos += 4;
  const imageLen = data.readUInt32LE(pos);
  pos += 4;
  if (imageLen > imageSpace || pos + imageSpace > data.length) throw new Error('NCM 封面区长度异常');
  pos += imageSpace;
  if (pos >= data.length) throw new Error('NCM 音频数据为空');

  const stream = buildNcmKeystream(audioKey);
  const audio = Buffer.allocUnsafe(data.length - pos);
  for (let i = 0; i < audio.length; i++) {
    audio[i] = data[pos + i] ^ stream[i & 0xff];
  }
  return audio;
}
