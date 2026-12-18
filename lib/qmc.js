/**
 * QQ Music encrypted audio support.
 *
 * Supported layouts:
 *   - QMC1: .qmc0/.qmc3 (MP3), .qmc2/.qmcogg (OGG), .qmcflac (FLAC).
 *   - QMC2: musicex footer (.mflac/.mgg/.mmp4, key fetched from QQ Music)
 *           and legacy QTag / QMC2-v1 footers (key embedded in the file).
 *
 * Everything in this module is pure Buffer math with no I/O.
 */
import fs from 'node:fs';
import {
  isNcmMagic,
  isKgmMagic,
  isKwmMagic,
  isJooxMagic,
  isXiamiMagic,
} from './magic.js';

export const QMC1_FORMATS = Object.freeze({
  qmc0: 'mp3',
  qmc3: 'mp3',
  qmc4: 'mp3',
  qmc6: 'mp3',
  qmc8: 'mp3',
  qmc2: 'ogg',
  qmcogg: 'ogg',
  qmcflac: 'flac',
  tkm: null,
});

export const QMC2_FORMATS = Object.freeze({
  mflac: 'flac',
  mflac0: 'flac',
  mflach: 'flac',
  mgg: 'ogg',
  mgg0: 'ogg',
  mgg1: 'ogg',
  mggl: 'ogg',
  mmp4: 'm4a',
});

export const ENCRYPTED_EXTENSIONS = new Set([
  ...Object.keys(QMC1_FORMATS),
  ...Object.keys(QMC2_FORMATS),
].map((name) => `.${name}`).concat([
  '.ncm', '.kwm', '.kgm', '.kgma', '.vpr', '.kgg', '.kgg.flac', '.kgm.flac', '.vpr.flac',
  '.uc', '.xm', '.x2m', '.x3m', '.mg3d', '.ofl_en',
]));

/** Whether a filename looks like a supported encrypted music container. */
export function isEncryptedFileName(name) {
  const lower = String(name).toLowerCase();
  for (const extension of ENCRYPTED_EXTENSIONS) {
    if (lower.endsWith(extension)) return true;
  }
  return false;
}

/** Ordinary, unencrypted audio files that can be batch-converted as-is. */
export const PLAIN_AUDIO_EXTENSIONS = new Set([
  '.mp3', '.flac', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.wma',
  '.aiff', '.aif', '.ape', '.wv',
]);

export function isPlainAudioFileName(name) {
  const lower = String(name).toLowerCase();
  for (const extension of PLAIN_AUDIO_EXTENSIONS) {
    if (lower.endsWith(extension)) return true;
  }
  return false;
}

export const OUTPUT_FORMATS = Object.freeze([
  'mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'wma', 'original',
]);

const SIMPLE_KEY = Buffer.from([0x69, 0x56, 0x46, 0x38, 0x2b, 0x20, 0x15, 0x0b]);
const V2_KEY_1 = Buffer.from([0x33, 0x38, 0x36, 0x5a, 0x4a, 0x59, 0x21, 0x40, 0x23, 0x2a, 0x24, 0x25, 0x5e, 0x26, 0x29, 0x28]);
const V2_KEY_2 = Buffer.from([0x2a, 0x2a, 0x23, 0x21, 0x28, 0x23, 0x24, 0x25, 0x26, 0x5e, 0x61, 0x31, 0x63, 0x5a, 0x2c, 0x54]);
const V2_PREFIX = Buffer.from('QQMusic EncV2,Key:', 'ascii');

const QMC1_KEY_TABLE = Buffer.from([
  0xc3, 0x4a, 0xd6, 0xca, 0x90, 0x67, 0xf7, 0x52,
  0xd8, 0xa1, 0x66, 0x62, 0x9f, 0x5b, 0x09, 0x00,
  0xc3, 0x5e, 0x95, 0x23, 0x9f, 0x13, 0x11, 0x7e,
  0xd8, 0x92, 0x3f, 0xbc, 0x90, 0xbb, 0x74, 0x0e,
  0xc3, 0x47, 0x74, 0x3d, 0x90, 0xaa, 0x3f, 0x51,
  0xd8, 0xf4, 0x11, 0x84, 0x9f, 0xde, 0x95, 0x1d,
  0xc3, 0xc6, 0x09, 0xd5, 0x9f, 0xfa, 0x66, 0xf9,
  0xd8, 0xf0, 0xf7, 0xa0, 0x90, 0xa1, 0xd6, 0xf3,
]);

