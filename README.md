# shader-math-forge

[![CI](https://github.com/AI-GrandFather/shader-math-forge/actions/workflows/ci.yml/badge.svg)](https://github.com/AI-GrandFather/shader-math-forge/actions/workflows/ci.yml)
[![Node](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/dependencies-0-blue)](./package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow.svg)](./LICENSE)

**Local-first WebGL2 / GLSL ES 3.00 shader linter, mobile GPU cost profiler, seamless procedural PBR texture/normal-map PNG baker, and hot-reloading browser shader playground.**

Zero external npm dependencies. Pure Node.js 20+ ESM.

---

![Terminal demo of shader-math-forge](docs/demo.svg)

Run it without cloning or installing (Node.js 20 or newer):

```bash
npx github:AI-GrandFather/shader-math-forge lint raymarch.glsl
```

[What changed in the latest version](CHANGELOG.md)

## Why This Exists

Shipping custom shaders in indie web and mobile games usually hits the same three walls:

1. **Silent iOS/Android compile crashes** — a shader works on desktop Chrome, then fails on Safari/Adreno/Mali because of a missing `precision highp float;`, an unbounded loop, or warp-divergent branching inside a fragment loop.
2. **Heavy texture pipelines** — baking tileable height, normal, roughness, and ambient occlusion maps shouldn't require opening a 2 GB desktop suite or installing native C++ bindings.
3. **Slow shader iteration** — tweaking GLSL math without live uniform sliders, compile-error line highlights, and instant mobile GPU cost feedback wastes hours.

`shader-math-forge` puts all three in one zero-dependency CLI and local browser studio.

---

## Features

- **GLSL ES 3.00 Lexer & Mobile GPU Static Analyzer** (`src/glsl-analyzer.mjs`)
  - Real tokenizer tracking exact 1-based `line:col` for comments, preprocessor directives (`#version`, `#define`), keywords, GLSL types, numbers, operators, and delimiter balance.
  - Catches `missing-version`, `missing-float-precision`, `unbalanced-delimiters`, `unused-uniform`, `unused-function`, `transcendental-in-loop`, `branch-in-loop`, `dependent-texture-read`, `unbounded-loop`, and `discard-in-fragment`.
  - **Mobile GPU Cost Model**: estimates ALU ops, transcendentals, texture fetches, branches, loop multipliers, cycle count, and assigns a **Mobile Tier (`A`–`F`)** for 60fps @ 1080p mobile budgets.
- **Pure-Node RGBA PNG Encoder** (`src/png-encoder.mjs`)
  - Spec-compliant 8-bit RGBA PNG writer (`IHDR`, `IDAT` with Sub scanline filtering via `node:zlib`, `IEND`, IEEE 802.3 CRC32) plus a built-in PNG chunk/CRC verifier.
- **Mathematically Seamless Procedural PBR Texture Baker** (`src/noise-baker.mjs`)
  - Periodic 2D gradient Perlin FBM, Worley (Voronoi cellular), Ridged Multifractal, domain-warped Marble, and cracked Lava generators — guaranteed tileable across left/right and top/bottom edges.
  - Derives **Height**, **Tangent-Space Normal** (wrapping 3x3 Sobel filter with configurable strength), **Roughness**, and **Ambient Occlusion** maps directly to `.png`.
- **6 Built-In WebGL2 Game Shader Presets** (`src/presets.mjs`)
  - `stylized-water` — animated dual-layer Voronoi caustics, Fresnel rim & shoreline foam
  - `dissolve-edge` — FBM dissolve with multi-stop glowing ember edge
  - `hologram-scan` — scanlines, periodic glitch jitter & chromatic SDF fringe
  - `retro-crt` — barrel curvature, RGB phosphor triad mask & synthwave grid
  - `procedural-planet` — analytic sphere with FBM continents, clouds & atmospheric scattering
  - `plasma-portal` — polar domain-warped FBM energy vortex
- **Zero-CDN Hot-Reloading WebGL2 Playground** (`src/playground.mjs`)
  - Live GLSL editor with error-line gutter highlights, FPS/ms meter, interactive uniform sliders, live Mobile GPU Profiler tab, and one-click Procedural Texture Baker preview & PNG download.
  - Watches any local `.glsl` file via `fs.watch` and hot-reloads over Server-Sent Events (SSE).

---

## Quick Start

Requires **Node.js 20+**. No `npm install` needed.

```bash
git clone https://github.com/AI-GrandFather/shader-math-forge.git
cd shader-math-forge
npm test
```

### 1. Launch the Local WebGL2 Playground

```bash
node bin/shader-forge.mjs play
# Or watch your own shader file for live SSE hot-reload:
node bin/shader-forge.mjs play my-shader.glsl --port 3894
```

Open `http://127.0.0.1:3894` in any WebGL2 browser.

### 2. Lint & Profile a GLSL ES 3.00 Shader (CI-Ready)

```bash
node bin/shader-forge.mjs lint my-shader.glsl
node bin/shader-forge.mjs lint my-shader.glsl --fail-on warn --json
node bin/shader-forge.mjs profile my-shader.glsl
```

Example output:

```text
Mobile GPU Cost Profile: water.glsl
  Stage:               fragment
  Mobile Tier (1080p): B — Good mobile performance; comfortably hits 60fps on modern iOS/Android GPUs.
  Estimated Cycles:    142 (28% of 60fps mobile fragment budget)
  ALU Ops:             88
  Transcendentals:     9
  Texture Fetches:     0
  Dynamic Branches:    0
  Loops (Max Depth):   2 (2)
  Symbols:             6 uniform(s), 0 in, 1 out, 3 function(s)
```

### 3. Bake Seamless Procedural PBR Textures to PNG

```bash
node bin/shader-forge.mjs bake \
  --type lava \
  --size 256 \
  --seed 42 \
  --strength 3.0 \
  --maps height,normal,roughness,ao \
  --out-dir ./textures
```

Supported `--type` values: `fbm`, `worley`, `ridged`, `marble`, `lava`.

### 4. List or Export Built-In Presets

```bash
node bin/shader-forge.mjs presets
node bin/shader-forge.mjs presets --export stylized-water --out water.glsl
```

---

## Programmatic API

```js
import { analyzeGLSL } from "shader-math-forge";
import { bakeTextureSet, writeTextureSet } from "shader-math-forge/baker";
import { encodePNG, verifyPNG } from "shader-math-forge/png";

const report = analyzeGLSL(shaderSource);
console.log(report.profile.tier, report.diagnostics);

const baked = bakeTextureSet({ type: "ridged", size: 256, seed: 7 });
await writeTextureSet(baked, "./out");
```

---

## Architecture

```text
shader-math-forge/
├── bin/
│   └── shader-forge.mjs      # Zero-dependency CLI
├── src/
│   ├── glsl-analyzer.mjs     # GLSL ES 3.00 lexer, linter & mobile GPU cost profiler
│   ├── png-encoder.mjs       # Pure-Node 8-bit RGBA PNG encoder & CRC32 verifier
│   ├── noise-baker.mjs       # Seamless periodic noise + Sobel normal/roughness/AO baker
│   ├── presets.mjs           # 6 WebGL2 GLSL ES 3.00 game shaders
│   └── playground.mjs        # Zero-CDN local WebGL2 playground + SSE hot-reload server
├── test/
│   └── run.mjs               # 12 end-to-end verification tests
└── .github/workflows/ci.yml  # Node 20 & 22 CI workflow
```

---

## Author & License

Built by **Mian Muhammad Athar** ([atharbuilds.com](https://atharbuilds.com) · [@AI-GrandFather](https://github.com/AI-GrandFather)).

Released under the [MIT License](./LICENSE).
