/**
 * Pure-TypeScript NIST SHA-256 and AES-256-GCM implementation used ONLY as a fallback
 * when `globalThis.crypto.subtle` is unavailable (e.g., Android Chrome over LAN HTTP `192.168.x.x`).
 * Byte-for-byte interoperable with Web Crypto `AES-GCM` (12-byte IV, AAD, 128-bit tag).
 */

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256BytesFallback(data: Uint8Array): Uint8Array {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = data.length * 8;
  const padLen = ((data.length + 9 + 63) & ~63);
  const padded = new Uint8Array(padLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(padLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  for (let offset = 0; offset < padLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, h[i], false);
  return out;
}

// AES-256 S-Box & Rcon
const SBOX = new Uint8Array([
  0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
  0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
  0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
  0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
  0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
  0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
  0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
  0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
  0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
  0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
  0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
  0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
  0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
  0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
  0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
  0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16,
]);

const RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40];

function xtime(a: number): number {
  return ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff;
}

function expandAes256Key(key: Uint8Array): Uint8Array {
  const rk = new Uint8Array(240); // 15 round keys * 16 bytes
  rk.set(key);
  let bytesGenerated = 32;
  let rconIdx = 0;
  const temp = new Uint8Array(4);
  while (bytesGenerated < 240) {
    for (let i = 0; i < 4; i++) temp[i] = rk[bytesGenerated - 4 + i];
    if (bytesGenerated % 32 === 0) {
      const t = temp[0];
      temp[0] = SBOX[temp[1]] ^ RCON[rconIdx++];
      temp[1] = SBOX[temp[2]];
      temp[2] = SBOX[temp[3]];
      temp[3] = SBOX[t];
    } else if (bytesGenerated % 32 === 16) {
      for (let i = 0; i < 4; i++) temp[i] = SBOX[temp[i]];
    }
    for (let i = 0; i < 4; i++) {
      rk[bytesGenerated] = rk[bytesGenerated - 32] ^ temp[i];
      bytesGenerated++;
    }
  }
  return rk;
}

function aes256EncryptBlock(input: Uint8Array, rk: Uint8Array): Uint8Array {
  const s = new Uint8Array(input);
  const addRoundKey = (round: number) => {
    const off = round * 16;
    for (let i = 0; i < 16; i++) s[i] ^= rk[off + i];
  };
  addRoundKey(0);
  for (let round = 1; round <= 14; round++) {
    for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]];
    // ShiftRows (column-major)
    let t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
    t = s[2]; s[2] = s[10]; s[10] = t;
    t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;

    if (round < 14) {
      for (let c = 0; c < 4; c++) {
        const i = c * 4;
        const a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
        const tmp = a0 ^ a1 ^ a2 ^ a3;
        s[i] ^= tmp ^ xtime(a0 ^ a1);
        s[i + 1] ^= tmp ^ xtime(a1 ^ a2);
        s[i + 2] ^= tmp ^ xtime(a2 ^ a3);
        s[i + 3] ^= tmp ^ xtime(a3 ^ a0);
      }
    }
    addRoundKey(round);
  }
  return s;
}

function gfMul128(x: Uint8Array, y: Uint8Array): Uint8Array {
  const z = new Uint8Array(16);
  const v = new Uint8Array(y);
  for (let i = 0; i < 128; i++) {
    if ((x[i >> 3] & (0x80 >> (i & 7))) !== 0) {
      for (let j = 0; j < 16; j++) z[j] ^= v[j];
    }
    const lsb = v[15] & 1;
    for (let j = 15; j > 0; j--) {
      v[j] = (v[j] >>> 1) | ((v[j - 1] & 1) << 7);
    }
    v[0] >>>= 1;
    if (lsb) v[0] ^= 0xe1;
  }
  return z;
}

function ghash(h: Uint8Array, aad: Uint8Array, ciphertext: Uint8Array): Uint8Array {
  let y: Uint8Array = new Uint8Array(16);
  const processBlocks = (data: Uint8Array) => {
    for (let off = 0; off < data.length; off += 16) {
      const blk = new Uint8Array(16);
      blk.set(data.subarray(off, Math.min(off + 16, data.length)));
      for (let i = 0; i < 16; i++) y[i] ^= blk[i];
      y = gfMul128(y, h);
    }
  };
  processBlocks(aad);
  processBlocks(ciphertext);
  const lenBlk = new Uint8Array(16);
  const view = new DataView(lenBlk.buffer);
  view.setUint32(4, aad.length * 8, false);
  view.setUint32(12, ciphertext.length * 8, false);
  for (let i = 0; i < 16; i++) y[i] ^= lenBlk[i];
  return gfMul128(y, h);
}

