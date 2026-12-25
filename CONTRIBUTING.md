# Contributing to shader-math-forge

Thanks for helping improve `shader-math-forge`.

## Core Principles

1. **Zero external runtime dependencies**: Everything runs on Node.js 20+ built-ins (`node:zlib`, `node:http`, `node:fs`).
2. **Real static analysis, not naive regex hacks**: GLSL lint rules should operate on the token stream in `src/glsl-analyzer.mjs`.
3. **Mathematically seamless textures**: Any new procedural noise generator in `src/noise-baker.mjs` must pass the seam-continuity test (`measureSeamContinuity`).
4. **Verify everything**: Run `npm test` before opening a pull request.

## Local Setup

```bash
git clone https://github.com/AI-GrandFather/shader-math-forge.git
cd shader-math-forge
npm test
```

## Adding a Lint Rule or Preset

- **Lint rules**: Add your rule in `src/glsl-analyzer.mjs` with exact 1-based `line`, `col`, `severity`, `rule`, `message`, and `hint`, plus a regression test in `test/run.mjs`.
- **Presets**: Add a WebGL2 GLSL ES 3.00 fragment shader in `src/presets.mjs`. All presets are automatically linted in `npm test` and must have 0 errors and 0 unused symbols.
