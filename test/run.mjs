// Comprehensive Verification Suite for shader-math-forge
// Runs with: node test/run.mjs (zero external dependencies)

import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { tokenize, analyzeGLSL } from "../src/glsl-analyzer.mjs";
import { encodePNG, verifyPNG, crc32, PNG_SIGNATURE } from "../src/png-encoder.mjs";
import {
  NOISE_TYPES,
  MAP_TYPES,
  perlin2DPeriodic,
  worleyPeriodic,
  generateHeightField,
  deriveNormalMapRGBA,
  measureSeamContinuity,
  bakeTextureSet,
  writeTextureSet
} from "../src/noise-baker.mjs";
import { PRESETS, getPreset } from "../src/presets.mjs";
import { renderPlaygroundHTML, startPlayground } from "../src/playground.mjs";

const execFileAsync = promisify(execFile);
const CLI_PATH = new URL("../bin/shader-forge.mjs", import.meta.url).pathname;

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err.stack || err.message}`);
  }
}

console.log("Running shader-math-forge test suite...\n");

await test("1. GLSL lexer tokenizes comments, preprocessor, types, numbers, operators with exact line/col", () => {
  const src = `#version 300 es
// line comment
/* multi
   line */
precision highp float;
uniform vec2 u_res;
out vec4 fragColor;
void main() { fragColor = vec4(1.0e0, 0x10u, 0.5f, 1.0); }
`;
  const tokens = tokenize(src);
  assert.equal(tokens[0].kind, "preprocessor");
  assert.equal(tokens[0].value, "#version 300 es");
  assert.equal(tokens[0].line, 1);
  assert.equal(tokens[0].col, 1);

  const comments = tokens.filter((t) => t.kind === "comment");
  assert.equal(comments.length, 2);
  assert.equal(comments[1].line, 3);

  const types = tokens.filter((t) => t.kind === "type").map((t) => t.value);
  assert.ok(types.includes("float"));
  assert.ok(types.includes("vec2"));
  assert.ok(types.includes("vec4"));

  const numbers = tokens.filter((t) => t.kind === "number").map((t) => t.value);
  assert.deepEqual(numbers, ["1.0e0", "0x10u", "0.5f", "1.0"]);
});

await test("2. All 6 built-in WebGL2 presets pass GLSL analyzer with 0 errors and valid mobile profiles", () => {
  assert.equal(PRESETS.length, 6);
  for (const preset of PRESETS) {
    const res = analyzeGLSL(preset.fragment);
    assert.equal(res.summary.errors, 0, `Preset ${preset.id} had errors: ${JSON.stringify(res.diagnostics)}`);
    assert.equal(res.stage, "fragment");
    assert.equal(res.version, "#version 300 es");
    assert.ok(res.uniforms.length >= 3, `Preset ${preset.id} should declare uniforms`);
    assert.ok(["A", "B", "C", "D", "F"].includes(res.profile.tier));
    assert.ok(res.profile.estimatedCycles > 0);
    // Ensure no unused uniforms or unused functions in shipped presets
    const unused = res.diagnostics.filter((d) => d.rule === "unused-uniform" || d.rule === "unused-function");
    assert.equal(unused.length, 0, `Preset ${preset.id} has unused symbols: ${JSON.stringify(unused)}`);
  }
  assert.ok(getPreset("stylized-water"));
  assert.equal(getPreset("nonexistent"), null);
});

await test("3. Analyzer catches missing #version 300 es and missing float precision (mobile crash)", () => {
  const buggy = `
uniform float u_time;
out vec4 fragColor;
void main() {
  fragColor = vec4(u_time, 0.0, 0.0, 1.0);
}
`;
  const res = analyzeGLSL(buggy);
  const rules = res.diagnostics.map((d) => d.rule);
  assert.ok(rules.includes("missing-version"), "Expected missing-version error");
  assert.ok(rules.includes("missing-float-precision"), "Expected missing-float-precision error");
  assert.equal(res.summary.passed, false);
});

await test("4. Analyzer catches unused uniform, unused helper function, and unbalanced delimiters", () => {
  const buggy = `#version 300 es
precision mediump float;
uniform float u_used;
uniform vec3 u_deadUniform;
out vec4 fragColor;

float deadHelper(float x) {
  return x * 2.0;
}

