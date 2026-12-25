// Pure-Node Seamless Tileable Procedural Texture & PBR Map Baker
// Generates mathematically periodic Height, Normal (Sobel), Roughness, and AO maps as RGBA PNGs.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { encodePNG } from "./png-encoder.mjs";

export const NOISE_TYPES = ["fbm", "worley", "ridged", "marble", "lava"];
export const MAP_TYPES = ["height", "normal", "roughness", "ao"];

// Deterministic PRNG (Mulberry32)
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildPermutation(seed) {
  const rng = mulberry32(seed);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  return perm;
}

// 16 unit-length 2D gradients for isotropic Perlin noise
const GRADS = Array.from({ length: 16 }, (_, i) => {
  const angle = (i / 16) * Math.PI * 2;
  return [Math.cos(angle), Math.sin(angle)];
});

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function wrapInt(n, period) {
  const m = n % period;
  return m < 0 ? m + period : m;
}

function hash2D(ix, iy, perm) {
  return perm[(perm[ix & 255] + (iy & 255)) & 255];
}

/**
 * Seamless periodic 2D gradient Perlin noise in [-1, 1].
 * Guaranteed f(u + 1, v) === f(u, v) and f(u, v + 1) === f(u, v) for any integer period >= 1.
 */
export function perlin2DPeriodic(u, v, period, perm) {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;

  const ix0 = wrapInt(x0, period);
  const iy0 = wrapInt(y0, period);
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;

  const g00 = GRADS[hash2D(ix0, iy0, perm) & 15];
  const g10 = GRADS[hash2D(ix1, iy0, perm) & 15];
  const g01 = GRADS[hash2D(ix0, iy1, perm) & 15];
  const g11 = GRADS[hash2D(ix1, iy1, perm) & 15];

  const d00 = g00[0] * fx + g00[1] * fy;
  const d10 = g10[0] * (fx - 1) + g10[1] * fy;
  const d01 = g01[0] * fx + g01[1] * (fy - 1);
  const d11 = g11[0] * (fx - 1) + g11[1] * (fy - 1);

  const sx = fade(fx);
  const sy = fade(fy);
  const nx0 = lerp(d00, d10, sx);
  const nx1 = lerp(d01, d11, sx);
  return lerp(nx0, nx1, sy);
}

/**
 * Seamless periodic 2D FBM in [0, 1].
 */
export function fbmPeriodic(u, v, basePeriod, octaves, perm, gain = 0.5) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let period = Math.max(1, Math.round(basePeriod));

  for (let o = 0; o < octaves; o++) {
    sum += (perlin2DPeriodic(u, v, period, perm) * 0.5 + 0.5) * amp;
    norm += amp;
    amp *= gain;
    period *= 2;
  }
  return sum / norm;
}

/**
 * Seamless periodic 2D Ridged Multifractal in [0, 1].
 */
export function ridgedPeriodic(u, v, basePeriod, octaves, perm, gain = 0.5) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let weight = 1;
  let period = Math.max(1, Math.round(basePeriod));

  for (let o = 0; o < octaves; o++) {
    let n = 1 - Math.abs(perlin2DPeriodic(u, v, period, perm));
    n = n * n * weight;
    weight = Math.max(0, Math.min(1, n * 1.8));
    sum += n * amp;
    norm += amp;
    amp *= gain;
    period *= 2;
  }
  return Math.max(0, Math.min(1, sum / norm));
}

/**
 * Seamless periodic 2D Worley (Voronoi cellular) noise.
 * Returns { f1, f2, edge } all normalized into [0, 1].
 */
export function worleyPeriodic(u, v, period, perm) {
  const p = Math.max(2, Math.round(period));
  const x = u * p;
  const y = v * p;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const fx = x - cx;
  const fy = y - cy;

  let d1 = 1e9;
  let d2 = 1e9;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const gx = wrapInt(cx + dx, p);
      const gy = wrapInt(cy + dy, p);
      const h1 = hash2D(gx, gy, perm);
      const h2 = hash2D(gx + 37, gy + 91, perm);
      const px = dx + (h1 / 255) * 0.85 + 0.075;
      const py = dy + (h2 / 255) * 0.85 + 0.075;
      const dist = Math.hypot(px - fx, py - fy);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }

  return {
    f1: Math.min(1, d1),
    f2: Math.min(1, d2),
    edge: Math.min(1, Math.max(0, d2 - d1))
  };
}

/**
 * Evaluate a seamless procedural height sample at UV (u, v) in [0, 1).
 */