function gctr(rk: Uint8Array, icb: Uint8Array, input: Uint8Array): Uint8Array {
  const out = new Uint8Array(input.length);
  const cb = new Uint8Array(icb);
  for (let off = 0; off < input.length; off += 16) {
    const keystream = aes256EncryptBlock(cb, rk);
    const len = Math.min(16, input.length - off);
    for (let i = 0; i < len; i++) {
      out[off + i] = input[off + i] ^ keystream[i];
    }
    for (let i = 15; i >= 12; i--) {
      cb[i] = (cb[i] + 1) & 0xff;
      if (cb[i] !== 0) break;
    }
  }
  return out;
}

export function aes256GcmEncryptFallback(
  keyBytes: Uint8Array,
  iv: Uint8Array,
  aad: Uint8Array,
  plaintext: Uint8Array
): Uint8Array {
  const rk = expandAes256Key(keyBytes);
  const h = aes256EncryptBlock(new Uint8Array(16), rk);
  const j0 = new Uint8Array(16);
  j0.set(iv.subarray(0, 12));
  j0[15] = 1;

  const icb = new Uint8Array(j0);
  icb[15] = 2;
  const ciphertext = gctr(rk, icb, plaintext);
  const s = ghash(h, aad, ciphertext);
  const eJ0 = aes256EncryptBlock(j0, rk);
  const tag = new Uint8Array(16);
  for (let i = 0; i < 16; i++) tag[i] = s[i] ^ eJ0[i];

  const out = new Uint8Array(ciphertext.length + 16);
  out.set(ciphertext, 0);
  out.set(tag, ciphertext.length);
  return out;
}

export function aes256GcmDecryptFallback(
  keyBytes: Uint8Array,
  iv: Uint8Array,
  aad: Uint8Array,
  ciphertextWithTag: Uint8Array
): Uint8Array {
  if (ciphertextWithTag.length < 16) {
    throw new Error('Ciphertext too short for GCM authentication tag.');
  }
  const ciphertext = ciphertextWithTag.subarray(0, ciphertextWithTag.length - 16);
  const tag = ciphertextWithTag.subarray(ciphertextWithTag.length - 16);

  const rk = expandAes256Key(keyBytes);
  const h = aes256EncryptBlock(new Uint8Array(16), rk);
  const j0 = new Uint8Array(16);
  j0.set(iv.subarray(0, 12));
  j0[15] = 1;

  const s = ghash(h, aad, ciphertext);
  const eJ0 = aes256EncryptBlock(j0, rk);
  let diff = 0;
  for (let i = 0; i < 16; i++) {
    diff |= tag[i] ^ (s[i] ^ eJ0[i]);
  }
  if (diff !== 0) {
    throw new Error('GCM authentication tag mismatch.');
  }

  const icb = new Uint8Array(j0);
  icb[15] = 2;
  return gctr(rk, icb, ciphertext);
}

function hmacSha256Fallback(key: Uint8Array, msg: Uint8Array): Uint8Array {
  const k = key.length > 64 ? sha256BytesFallback(key) : key;
  const iPad = new Uint8Array(64).fill(0x36);
  const oPad = new Uint8Array(64).fill(0x5c);
  for (let i = 0; i < k.length; i++) {
    iPad[i] ^= k[i];
    oPad[i] ^= k[i];
  }
  const inner = new Uint8Array(64 + msg.length);
  inner.set(iPad, 0);
  inner.set(msg, 64);
  const innerHash = sha256BytesFallback(inner);

  const outer = new Uint8Array(64 + 32);
  outer.set(oPad, 0);
  outer.set(innerHash, 64);
  return sha256BytesFallback(outer);
}

export function pbkdf2Sha256Fallback(
  passwordBytes: Uint8Array,
  salt: Uint8Array,
  iterations: number,
  keyLenBytes: number = 32
): Uint8Array {
  const out = new Uint8Array(keyLenBytes);
  let blockIndex = 1;
  let offset = 0;
  while (offset < keyLenBytes) {
    const saltAndIdx = new Uint8Array(salt.length + 4);
    saltAndIdx.set(salt, 0);
    new DataView(saltAndIdx.buffer).setUint32(salt.length, blockIndex, false);
    let u = hmacSha256Fallback(passwordBytes, saltAndIdx);
    const t = new Uint8Array(u);
    for (let c = 1; c < iterations; c++) {
      u = hmacSha256Fallback(passwordBytes, u);
      for (let j = 0; j < 32; j++) t[j] ^= u[j];
    }
    const take = Math.min(32, keyLenBytes - offset);
    out.set(t.subarray(0, take), offset);
    offset += take;
    blockIndex++;
  }
  return out;
}