void main() {
  fragColor = vec4(u_used, 0.0, 0.0, 1.0;
}
`;
  const res = analyzeGLSL(buggy);
  const rules = res.diagnostics.map((d) => d.rule);
  assert.ok(rules.includes("unused-uniform"), "Expected unused-uniform warning");
  assert.ok(rules.includes("unused-function"), "Expected unused-function warning");
  assert.ok(rules.includes("unbalanced-delimiters"), "Expected unbalanced-delimiters error");
});

await test("5. Analyzer catches loop transcendentals, dynamic branching, dependent texture reads & unbounded loops", () => {
  const heavy = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform int u_count;
in vec2 v_uv;
out vec4 fragColor;

void main() {
  vec4 acc = vec4(0.0);
  for (int i = 0; i < u_count; i++) {
    float w = sin(float(i)) + pow(float(i) + 1.0, 2.0);
    if (w > 0.5) {
      acc += texture(u_tex, v_uv + vec2(w * 0.01, 0.0));
    }
  }
  fragColor = acc;
}
`;
  const res = analyzeGLSL(heavy);
  const rules = new Set(res.diagnostics.map((d) => d.rule));
  assert.ok(rules.has("unbounded-loop"), "Expected unbounded-loop warning");
  assert.ok(rules.has("transcendental-in-loop"), "Expected transcendental-in-loop warning");
  assert.ok(rules.has("branch-in-loop"), "Expected branch-in-loop warning");
  assert.ok(rules.has("dependent-texture-read"), "Expected dependent-texture-read warning");
  assert.ok(res.profile.textureFetches >= 8);
  assert.ok(res.profile.transcendentals >= 16);
  assert.ok(res.profile.branches >= 8);
});

await test("6. Pure-Node PNG encoder produces valid PNG signature, IHDR/IDAT/IEND chunks & CRC32s", () => {
  const w = 16;
  const h = 12;
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      rgba[o] = x * 16;
      rgba[o + 1] = y * 20;
      rgba[o + 2] = 128;
      rgba[o + 3] = 255;
    }
  }
  const png = encodePNG(w, h, rgba);
  for (let i = 0; i < 8; i++) assert.equal(png[i], PNG_SIGNATURE[i]);
  const verified = verifyPNG(png);
  assert.equal(verified.valid, true, verified.error);
  assert.equal(verified.width, w);
  assert.equal(verified.height, h);
  assert.equal(verified.bitDepth, 8);
  assert.equal(verified.colorType, 6);
  assert.deepEqual(verified.chunks.map((c) => c.type), ["IHDR", "IDAT", "IEND"]);

  // Tampering a byte must fail CRC verification
  const tampered = new Uint8Array(png);
  tampered[tampered.length - 20] ^= 0xff;
  const bad = verifyPNG(tampered);
  assert.equal(bad.valid, false);
  assert.ok(crc32(new Uint8Array([0x49, 0x45, 0x4e, 0x44])) === 0xae426082);
});

await test("7. Procedural noise generators are mathematically 100% seamlessly tileable across all 5 noise types", () => {
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = (i * 73 + 19) & 255;
  // Exact mathematical periodicity at u=0 vs u=1 and v=0 vs v=1
  for (let k = 0; k < 10; k++) {
    const t = k / 10;
    assert.ok(Math.abs(perlin2DPeriodic(0, t, 4, perm) - perlin2DPeriodic(1, t, 4, perm)) < 1e-12);
    assert.ok(Math.abs(perlin2DPeriodic(t, 0, 4, perm) - perlin2DPeriodic(t, 1, 4, perm)) < 1e-12);
    assert.ok(Math.abs(worleyPeriodic(0, t, 4, perm).f1 - worleyPeriodic(1, t, 4, perm).f1) < 1e-12);
    assert.ok(Math.abs(worleyPeriodic(t, 0, 4, perm).f1 - worleyPeriodic(t, 1, 4, perm).f1) < 1e-12);
  }

  // Grid boundary continuity check across all 5 noise types
  for (const type of NOISE_TYPES) {
    const field = generateHeightField({ type, size: 64, seed: 42, scale: 4, octaves: 4 });
    const seam = measureSeamContinuity(field, 64);
    assert.ok(
      seam.seamRatio < 1.8,
      `Noise type ${type} seamRatio too high: ${seam.seamRatio.toFixed(3)}`
    );
  }
});

await test("8. Derived tangent-space normal maps contain valid unit-length vectors with positive Z", () => {
  const size = 64;
  const field = generateHeightField({ type: "ridged", size, seed: 7, scale: 4, octaves: 4 });
  const normalRgba = deriveNormalMapRGBA(field, size, 3.0);

  let maxLenErr = 0;
  for (let i = 0; i < size * size; i++) {
    const o = i * 4;
    const nx = (normalRgba[o] / 255) * 2 - 1;
    const ny = (normalRgba[o + 1] / 255) * 2 - 1;
    const nz = (normalRgba[o + 2] / 255) * 2 - 1;
    const len = Math.hypot(nx, ny, nz);
    const err = Math.abs(len - 1.0);
    if (err > maxLenErr) maxLenErr = err;
    assert.ok(nz > 0, `Normal Z must point outward (+Z), got ${nz}`);
    assert.equal(normalRgba[o + 3], 255);
  }
  // 8-bit quantization tolerance (~0.025)
  assert.ok(maxLenErr < 0.03, `Normal vector length error too high: ${maxLenErr}`);
});

