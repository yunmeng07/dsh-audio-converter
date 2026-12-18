/** NetEase Cloud Music PC cache (.uc): every byte is XORed with 0xA3. */

const UC_XOR_KEY = 0xa3;

export function decryptUc(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) throw new Error('UC 缓存文件过短');
  const out = Buffer.allocUnsafe(buffer.length);
  for (let i = 0; i < buffer.length; i++) out[i] = buffer[i] ^ UC_XOR_KEY;
  return out;
}
