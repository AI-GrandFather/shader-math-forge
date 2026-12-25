#!/usr/bin/env node
// shader-math-forge CLI — GLSL ES 3.00 Linter, Mobile GPU Profiler, Seamless Texture Baker & WebGL2 Playground

import { readFile, writeFile } from "node:fs/promises";
import { analyzeGLSL } from "../src/glsl-analyzer.mjs";
import { bakeTextureSet, writeTextureSet, NOISE_TYPES, MAP_TYPES } from "../src/noise-baker.mjs";
import { PRESETS, getPreset } from "../src/presets.mjs";
import { startPlayground } from "../src/playground.mjs";

const VERSION = "1.0.0";

function printHelp() {
  console.log(`shader-math-forge v${VERSION}
Local-first WebGL2 / GLSL ES 3.00 linter, mobile GPU profiler, seamless texture baker & playground.

Usage:
  shader-forge lint <file.glsl> [--json] [--fail-on error|warn] [--stage fragment|vertex|auto]
  shader-forge profile <file.glsl> [--json] [--stage fragment|vertex|auto]
  shader-forge bake --type <${NOISE_TYPES.join("|")}> [options]
  shader-forge presets [--export <id> --out <file.glsl>]
  shader-forge play [file.glsl] [--port 3894]

Bake options:
  --type <name>        Noise generator: ${NOISE_TYPES.join(", ")} (default: fbm)
  --size <px>          Square texture resolution in pixels, 8..2048 (default: 256)
  --seed <int>         Deterministic PRNG seed (default: 42)
  --scale <int>        Base periodic frequency (default: 4)
  --octaves <int>      Fractal octaves (default: 5)
  --strength <float>   Sobel normal-map strength (default: 2.5)
  --maps <list>        Comma-separated PBR maps: ${MAP_TYPES.join(",")} (default: all)
  --out-dir <dir>      Output directory for baked PNGs (default: ./textures)
`);
}

function parseFlags(args) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq !== -1) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = args[i + 1];
        if (next && !next.startsWith("--")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(a);
    }
  }
  return { positionals, flags };
}

function formatDiagnostics(filePath, result) {
  const lines = [];
  lines.push(`${filePath} (${result.stage} shader, ${result.version || "no #version"})`);
  if (result.diagnostics.length === 0) {
    lines.push("  OK — 0 errors, 0 warnings.");
  } else {
    for (const d of result.diagnostics) {
      const tag = d.severity.toUpperCase().padEnd(5);
      lines.push(`  ${tag} ${d.line}:${d.col}  [${d.rule}] ${d.message}`);
      if (d.hint) lines.push(`         hint: ${d.hint}`);
    }
  }
  lines.push(
    `Summary: ${result.summary.errors} error(s), ${result.summary.warnings} warning(s), ${result.summary.infos} info(s) | Mobile GPU Tier: ${result.profile.tier} (~${result.profile.estimatedCycles} cycles)`
  );
  return lines.join("\n");
}

