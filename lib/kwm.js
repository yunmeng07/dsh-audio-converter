/**
 * Kuwo Music .kwm decryption.
 *
 * Two layouts are handled:
 *   1. Newer header with magic "yeelion-kuwo-tme" or "yeelion-kuwo\0\0\0\0":
 *      1024-byte header, 8-byte key material at 0x18, 32-byte XOR mask
 *      derived from that key and a fixed string, audio starts at 0x400.
 *   2. Legacy 1024-byte header without magic: the audio is XORed with a
 *      32-byte repeating key. The key is recovered from repeated ciphertext
 *      blocks (plaintext silence) and validated by recognizing the audio
 *      container header. This is best-effort, matching community tools.
 */
import { detectFormat } from './qmc.js';
import { isKwmMagic } from './magic.js';

export const KWM_HEADER_LEN = 1024;
export const KWM_KEY_LEN = 32;
const PREDEFINED_KEY = 'MoOtOiTvINGwd2E6n0E1i7L5t2IoOoNk';

function normalizeLeadingSilence(audio) {
  if (detectFormat(audio) !== 'bin') return audio;
  let offset = 0;
  const limit = Math.min(audio.length, 4096);
  while (offset < limit && audio[offset] === 0) offset++;
  if (offset === 0 || offset >= audio.length) return audio;
  return detectFormat(audio.subarray(offset)) === 'bin' ? audio : audio.subarray(offset);
}

function buildMaskFromDecimal(raw) {
  let decimal = String(raw);
  if (decimal.length > 32) decimal = decimal.slice(0, 32);
  else if (decimal.length < 32) decimal = decimal.padEnd(32, decimal);
  const mask = Buffer.alloc(32);
  for (let i = 0; i < 32; i++) {
    mask[i] = PREDEFINED_KEY.charCodeAt(i) ^ decimal.charCodeAt(i);
  }
  return mask;
}

/** Derive the 32-byte XOR mask from a magic-header KWM key field at 0x18. */
export function deriveKwmMask(header) {
  if (!Buffer.isBuffer(header) || header.length < 0x20) throw new Error('KWM 头部过短');
  return buildMaskFromDecimal(header.readBigUInt64LE(0x18).toString(10));
}

// MusicDecrypto reads only the low 32 bits at 0x18; some files may have
// non-zero bytes right after that field.
function deriveKwmMask32(header) {
  return buildMaskFromDecimal(header.readUInt32LE(0x18).toString(10));
}

function xorWithMask(body, mask) {
  const out = Buffer.allocUnsafe(body.length);
  for (let i = 0; i < body.length; i++) out[i] = body[i] ^ mask[i & 31];
  return out;
}

function tryLegacyKey(data, key) {
  const start = KWM_HEADER_LEN;
  const end = Math.min(data.length, start + 4096);
  const probe = Buffer.allocUnsafe(end - start);
  for (let i = 0; i < probe.length; i++) probe[i] = data[start + i] ^ key[i & 31];
  let offset = 0;
  while (offset < probe.length && probe[offset] === 0) offset++;
  return detectFormat(probe.subarray(offset)) !== 'bin';
}

function decryptLegacyKwm(data) {
  if (data.length < KWM_HEADER_LEN + 64) throw new Error('酷我 KWM 文件过短');
  const body = data.subarray(KWM_HEADER_LEN);
  const chunkCount = Math.min(2048, Math.floor(body.length / KWM_KEY_LEN));
  const candidates = [];
  const seen = new Set();
  const addCandidate = (key) => {
    const hex = key.toString('hex');
    if (!seen.has(hex)) {
      seen.add(hex);
      candidates.push(Buffer.from(key));
    }
  };

  let previous = Buffer.from(body.subarray(0, KWM_KEY_LEN));
  for (let i = 1; i < chunkCount; i++) {
    const current = Buffer.from(body.subarray(i * KWM_KEY_LEN, (i + 1) * KWM_KEY_LEN));
    if (current.equals(previous)) addCandidate(current);
    previous = current;
  }
  // Some older muxers encode the key with its two 16-byte halves swapped.
  addCandidate(Buffer.concat([previous.subarray(16), previous.subarray(0, 16)]));
  for (let i = 0; i < Math.min(64, chunkCount); i++) {
    addCandidate(body.subarray(i * KWM_KEY_LEN, (i + 1) * KWM_KEY_LEN));
  }

  const chosen = candidates.find((candidate) => tryLegacyKey(data, candidate));
  if (!chosen) {
    throw new Error('无法恢复酷我 KWM 密钥。请确认文件完整且为受支持的老版 KWM 格式。');
  }
  return normalizeLeadingSilence(xorWithMask(body, chosen));
}

/** Decrypt a .kwm file and return the plain audio bytes. */
export function decryptKwm(buffer) {
  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (data.length <= KWM_HEADER_LEN) throw new Error('酷我 KWM 文件过短');
  const head = data.subarray(0, Math.min(16, data.length));
  if (isKwmMagic(head)) {
    const header = data.subarray(0, KWM_HEADER_LEN);
    const body = data.subarray(KWM_HEADER_LEN);
    const masks = [deriveKwmMask(header)];
    const mask32 = deriveKwmMask32(header);
    if (!mask32.equals(masks[0])) masks.push(mask32);
    for (const mask of masks) {
      const audio = normalizeLeadingSilence(xorWithMask(body, mask));
      if (detectFormat(audio) !== 'bin') return audio;
    }
    // Return the primary candidate so the caller reports an unrecognized result.
    return normalizeLeadingSilence(xorWithMask(body, masks[0]));
  }
  return decryptLegacyKwm(data);
}