export function detectFormat(data) {
  if (!data || data.length === 0) return 'bin';
  if (data.length >= 4 && data.subarray(0, 4).equals(Buffer.from('fLaC', 'ascii'))) return 'flac';
  if (data.length >= 4 && data.subarray(0, 4).equals(Buffer.from('OggS', 'ascii'))) return 'ogg';
  if (data.length >= 8 && data.subarray(4, 8).equals(Buffer.from('ftyp', 'ascii'))) return 'm4a';
  if (data.length >= 3 && data.subarray(0, 3).equals(Buffer.from('ID3', 'ascii'))) return 'mp3';
  // ADTS AAC frame sync (layer bits are zero) must be checked before MP3.
  if (data.length >= 2 && data[0] === 0xff && (data[1] & 0xf6) === 0xf0) return 'aac';
  if (data.length >= 2 && data[0] === 0xff && (data[1] & 0xe0) === 0xe0) return 'mp3';
  if (
    data.length >= 12 &&
    data.subarray(0, 4).equals(Buffer.from('RIFF', 'ascii')) &&
    data.subarray(8, 12).equals(Buffer.from('WAVE', 'ascii'))
  ) return 'wav';
  if (
    data.length >= 8 &&
    data[0] === 0x30 && data[1] === 0x26 && data[2] === 0xb2 && data[3] === 0x75 &&
    data[4] === 0x8e && data[5] === 0x66 && data[6] === 0xcf && data[7] === 0x11
  ) return 'wma';
  if (data.length >= 4 && data.subarray(0, 4).equals(Buffer.from('MAC ', 'ascii'))) return 'ape';
  if (
    data.length >= 12 &&
    data.subarray(0, 4).equals(Buffer.from('FORM', 'ascii')) &&
    (data.subarray(8, 12).equals(Buffer.from('AIFF', 'ascii')) ||
      data.subarray(8, 12).equals(Buffer.from('AIFC', 'ascii')))
  ) return 'aiff';
  if (data.length >= 4 && data.subarray(0, 4).equals(Buffer.from('wvpk', 'ascii'))) return 'wv';
  return 'bin';
}

// ───────────────────────────── QMC1 ─────────────────────────────

function qmc1Mask(offset) {
  let index = (offset % 0x7fff) & 0x7f;
  if (index > 0x3f) index = (0x80 - index) & 0x3f;
  return QMC1_KEY_TABLE[index];
}

/** XOR-decrypt QMC1 data in place. The cipher is its own inverse. */
export function qmc1Decrypt(data) {
  for (let i = 0; i < data.length; i++) data[i] ^= qmc1Mask(i);
  return data;
}

// ───────────────────────────── QMC2 ─────────────────────────────

function decryptBlock(block, key) {
  let v0 = block.readUInt32BE(0);
  let v1 = block.readUInt32BE(4);
  const k0 = key.readUInt32BE(0);
  const k1 = key.readUInt32BE(4);
  const k2 = key.readUInt32BE(8);
  const k3 = key.readUInt32BE(12);
  let sum = 0xe3779b90;
  for (let round = 0; round < 16; round++) {
    const a1 = (((v0 << 4) >>> 0) + k2) >>> 0;
    const a2 = (v0 + sum) >>> 0;
    const a3 = ((v0 >>> 5) + k3) >>> 0;
    v1 = (v1 - ((a1 ^ a2 ^ a3) >>> 0)) >>> 0;
    const b1 = (((v1 << 4) >>> 0) + k0) >>> 0;
    const b2 = (v1 + sum) >>> 0;
    const b3 = ((v1 >>> 5) + k1) >>> 0;
    v0 = (v0 - ((b1 ^ b2 ^ b3) >>> 0)) >>> 0;
    sum = (sum - 0x9e3779b9) >>> 0;
  }
  const out = Buffer.alloc(8);
  out.writeUInt32BE(v0 >>> 0, 0);
  out.writeUInt32BE(v1 >>> 0, 4);
  return out;
}