function formatProfile(filePath, result) {
  const p = result.profile;
  return [
    `Mobile GPU Cost Profile: ${filePath}`,
    `  Stage:               ${result.stage}`,
    `  Mobile Tier (1080p): ${p.tier} — ${p.tierSummary}`,
    `  Estimated Cycles:    ${p.estimatedCycles} (${p.estimatedFrameBudgetPct}% of 60fps mobile fragment budget)`,
    `  ALU Ops:             ${p.aluOps}`,
    `  Transcendentals:     ${p.transcendentals}`,
    `  Texture Fetches:     ${p.textureFetches}`,
    `  Dynamic Branches:    ${p.branches}`,
    `  Loops (Max Depth):   ${p.loops} (${p.maxLoopDepth})`,
    `  Symbols:             ${result.uniforms.length} uniform(s), ${result.inputs.length} in, ${result.outputs.length} out, ${result.functions.length} function(s)`
  ].join("\n");
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    printHelp();
    process.exit(0);
  }
  if (argv.includes("--version") || argv.includes("-v")) {
    console.log(VERSION);
    process.exit(0);
  }

  const cmd = argv[0];
  const { positionals, flags } = parseFlags(argv.slice(1));

  if (cmd === "lint") {
    const file = positionals[0];
    if (!file) {
      console.error("Error: missing shader file. Usage: shader-forge lint <file.glsl>");
      process.exit(2);
    }
    const source = await readFile(file, "utf8");
    const result = analyzeGLSL(source, { stage: flags.stage || "auto" });

    if (flags.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatDiagnostics(file, result));
    }

    const failOn = flags["fail-on"] || "error";
    if (failOn === "warn" && (result.summary.errors > 0 || result.summary.warnings > 0)) {
      process.exit(1);
    }
    if (failOn === "error" && result.summary.errors > 0) {
      process.exit(1);
    }
    process.exit(0);
  }

  if (cmd === "profile") {
    const file = positionals[0];
    if (!file) {
      console.error("Error: missing shader file. Usage: shader-forge profile <file.glsl>");
      process.exit(2);
    }
    const source = await readFile(file, "utf8");
    const result = analyzeGLSL(source, { stage: flags.stage || "auto" });

    if (flags.json) {
      console.log(JSON.stringify({ stage: result.stage, profile: result.profile, summary: result.summary }, null, 2));
    } else {
      console.log(formatProfile(file, result));
    }
    process.exit(0);
  }

  if (cmd === "bake") {
    const type = String(flags.type || "fbm");
    const size = parseInt(flags.size || "256", 10);
    const seed = parseInt(flags.seed || "42", 10);
    const scale = parseInt(flags.scale || "4", 10);
    const octaves = parseInt(flags.octaves || "5", 10);
    const normalStrength = parseFloat(flags.strength || "2.5");
    const maps = String(flags.maps || "height,normal,roughness,ao")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const outDir = String(flags["out-dir"] || "./textures");

    const t0 = performance.now();
    const baked = bakeTextureSet({ type, size, seed, scale, octaves, normalStrength, maps });
    const written = await writeTextureSet(baked, outDir);
    const elapsedMs = (performance.now() - t0).toFixed(1);

    if (flags.json) {
      console.log(JSON.stringify({ meta: baked.meta, files: written, elapsedMs: Number(elapsedMs) }, null, 2));
    } else {
      console.log(`Baked ${type} (${size}x${size}, seed=${seed}) in ${elapsedMs}ms [seam ratio: ${baked.meta.continuity.seamRatio.toFixed(3)}]`);
      for (const f of written) {
        console.log(`  [${f.map.padEnd(9)}] ${f.path} (${f.bytes} bytes)`);
      }
    }
    process.exit(0);
  }

  if (cmd === "presets") {
    if (flags.export) {
      const preset = getPreset(String(flags.export));
      if (!preset) {
        console.error(`Unknown preset '${flags.export}'. Available: ${PRESETS.map((p) => p.id).join(", ")}`);
        process.exit(2);
      }
      if (flags.out) {
        await writeFile(String(flags.out), preset.fragment, "utf8");
        console.log(`Exported preset '${preset.id}' to ${flags.out}`);
      } else {
        process.stdout.write(preset.fragment);
      }
      process.exit(0);
    }

    if (flags.json) {
      console.log(JSON.stringify(PRESETS.map(({ id, name, description, tags, uniforms }) => ({ id, name, description, tags, uniforms })), null, 2));
    } else {
      console.log("Available WebGL2 GLSL ES 3.00 Presets:");
      for (const p of PRESETS) {
        console.log(`  ${p.id.padEnd(18)} ${p.name} — ${p.description}`);
      }
    }
    process.exit(0);
  }

  if (cmd === "play") {
    const file = positionals[0] || null;
    const port = parseInt(flags.port || "3894", 10);
    const instance = await startPlayground({ file, port });
    console.log(`shader-math-forge playground running at ${instance.url}`);
    if (file) console.log(`Watching ${file} for live SSE hot-reload...`);
    console.log("Press Ctrl+C to stop.");
    const shutdown = async () => {
      await instance.close();
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    return;
  }

  console.error(`Unknown command '${cmd}'. Run 'shader-forge --help' for usage.`);
  process.exit(2);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