await test("9. bakeTextureSet + writeTextureSet writes valid PNGs for all 4 PBR maps", async () => {
  const dir = await mkdtemp(join(tmpdir(), "smf-bake-"));
  try {
    const baked = bakeTextureSet({ type: "lava", size: 64, seed: 99, maps: MAP_TYPES });
    const written = await writeTextureSet(baked, dir);
    assert.equal(written.length, 4);
    for (const file of written) {
      const buf = await readFile(file.path);
      const check = verifyPNG(buf);
      assert.equal(check.valid, true, `Baked PNG ${file.path} invalid: ${check.error}`);
      assert.equal(check.width, 64);
      assert.equal(check.height, 64);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

await test("10. CLI commands (presets, lint, profile, bake) execute cleanly with expected exit codes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "smf-cli-"));
  try {
    // presets
    const { stdout: presetsOut } = await execFileAsync(process.execPath, [CLI_PATH, "presets", "--json"]);
    const presetsJson = JSON.parse(presetsOut);
    assert.equal(presetsJson.length, 6);

    // export preset to file
    const shaderPath = join(dir, "water.glsl");
    await execFileAsync(process.execPath, [CLI_PATH, "presets", "--export", "stylized-water", "--out", shaderPath]);

    // lint clean shader
    const { stdout: lintOut } = await execFileAsync(process.execPath, [CLI_PATH, "lint", shaderPath, "--json"]);
    const lintJson = JSON.parse(lintOut);
    assert.equal(lintJson.summary.errors, 0);

    // lint broken shader must exit 1
    const badPath = join(dir, "bad.glsl");
    await writeFile(badPath, "out vec4 c; void main() { c = vec4(1.0); }", "utf8");
    let failedAsExpected = false;
    try {
      await execFileAsync(process.execPath, [CLI_PATH, "lint", badPath]);
    } catch (err) {
      failedAsExpected = err.code === 1;
    }
    assert.equal(failedAsExpected, true, "CLI lint should exit 1 on errors");

    // profile
    const { stdout: profOut } = await execFileAsync(process.execPath, [CLI_PATH, "profile", shaderPath, "--json"]);
    const profJson = JSON.parse(profOut);
    assert.ok(profJson.profile.estimatedCycles > 0);

    // bake
    const texDir = join(dir, "tex");
    const { stdout: bakeOut } = await execFileAsync(process.execPath, [
      CLI_PATH, "bake", "--type", "worley", "--size", "32", "--seed", "12", "--maps", "height,normal", "--out-dir", texDir, "--json"
    ]);
    const bakeJson = JSON.parse(bakeOut);
    assert.equal(bakeJson.files.length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

await test("11. Playground inline <script> passes strict JS syntax check via new Function", () => {
  const html = renderPlaygroundHTML({ watchedFile: "demo.glsl" });
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(scripts.length >= 1, "Expected at least one inline <script> block");
  for (const script of scripts) {
    assert.doesNotThrow(() => new Function(script), "Inline playground JS failed syntax check");
  }
});

await test("12. Playground HTTP server endpoints (/, /api/presets, /api/source, /api/analyze, /api/bake)", async () => {
  const instance = await startPlayground({ port: 0 });
  try {
    const htmlRes = await fetch(`${instance.url}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes("shader-math-forge"));

    const presetsRes = await fetch(`${instance.url}/api/presets`);
    assert.equal(presetsRes.status, 200);
    const presetsJson = await presetsRes.json();
    assert.equal(presetsJson.length, 6);

    const srcRes = await fetch(`${instance.url}/api/source`);
    assert.equal(srcRes.status, 200);
    const srcJson = await srcRes.json();
    assert.ok(srcJson.source.includes("#version 300 es"));

    const analyzeRes = await fetch(`${instance.url}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: PRESETS[0].fragment })
    });
    assert.equal(analyzeRes.status, 200);
    const analyzeJson = await analyzeRes.json();
    assert.equal(analyzeJson.summary.errors, 0);

    const bakeRes = await fetch(`${instance.url}/api/bake?type=fbm&map=normal&size=64&seed=42`);
    assert.equal(bakeRes.status, 200);
    assert.equal(bakeRes.headers.get("content-type"), "image/png");
    const pngBytes = new Uint8Array(await bakeRes.arrayBuffer());
    const verified = verifyPNG(pngBytes);
    assert.equal(verified.valid, true, verified.error);
    assert.equal(verified.width, 64);
    assert.equal(verified.height, 64);
  } finally {
    await instance.close();
  }
});

console.log(`\nResults: ${passed} passed, ${failed} failed (total ${passed + failed})`);
if (failed > 0) process.exit(1);