/** Tencent TEA (big-endian, 16 rounds, CBC-style with salt). */
export function tencentTeaDec(data, key) {
  if (!Buffer.isBuffer(data)) data = Buffer.from(data);
  if (!Buffer.isBuffer(key) || key.length !== 16) throw new Error('TC-TEA key must be 16 bytes');
  if (data.length < 16 || data.length % 8 !== 0) throw new Error('TC-TEA 密文长度非法');
  let previous = Buffer.alloc(8);
  let current = Buffer.from(data.subarray(0, 8));
  let block = decryptBlock(current, key);
  const padding = block[0] & 7;
  const outLen = data.length - 10 - padding;
  if (outLen < 0) throw new Error('TC-TEA 填充非法');
  const output = Buffer.alloc(outLen);
  let outPos = 0;
  let input = 8;
  let pos = 1 + padding;
  const loadBlock = () => {
    if (input + 8 > data.length) throw new Error('TC-TEA 数据截断');
    previous = Buffer.from(current);
    current = Buffer.from(data.subarray(input, input + 8));
    for (let i = 0; i < 8; i++) block[i] ^= current[i];
    block = decryptBlock(block, key);
    input += 8;
    pos = 0;
  };
  for (let i = 0; i < 2; i++) {
    if (pos === 8) loadBlock();
    pos++;
  }
  while (outPos < outLen) {
    if (pos === 8) loadBlock();
    output[outPos++] = block[pos] ^ previous[pos];
    pos++;
  }
  let checked = 0;
  while (checked < 7) {
    if (pos === 8) loadBlock();
    if ((block[pos] ^ previous[pos]) !== 0) throw new Error('TC-TEA 尾部校验失败');
    pos++;
    checked++;
  }
  return output;
}

function base64Decode(text) {
  let value = String(text).trim().replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('ekey 不是有效的 base64');
  value += '='.repeat((4 - (value.length % 4)) % 4);
  return Buffer.from(value, 'base64');
}

/** ekey (base64) -> raw QMC2 stream key. */
export function deriveKey(ekeyBase64) {
  let decoded = base64Decode(ekeyBase64);
  if (decoded.length >= V2_PREFIX.length && decoded.subarray(0, V2_PREFIX.length).equals(V2_PREFIX)) {
    decoded = tencentTeaDec(decoded.subarray(V2_PREFIX.length), V2_KEY_1);
    decoded = tencentTeaDec(decoded, V2_KEY_2);
    const inner = decoded.toString('utf8').trim();
    decoded = base64Decode(inner);
  }
  if (decoded.length < 8) throw new Error('ekey 过短');
  if (decoded.length === 8) return decoded;
  const teaKey = Buffer.alloc(16);
  for (let i = 0; i < 8; i++) {
    teaKey[2 * i] = SIMPLE_KEY[i];
    teaKey[2 * i + 1] = decoded[i];
  }
  try {
    const body = tencentTeaDec(decoded.subarray(8), teaKey);
    return Buffer.concat([decoded.subarray(0, 8), body]);
  } catch {
    // GetEVkey may return an already-decoded raw key instead of an EncV1 key.
    return decoded;
  }
}

function mapDecrypt(data, key, offset = 0) {
  const size = key.length;
  for (let i = 0; i < data.length; i++) {
    let off = offset + i;
    if (off > 0x7fff) off %= 0x7fff;
    const index = (off * off + 71214) % size;
    const shift = ((index & 7) + 4) & 7;
    const value = ((key[index] << shift) | (key[index] >> shift)) & 0xff;
    data[i] ^= value;
  }
}

class Rc4 {
  constructor(key) {
    this.key = key;
    this.n = key.length;
    const box = new Uint8Array(this.n);
    for (let i = 0; i < this.n; i++) box[i] = i & 0xff;
    let j = 0;
    for (let i = 0; i < this.n; i++) {
      j = (j + box[i] + key[i % this.n]) % this.n;
      const tmp = box[i];
      box[i] = box[j];
      box[j] = tmp;
    }
    this.box = box;
    let hash = 1;
    for (let i = 0; i < this.n; i++) {
      const v = key[i] & 0xff;
      if (v === 0) continue;
      const next = Math.imul(hash, v) >>> 0;
      if (next === 0 || next <= hash) break;
      hash = next;
    }
    this.hash = hash;
  }

  skip(id) {
    const seed = this.key[id % this.n] & 0xff;
    if (seed === 0) return 0;
    return Math.floor((this.hash / ((id + 1) * seed)) * 100) % this.n;
  }

  cryptSegment(data, start, length, offset) {
    const box = new Uint8Array(this.box);
    const n = this.n;
    let j = 0;
    let k = 0;
    const skip = (offset % 5120) + this.skip(Math.floor(offset / 5120));
    for (let step = 0; step < skip + length; step++) {
      j = (j + 1) % n;
      k = (k + box[j]) % n;
      const tmp = box[j];
      box[j] = box[k];
      box[k] = tmp;
      if (step >= skip) data[start + step - skip] ^= box[(box[j] + box[k]) % n];
    }
  }