export function sampleHeight(type, u, v, { scale = 4, octaves = 5, perm }) {
  const p = Math.max(2, Math.round(scale));
  switch (type) {
    case "fbm":
      return fbmPeriodic(u, v, p, octaves, perm);
    case "worley": {
      const w1 = worleyPeriodic(u, v, p, perm);
      const w2 = worleyPeriodic(u, v, p * 2, perm);
      return Math.max(0, Math.min(1, (1 - w1.f1) * 0.72 + (1 - w2.f1) * 0.28));
    }
    case "ridged":
      return ridgedPeriodic(u, v, p, octaves, perm);
    case "marble": {
      const warp = fbmPeriodic(u, v, p, octaves, perm);
      const veins = Math.sin((u * p + warp * 2.2) * Math.PI * 2) * 0.5 + 0.5;
      const detail = fbmPeriodic(u, v, p * 2, Math.max(2, octaves - 1), perm);
      return Math.max(0, Math.min(1, veins * 0.75 + detail * 0.25));
    }
    case "lava": {
      const w = worleyPeriodic(u, v, p, perm);
      const cracks = Math.pow(Math.max(0, 1 - w.edge * 4.5), 2.2);
      const crust = ridgedPeriodic(u, v, p * 2, Math.max(3, octaves - 1), perm);
      // Cracks are deep valleys (low height), crust plates are raised
      return Math.max(0, Math.min(1, crust * (1 - cracks * 0.85)));
    }
    default:
      throw new Error(`Unknown noise type '${type}'. Expected one of: ${NOISE_TYPES.join(", ")}`);
  }
}

/**
 * Generate normalized Float32Array heightfield of size x size in [0, 1].
 */
export function generateHeightField({ type = "fbm", size = 256, seed = 42, scale = 4, octaves = 5 } = {}) {
  if (!NOISE_TYPES.includes(type)) {
    throw new Error(`Unknown noise type '${type}'. Expected one of: ${NOISE_TYPES.join(", ")}`);
  }
  if (!Number.isInteger(size) || size < 8 || size > 2048) {
    throw new Error(`Invalid size '${size}'. Must be an integer between 8 and 2048.`);
  }

  const perm = buildPermutation(seed);
  const field = new Float32Array(size * size);
  let min = Infinity;
  let max = -Infinity;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const h = sampleHeight(type, u, v, { scale, octaves, perm });
      field[row + x] = h;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }

  // Normalize full contrast range [0, 1] while preserving periodicity
  const range = max - min || 1;
  for (let i = 0; i < field.length; i++) {
    field[i] = (field[i] - min) / range;
  }

  return field;
}

/**
 * Encode grayscale Float32Array [0, 1] to RGBA Uint8Array.
 */
export function heightFieldToRGBA(field, size) {
  const rgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < field.length; i++) {
    const v = Math.max(0, Math.min(255, Math.round(field[i] * 255)));
    const o = i * 4;
    rgba[o] = v;
    rgba[o + 1] = v;
    rgba[o + 2] = v;
    rgba[o + 3] = 255;
  }
  return rgba;
}

/**
 * Derive seamlessly tileable Tangent-Space Normal Map using a wrapping 3x3 Sobel filter.
 */
export function deriveNormalMapRGBA(field, size, strength = 2.5) {
  const rgba = new Uint8Array(size * size * 4);
  const at = (x, y) => field[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1);
      const t  = at(x,     y - 1);
      const tr = at(x + 1, y - 1);
      const l  = at(x - 1, y);
      const r  = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const b  = at(x,     y + 1);
      const br = at(x + 1, y + 1);

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const o = (y * size + x) * 4;
      rgba[o]     = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
      rgba[o + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
      rgba[o + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
      rgba[o + 3] = 255;
    }
  }
  return rgba;
}

/**
 * Derive seamlessly tileable Roughness Map from height & local slope.
 */
export function deriveRoughnessMapRGBA(field, size) {
  const rgba = new Uint8Array(size * size * 4);
  const at = (x, y) => field[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const h = at(x, y);
      const dx = at(x + 1, y) - at(x - 1, y);
      const dy = at(x, y + 1) - at(x, y - 1);
      const slope = Math.min(1, Math.hypot(dx, dy) * 3.0);
      // Valleys and steep crevices are rougher; smooth high surfaces are glossier
      const rough = Math.max(0.15, Math.min(0.95, 0.25 + (1 - h) * 0.45 + slope * 0.3));
      const v = Math.round(rough * 255);
      const o = (y * size + x) * 4;
      rgba[o] = v;
      rgba[o + 1] = v;
      rgba[o + 2] = v;
      rgba[o + 3] = 255;
    }
  }
  return rgba;
}

