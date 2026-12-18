/** Container magic values for supported encrypted music formats. */

export const NCM_MAGIC = Buffer.from('CTENFDAM', 'ascii');

export const KGM_MAGIC = Buffer.from([
  0x7c, 0xd5, 0x32, 0xeb, 0x86, 0x02, 0x7f, 0x4b,
  0xa8, 0xaf, 0xa6, 0x8e, 0x0f, 0xff, 0x99, 0x14,
]);
export const VPR_MAGIC = Buffer.from([
  0x05, 0x28, 0xbc, 0x96, 0xe9, 0xe4, 0x5a, 0x43,
  0x91, 0xaa, 0xbd, 0xd0, 0x7a, 0xf5, 0x36, 0x31,
]);

export const KWM_MAGIC_BASE = Buffer.from('yeelion-kuwo', 'ascii');
export const KWM_MAGIC_1 = Buffer.from('yeelion-kuwo-tme', 'ascii');
export const KWM_MAGIC_2 = Buffer.concat([KWM_MAGIC_BASE, Buffer.alloc(4)]);

export const JOOX_MAGIC = Buffer.from('E!04', 'ascii');
export const XIAMI_MAGIC = Buffer.from('ifmt', 'ascii');
export const XIAMI_PADDING = Buffer.from([0xfe, 0xfe, 0xfe, 0xfe]);

export function isNcmMagic(head) {
  return Buffer.isBuffer(head) && head.length >= 8 && head.subarray(0, 8).equals(NCM_MAGIC);
}

export function isKgmMagic(head) {
  return Buffer.isBuffer(head) && head.length >= 16 &&
    (head.subarray(0, 16).equals(KGM_MAGIC) || head.subarray(0, 16).equals(VPR_MAGIC));
}

export function isKwmMagic(head) {
  return Buffer.isBuffer(head) && head.length >= KWM_MAGIC_BASE.length &&
    head.subarray(0, KWM_MAGIC_BASE.length).equals(KWM_MAGIC_BASE);
}

export function isJooxMagic(head) {
  return Buffer.isBuffer(head) && head.length >= 4 && head.subarray(0, 4).equals(JOOX_MAGIC);
}

export function isXiamiMagic(head) {
  return Buffer.isBuffer(head) && head.length >= 16 &&
    head.subarray(0, 4).equals(XIAMI_MAGIC) && head.subarray(8, 12).equals(XIAMI_PADDING);
}