  decrypt(data, offset = 0) {
    let done = 0;
    while (done < data.length) {
      const at = offset + done;
      if (at < 128) {
        const count = Math.min(128 - at, data.length - done);
        for (let i = 0; i < count; i++) data[done + i] ^= this.key[this.skip(at + i)] & 0xff;
        done += count;
        continue;
      }
      const blockEnd = (Math.floor(at / 5120) + 1) * 5120;
      const count = Math.min(blockEnd - at, data.length - done);
      this.cryptSegment(data, done, count, at);
      done += count;
    }
  }
}

/** Decrypt a complete QMC2 audio buffer with the derived raw key. In-place. */
export function decryptQmc2(data, key) {
  if (key.length > 300) new Rc4(key).decrypt(data, 0);
  else mapDecrypt(data, key, 0);
  return data;
}

/** Convenience: ekey (base64) + audio ciphertext -> plaintext buffer. */
export function decryptQmc2WithEkey(data, ekey) {
  const key = deriveKey(ekey);
  decryptQmc2(data, key);
  return data;
}

// ─────────────────────── musicex / QTag / v1 footers ───────────────────────

function readTail(fd, size, length) {
  const count = Math.min(length, size);
  const buffer = Buffer.alloc(count);
  const position = size - count;
  const read = fs.readSync(fd, buffer, 0, count, position);
  if (read !== count) throw new Error('读取文件尾部失败');
  return { buffer, start: position };
}

function readAt(path, position, length) {
  const fd = fs.openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const read = fs.readSync(fd, buffer, 0, length, position);
    if (read !== length) throw new Error('读取文件失败');
    return buffer;
  } finally {
    fs.closeSync(fd);
  }
}

function readUtf16Field(data, offset, length) {
  const end = Math.min(offset + length, data.length);
  let text = '';
  for (let i = offset; i + 1 < end; i += 2) {
    const code = data.readUInt16LE(i);
    if (code === 0) break;
    text += String.fromCharCode(code);
  }
  return text;
}

function parseResourceFormat(filename) {
  const ext = String(filename).toLowerCase().split('.').pop();
  if (ext === 'mgg') return 'ogg';
  if (ext === 'mflac') return 'flac';
  if (ext === 'mmp4') return 'm4a';
  return null;
}

/**
 * Read the footer of a QQ Music encrypted file.
 * Returns one of:
 *   { kind:'musicex', audioLength, mid, filename, footerSize, version }
 *   { kind:'qtag', audioLength, ekey, songId, metaSize }
 *   { kind:'v1', audioLength, ekey, keySize }
 *   { kind:'unknown' }
 */
export function inspectFooter(filePath) {
  const stat = fs.statSync(filePath);
  const size = stat.size;
  if (size < 16) return { kind: 'unknown', size };
  const fd = fs.openSync(filePath, 'r');
  try {
    const { buffer: tail } = readTail(fd, size, 16);
    // musicex: [u32 LE footerSize][u32 LE version][\"musicex\\0\"]
    if (tail.subarray(8, 16).equals(Buffer.from('musicex\0', 'ascii'))) {
      const footerSize = tail.readUInt32LE(0);
      const version = tail.readUInt32LE(4);
      if (version !== 1 || footerSize < 192 || footerSize > size) return { kind: 'unknown', size };
      const footer = readAt(filePath, size - footerSize, footerSize);
      const mid = readUtf16Field(footer, 0x0c, 60);
      const filename = readUtf16Field(footer, 0x48, 68);
      if (!mid || !filename) return { kind: 'unknown', size };
      return {
        kind: 'musicex',
        audioLength: size - footerSize,
        mid,
        filename,
        footerSize,
        version,
      };
    }
    // QTag: ... meta [u32 BE metaSize][\"QTag\"]; meta is \"ekey,songid,...\".
    if (tail.subarray(12, 16).equals(Buffer.from('QTag', 'ascii'))) {
      const metaSize = tail.readUInt32BE(8);
      if (metaSize > 0 && metaSize <= size - 8 && metaSize <= 16 * 1024 * 1024) {
        const meta = readAt(filePath, size - 8 - metaSize, metaSize);
        const text = meta.toString('utf8');
        const first = text.indexOf(',');
        const second = first >= 0 ? text.indexOf(',', first + 1) : -1;
        if (first > 0 && second > first) {
          return {
            kind: 'qtag',
            audioLength: size - 8 - metaSize,
            ekey: text.slice(0, first),
            songId: text.slice(first + 1, second),
            metaSize,
          };
        }
      }
      return { kind: 'unknown', size };
    }
    // QMC2 v1: [audio][raw key bytes][u32 LE keySize].
    const keySize = tail.readUInt32LE(12);
    if (keySize > 0 && keySize <= 1024 && size > keySize + 4) {
      const key = readAt(filePath, size - 4 - keySize, keySize);
      return {
        kind: 'v1',
        audioLength: size - 4 - keySize,
        ekey: key.toString('base64'),
        keySize,
      };
    }
    return { kind: 'unknown', size };
  } finally {
    fs.closeSync(fd);
  }
}