/**
 * Derive seamlessly tileable Ambient Occlusion Map via 8-direction wrapping horizon sampling.
 */
export function deriveAOMapRGBA(field, size, radius = 6) {
  const rgba = new Uint8Array(size * size * 4);
  const at = (x, y) => field[((y + size) % size) * size + ((x + size) % size)];
  const dirs = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [1, 1], [-1, 1], [1, -1], [-1, -1]
  ];
  const steps = [1, Math.max(2, Math.round(radius * 0.5)), Math.max(3, radius)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const center = at(x, y);
      let occlusion = 0;
      let samples = 0;
      for (const [dx, dy] of dirs) {
        for (const r of steps) {
          const nh = at(x + dx * r, y + dy * r);
          const diff = nh - center;
          if (diff > 0) {
            occlusion += Math.min(1, diff * 2.4) / (1 + r * 0.15);
          }
          samples++;
        }
      }
      const ao = Math.max(0.1, Math.min(1.0, 1.0 - (occlusion / samples) * 3.2));
      const v = Math.round(ao * 255);
      const o = (y * size + x) * 4;
      rgba[o] = v;
      rgba[o + 1] = v;
      rgba[o + 2] = v;
      rgba[o + 3] = 255;
    }
  }
  return rgba;
}

/**
 * Quantitatively measure tileability across left/right and top/bottom seams vs interior step delta.
 */
export function measureSeamContinuity(field, size) {
  let lrSum = 0;
  let tbSum = 0;
  let interiorSum = 0;
  let interiorCount = 0;

  for (let y = 0; y < size; y++) {
    lrSum += Math.abs(field[y * size] - field[y * size + (size - 1)]);
  }
  for (let x = 0; x < size; x++) {
    tbSum += Math.abs(field[x] - field[(size - 1) * size + x]);
  }
  for (let y = 0; y < size; y++) {
    for (let x = 1; x < size; x++) {
      interiorSum += Math.abs(field[y * size + x] - field[y * size + x - 1]);
      interiorCount++;
    }
  }

  const leftRightMeanDelta = lrSum / size;
  const topBottomMeanDelta = tbSum / size;
  const interiorMeanDelta = interiorSum / interiorCount;

  return {
    leftRightMeanDelta,
    topBottomMeanDelta,
    interiorMeanDelta,
    // Seam ratio near 1.0 means seam edge is indistinguishable from interior pixel steps
    seamRatio: Math.max(leftRightMeanDelta, topBottomMeanDelta) / (interiorMeanDelta || 1e-6)
  };
}

/**
 * Bake a full procedural texture set (requested PBR maps encoded as PNGs).
 */
export function bakeTextureSet({
  type = "fbm",
  size = 256,
  seed = 42,
  scale = 4,
  octaves = 5,
  normalStrength = 2.5,
  maps = ["height", "normal", "roughness", "ao"]
} = {}) {
  for (const m of maps) {
    if (!MAP_TYPES.includes(m)) {
      throw new Error(`Unknown map '${m}'. Expected subset of: ${MAP_TYPES.join(", ")}`);
    }
  }

  const heightField = generateHeightField({ type, size, seed, scale, octaves });
  const continuity = measureSeamContinuity(heightField, size);
  const outputMaps = {};

  for (const mapName of maps) {
    let rgba;
    if (mapName === "height") rgba = heightFieldToRGBA(heightField, size);
    else if (mapName === "normal") rgba = deriveNormalMapRGBA(heightField, size, normalStrength);
    else if (mapName === "roughness") rgba = deriveRoughnessMapRGBA(heightField, size);
    else if (mapName === "ao") rgba = deriveAOMapRGBA(heightField, size);

    outputMaps[mapName] = {
      rgba,
      png: encodePNG(size, size, rgba)
    };
  }

  return {
    width: size,
    height: size,
    meta: { type, size, seed, scale, octaves, normalStrength, continuity },
    heightField,
    maps: outputMaps
  };
}

/**
 * Write baked PNG maps to disk.
 */
export async function writeTextureSet(baked, outDir) {
  await mkdir(outDir, { recursive: true });
  const written = [];
  for (const [mapName, data] of Object.entries(baked.maps)) {
    const filename = `${baked.meta.type}_s${baked.meta.seed}_${baked.width}x${baked.height}_${mapName}.png`;
    const filePath = join(outDir, filename);
    await writeFile(filePath, data.png);
    written.push({ map: mapName, path: filePath, bytes: data.png.length });
  }
  return written;
}
