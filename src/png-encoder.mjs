// Pure-Node 8-bit RGBA PNG Encoder & Verifier
// Uses only node:zlib — zero external dependencies.

import { deflateSync, inflateSync } from "node:zlib";

export const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

// Precompute IEEE 802.3 CRC32 lookup table
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function writeU32BE(buf, offset, value) {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

function readU32BE(buf, offset) {
  return (
    ((buf[offset] << 24) >>> 0) +
    (buf[offset + 1] << 16) +
    (buf[offset + 2] << 8) +
    buf[offset + 3]
  ) >>> 0;
}

function makeChunk(type, data) {
  if (type.length !== 4) throw new Error(`Invalid PNG chunk type: ${type}`);
  const chunk = new Uint8Array(12 + data.length);
  writeU32BE(chunk, 0, data.length);
  for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  writeU32BE(chunk, 8 + data.length, crc);
  return chunk;
}

/**
 * Encode raw 8-bit RGBA pixels into a spec-compliant PNG Uint8Array.
 * @param {number} width
 * @param {number} height
 * @param {Uint8Array} rgba - length must equal width * height * 4
 * @returns {Uint8Array}
 */
export function encodePNG(width, height, rgba) {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error(`Invalid PNG dimensions: ${width}x${height}`);
  }
  const expected = width * height * 4;
  if (!(rgba instanceof Uint8Array) || rgba.length !== expected) {
    throw new Error(`Expected Uint8Array of length ${expected}, got ${rgba?.length}`);
  }

  // Build IHDR (13 bytes)
  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 8; // bit depth: 8
  ihdr[9] = 6; // color type: 6 (RGBA)
  ihdr[10] = 0; // compression: deflate
  ihdr[11] = 0; // filter: adaptive
  ihdr[12] = 0; // interlace: none

  // Build raw scanlines with Sub filter (1) on rows for better compression
  const stride = width * 4;
  const raw = new Uint8Array(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    const rowOut = y * (1 + stride);
    const rowIn = y * stride;
    raw[rowOut] = 1; // Filter type 1: Sub
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? rgba[rowIn + x - 4] : 0;
      raw[rowOut + 1 + x] = (rgba[rowIn + x] - left) & 0xff;
    }
  }

  const compressed = deflateSync(raw, { level: 6 });

  const ihdrChunk = makeChunk("IHDR", ihdr);
  const idatChunk = makeChunk("IDAT", compressed);
  const iendChunk = makeChunk("IEND", new Uint8Array(0));

  const out = new Uint8Array(
    PNG_SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length
  );
  let pos = 0;
  out.set(PNG_SIGNATURE, pos); pos += PNG_SIGNATURE.length;
  out.set(ihdrChunk, pos); pos += ihdrChunk.length;
  out.set(idatChunk, pos); pos += idatChunk.length;
  out.set(iendChunk, pos);

  return out;
}

/**
 * Verify a PNG buffer: checks magic signature, chunk CRCs, IHDR metadata, and IDAT decompression.
 */
export function verifyPNG(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.length < 33) return { valid: false, error: "Buffer too short" };
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return { valid: false, error: "Invalid PNG magic bytes" };
  }

  let pos = 8;
  const chunks = [];
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatParts = [];

  while (pos + 12 <= bytes.length) {
    const length = readU32BE(bytes, pos);
    if (pos + 12 + length > bytes.length) {
      return { valid: false, error: "Truncated PNG chunk" };
    }
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    const data = bytes.subarray(pos + 8, pos + 8 + length);
    const storedCrc = readU32BE(bytes, pos + 8 + length);
    const calcCrc = crc32(bytes.subarray(pos + 4, pos + 8 + length));
    if (storedCrc !== calcCrc) {
      return { valid: false, error: `CRC mismatch in chunk ${type}` };
    }
    chunks.push({ type, length, crc: storedCrc });

    if (type === "IHDR") {
      width = readU32BE(data, 0);
      height = readU32BE(data, 4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") {
      idatParts.push(data);
    } else if (type === "IEND") {
      break;
    }
    pos += 12 + length;
  }

  const chunkTypes = chunks.map((c) => c.type);
  if (chunkTypes[0] !== "IHDR" || chunkTypes[chunkTypes.length - 1] !== "IEND") {
    return { valid: false, error: "Missing IHDR or IEND chunk" };
  }

  // Decompress IDAT to verify zlib stream & scanline count
  const totalIdat = idatParts.reduce((s, p) => s + p.length, 0);
  const idatBuf = new Uint8Array(totalIdat);
  let p = 0;
  for (const part of idatParts) {
    idatBuf.set(part, p);
    p += part.length;
  }
  const inflated = inflateSync(idatBuf);
  const expectedRaw = height * (1 + width * 4);
  if (inflated.length !== expectedRaw) {
    return { valid: false, error: `Inflated length ${inflated.length} != expected ${expectedRaw}` };
  }

  return { valid: true, width, height, bitDepth, colorType, chunks };
}