/** Classify a file and return everything needed to decrypt it. */
export function inspectEncryptedInput(filePath) {
  const name = filePath.split(/[\\/]/).pop() || filePath;
  const lowerName = name.toLowerCase();
  const ext = lowerName.split('.').pop() || '';
  const size = fs.statSync(filePath).size;
  const head = readAt(filePath, 0, Math.min(16, size));

  // Magic-first detection also catches multi-dot names such as .kgm.flac.
  if (isNcmMagic(head)) return { type: 'ncm', extension: ext };
  if (isKgmMagic(head)) return { type: 'kgm', extension: ext };
  if (isKwmMagic(head)) return { type: 'kwm', variant: 'magic', extension: ext };
  if (isJooxMagic(head)) return { type: 'joox', extension: 'ofl_en' };
  if (isXiamiMagic(head)) return { type: 'xiami', extension: 'xm' };

  const plainFormat = detectFormat(head);
  const inQmc1 = Object.hasOwn(QMC1_FORMATS, ext);
  const inQmc2 = Object.hasOwn(QMC2_FORMATS, ext);

  if (inQmc1 || inQmc2) {
    const footer = inspectFooter(filePath);
    if (footer.kind === 'musicex') {
      // A musicex footer always uses QMC2, regardless of the outer extension.
      return {
        type: 'qmc2',
        variant: 'musicex',
        extension: ext,
        audioLength: footer.audioLength,
        footer,
        expectedFormat: parseResourceFormat(footer.filename) || QMC2_FORMATS[ext] || null,
      };
    }
    if (inQmc1) {
      // qmc-decoder strips the QMC2-v1 footer from QMC1 files as well.
      return {
        type: 'qmc1',
        extension: ext,
        audioLength: footer.kind === 'v1' ? footer.audioLength : size,
        footer,
        expectedFormat: QMC1_FORMATS[ext],
      };
    }
    if (footer.kind === 'qtag' || footer.kind === 'v1') {
      return {
        type: 'qmc2',
        variant: footer.kind,
        extension: ext,
        audioLength: footer.audioLength,
        footer,
        ekey: footer.ekey,
        expectedFormat: QMC2_FORMATS[ext] || null,
      };
    }
    const strongPlain = plainFormat === 'mp3'
      ? head.subarray(0, 3).equals(Buffer.from('ID3', 'ascii'))
      : plainFormat !== 'bin';
    if (strongPlain) {
      // Extension looks encrypted, but the content is already plain audio.
      return { type: 'plain', format: plainFormat };
    }
    return { type: 'unsupported-encrypted', extension: ext, detectedFooter: footer.kind };
  }

  if (ext === 'kwm') {
    // Legacy KWM has no magic; decryptKwm recovers the key from the body.
    return { type: 'kwm', variant: 'legacy', extension: ext };
  }
  if (ext === 'ncm') {
    return { type: 'unsupported-encrypted', extension: ext, detectedFooter: 'unknown', note: 'NCM magic missing' };
  }
  if (ext === 'uc') return { type: 'uc', extension: ext };
  if (ext === 'x2m' || ext === 'x3m') return { type: ext, extension: ext };
  if (ext === 'mg3d') return { type: 'mg3d', extension: ext };
  if (ext === 'xm') {
    return { type: 'unsupported-encrypted', extension: ext, detectedFooter: 'unknown', note: 'Xiami magic missing' };
  }
  if (lowerName.endsWith('.ofl_en')) {
    return { type: 'unsupported-encrypted', extension: 'ofl_en', detectedFooter: 'unknown', note: 'JOOX magic missing' };
  }
  if (
    ext === 'kgm' || ext === 'kgma' || ext === 'vpr' || ext === 'kgg' ||
    lowerName.endsWith('.kgm.flac') || lowerName.endsWith('.vpr.flac') || lowerName.endsWith('.kgg.flac')
  ) {
    return { type: 'unsupported-encrypted', extension: ext, detectedFooter: 'unknown', note: 'KGM magic missing' };
  }
  if (plainFormat !== 'bin') return { type: 'plain', format: plainFormat };
  return { type: 'unsupported', extension: ext };
}
