// Zero-CDN Local Hot-Reloading WebGL2 Shader Playground & Texture Baker Server
// Pure Node.js http + fs.watch + Server-Sent Events (SSE)

import { createServer } from "node:http";
import { watch } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { analyzeGLSL } from "./glsl-analyzer.mjs";
import { bakeTextureSet, NOISE_TYPES, MAP_TYPES } from "./noise-baker.mjs";
import { PRESETS } from "./presets.mjs";

export function renderPlaygroundHTML({ watchedFile = null } = {}) {
  const watchedLabel = watchedFile ? basename(watchedFile) : "Interactive Session";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>shader-math-forge — WebGL2 Playground &amp; Mobile GPU Profiler</title>
<style>
  :root {
    --bg: #0b0e14;
    --panel: #121722;
    --panel2: #171e2c;
    --border: #253047;
    --text: #e6edf7;
    --muted: #8b9bb4;
    --accent: #38bdf8;
    --good: #34d399;
    --warn: #fbbf24;
    --err: #f87171;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    --sans: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; height: 100%; background: var(--bg); color: var(--text); font-family: var(--sans); overflow: hidden; }
  header {
    height: 48px; display: flex; align-items: center; justify-content: space-between;
    padding: 0 14px; background: var(--panel); border-bottom: 1px solid var(--border);
  }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 14px; letter-spacing: 0.2px; }
  .badge { font-size: 11px; padding: 2px 7px; border-radius: 999px; background: #1e293b; color: var(--accent); border: 1px solid #2b3b55; font-family: var(--mono); }
  .controls { display: flex; align-items: center; gap: 8px; }
  select, button, input[type="number"] {
    background: var(--panel2); color: var(--text); border: 1px solid var(--border);
    border-radius: 6px; padding: 5px 9px; font-size: 12px; font-family: var(--sans);
  }
  button { cursor: pointer; font-weight: 600; }
  button:hover { border-color: var(--accent); }
  button.active { background: #15314b; border-color: var(--accent); color: #bae6fd; }
  .metrics { display: flex; gap: 12px; font-family: var(--mono); font-size: 12px; color: var(--muted); }
  .metrics strong { color: var(--text); }
  main { display: grid; grid-template-columns: 1.05fr 1fr; height: calc(100% - 48px); }
  .left { display: flex; flex-direction: column; border-right: 1px solid var(--border); min-width: 0; }
  .right { display: flex; flex-direction: column; min-width: 0; overflow: hidden; }
  .canvas-wrap { position: relative; flex: 1; background: #05070b; min-height: 240px; }
  canvas#gl { width: 100%; height: 100%; display: block; }
  .compile-banner {
    position: absolute; left: 10px; right: 10px; bottom: 10px;
    background: rgba(127, 29, 29, 0.92); color: #fecaca; border: 1px solid var(--err);
    border-radius: 6px; padding: 8px 10px; font-family: var(--mono); font-size: 11px;
    white-space: pre-wrap; max-height: 120px; overflow: auto; display: none;
  }
  .uniforms-bar {
    background: var(--panel); border-top: 1px solid var(--border); padding: 10px 14px;
    display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px;
  }
  .u-item { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: var(--muted); }
  .u-head { display: flex; justify-content: space-between; font-family: var(--mono); }
  .u-head span:last-child { color: var(--accent); }
  input[type="range"] { width: 100%; accent-color: var(--accent); }
  .tabs { display: flex; gap: 6px; padding: 8px 12px; background: var(--panel); border-bottom: 1px solid var(--border); }
  .tab-body { flex: 1; display: none; flex-direction: column; min-height: 0; overflow: auto; }
  .tab-body.active { display: flex; }
  .editor-wrap { display: flex; flex: 1; min-height: 0; position: relative; background: #0d111a; }
  .gutter {
    width: 44px; padding: 10px 6px 10px 0; text-align: right; font-family: var(--mono);
    font-size: 12px; line-height: 1.5; color: #52627e; background: #0a0d14;
    border-right: 1px solid var(--border); user-select: none; overflow: hidden;
  }
  .gutter .err-line { color: #fff; background: #b91c1c; padding: 0 4px; border-radius: 3px; }
  textarea#editor {
    flex: 1; border: none; outline: none; resize: none; background: transparent; color: #e2e8f0;
    font-family: var(--mono); font-size: 12px; line-height: 1.5; padding: 10px 12px; tab-size: 2;
    white-space: pre; overflow: auto;
  }
  .profiler-panel { padding: 12px 14px; display: flex; flex-direction: column; gap: 12px; }
  .tier-card {
    display: flex; align-items: center; gap: 14px; background: var(--panel2);
    border: 1px solid var(--border); border-radius: 8px; padding: 12px;
  }
  .tier-badge {
    width: 48px; height: 48px; border-radius: 10px; display: grid; place-items: center;
    font-size: 24px; font-weight: 800; font-family: var(--mono); background: #0f2922; color: var(--good);
    border: 1px solid #1e5746;
  }
  .tier-badge.tier-C, .tier-badge.tier-D { background: #33260f; color: var(--warn); border-color: #6b4e16; }
  .tier-badge.tier-F { background: #3a1414; color: var(--err); border-color: #7f1d1d; }
  .stat-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .stat { background: var(--panel2); border: 1px solid var(--border); border-radius: 6px; padding: 8px 10px; }
  .stat .k { font-size: 11px; color: var(--muted); }
  .stat .v { font-size: 16px; font-weight: 700; font-family: var(--mono); margin-top: 2px; }
  .diag-list { display: flex; flex-direction: column; gap: 6px; }
  .diag {
    background: var(--panel2); border-left: 3px solid var(--accent); border-radius: 4px;
    padding: 8px 10px; font-size: 12px;
  }
  .diag.error { border-left-color: var(--err); }
  .diag.warn { border-left-color: var(--warn); }
  .diag .meta { font-family: var(--mono); font-size: 11px; color: var(--muted); margin-bottom: 3px; }
  .diag .hint { font-size: 11px; color: var(--muted); margin-top: 3px; }
  .baker-panel { padding: 12px 14px; display: flex; flex-direction: column; gap: 12px; }
  .baker-controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; }
  .baker-controls label { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: var(--muted); }
  .baker-preview {
    display: flex; flex-direction: column; align-items: center; gap: 10px;
    background: var(--panel2); border: 1px solid var(--border); border-radius: 8px; padding: 12px;
  }
  .baker-preview img { width: 256px; height: 256px; image-rendering: pixelated; border: 1px solid var(--border); border-radius: 4px; }
  .baker-actions { display: flex; gap: 8px; }
  a.btn-link {
    display: inline-block; text-decoration: none; background: #15314b; color: #bae6fd;
    border: 1px solid var(--accent); border-radius: 6px; padding: 6px 12px; font-size: 12px; font-weight: 600;
  }
</style>
</head>
<body>
<header>
  <div class="brand">
    <span>shader-math-forge</span>
    <span class="badge" id="watched-label">${watchedLabel}</span>
    <span class="badge" id="live-status">WebGL2</span>
  </div>
  <div class="controls">
    <select id="preset-select" title="Shader Preset"></select>
    <button id="btn-pause">Pause</button>
    <button id="btn-reset">Reset Time</button>
  </div>
  <div class="metrics">
    <span>FPS <strong id="m-fps">--</strong></span>
    <span>Frame <strong id="m-ms">--</strong>ms</span>
    <span>Tier <strong id="m-tier">-</strong></span>
  </div>
</header>

<main>
  <section class="left">
    <div class="canvas-wrap">
      <canvas id="gl"></canvas>
      <div class="compile-banner" id="compile-banner"></div>
    </div>
    <div class="uniforms-bar" id="uniforms-bar"></div>
  </section>

  <section class="right">
    <div class="tabs">
      <button class="tab-btn active" data-tab="editor">GLSL Editor</button>
      <button class="tab-btn" data-tab="profiler">Mobile GPU Profiler <span id="diag-count"></span></button>
      <button class="tab-btn" data-tab="baker">Texture Baker</button>
    </div>

    <div class="tab-body active" id="tab-editor">
      <div class="editor-wrap">
        <div class="gutter" id="gutter">1</div>
        <textarea id="editor" spellcheck="false"></textarea>
      </div>
    </div>

    <div class="tab-body" id="tab-profiler">
      <div class="profiler-panel" id="profiler-panel">Loading analysis...</div>
    </div>

    <div class="tab-body" id="tab-baker">
      <div class="baker-panel">
        <div class="baker-controls">
          <label>Noise Type
            <select id="bake-type">
              <option value="fbm">fbm (Perlin)</option>
              <option value="worley">worley (Cellular)</option>
              <option value="ridged">ridged (Multifractal)</option>
              <option value="marble">marble (Domain Warp)</option>
              <option value="lava">lava (Cracked Crust)</option>
            </select>
          </label>
          <label>PBR Map
            <select id="bake-map">
              <option value="height">Height</option>
              <option value="normal">Normal (Sobel)</option>
              <option value="roughness">Roughness</option>
              <option value="ao">Ambient Occlusion</option>
            </select>
          </label>
          <label>Size
            <select id="bake-size">
              <option value="128">128x128</option>
              <option value="256" selected>256x256</option>
              <option value="512">512x512</option>
            </select>
          </label>
          <label>Seed
            <input type="number" id="bake-seed" value="42" min="0" max="999999" />
          </label>
          <label>Scale
            <input type="number" id="bake-scale" value="4" min="2" max="16" />
          </label>
          <label>Normal Strength
            <input type="number" id="bake-strength" value="2.5" min="0.5" max="10" step="0.5" />
          </label>
        </div>
        <div class="baker-preview">
          <img id="bake-img" alt="Procedural texture preview" />
          <div class="baker-actions">
            <button id="btn-bake">Re-Bake Preview</button>
            <a id="bake-download" class="btn-link" download="texture.png" href="#">Download PNG</a>
          </div>
        </div>
      </div>
    </div>
  </section>
</main>

<script>
(function () {
  var canvas = document.getElementById("gl");
  var gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
  var editor = document.getElementById("editor");
  var gutter = document.getElementById("gutter");
  var compileBanner = document.getElementById("compile-banner");
  var presetSelect = document.getElementById("preset-select");
  var uniformsBar = document.getElementById("uniforms-bar");
  var profilerPanel = document.getElementById("profiler-panel");
  var diagCountEl = document.getElementById("diag-count");
  var fpsEl = document.getElementById("m-fps");
  var msEl = document.getElementById("m-ms");
  var tierEl = document.getElementById("m-tier");
  var liveStatus = document.getElementById("live-status");

  var presets = [];
  var activeUniforms = {};
  var program = null;
  var vao = null;
  var paused = false;
  var startTime = performance.now();
  var elapsed = 0;
  var lastFrame = performance.now();
  var frameAcc = 0;
  var frameCount = 0;
  var mouse = [0.5, 0.5];
  var errorLines = new Set();
  var analyzeTimer = null;

  var VERT_SRC = "#version 300 es\\n" +
    "const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));\\n" +
    "void main() { gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0); }\\n";

  if (!gl) {
    compileBanner.style.display = "block";
    compileBanner.textContent = "WebGL2 is not supported in this browser.";
  } else {
    vao = gl.createVertexArray();
  }

  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(1, Math.floor(rect.width * dpr));
    var h = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }
  window.addEventListener("resize", resize);
  canvas.addEventListener("mousemove", function (e) {
    var r = canvas.getBoundingClientRect();
    mouse[0] = (e.clientX - r.left) / Math.max(1, r.width);
    mouse[1] = 1.0 - (e.clientY - r.top) / Math.max(1, r.height);
  });

  function updateGutter() {
    var lines = editor.value.split("\\n").length;
    var html = [];
    for (var i = 1; i <= lines; i++) {
      if (errorLines.has(i)) html.push('<div class="err-line">' + i + "</div>");
      else html.push("<div>" + i + "</div>");
    }
    gutter.innerHTML = html.join("");
  }
  editor.addEventListener("scroll", function () { gutter.scrollTop = editor.scrollTop; });

  function compileShader(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(sh) || "Shader compile error";
      gl.deleteShader(sh);
      return { error: log };
    }
    return { shader: sh };
  }

  function recompile(fragSrc) {
    errorLines.clear();
    if (!gl) return;
    var vs = compileShader(gl.VERTEX_SHADER, VERT_SRC);
    var fs = compileShader(gl.FRAGMENT_SHADER, fragSrc);
    if (fs.error) {
      compileBanner.style.display = "block";
      compileBanner.textContent = fs.error;
      var matches = fs.error.matchAll(/ERROR:\\s*\\d+:(\\d+):/g);
      for (var m of matches) errorLines.add(Number(m[1]));
      updateGutter();
      return;
    }
    var nextProg = gl.createProgram();
    gl.attachShader(nextProg, vs.shader);
    gl.attachShader(nextProg, fs.shader);
    gl.linkProgram(nextProg);
    gl.deleteShader(vs.shader);
    gl.deleteShader(fs.shader);
    if (!gl.getProgramParameter(nextProg, gl.LINK_STATUS)) {
      compileBanner.style.display = "block";
      compileBanner.textContent = gl.getProgramInfoLog(nextProg) || "Link failed";
      gl.deleteProgram(nextProg);
      return;
    }
    if (program) gl.deleteProgram(program);
    program = nextProg;
    compileBanner.style.display = "none";
    updateGutter();
  }

  function renderUniformSliders(defs) {
    uniformsBar.innerHTML = "";
    activeUniforms = {};
    (defs || []).forEach(function (u) {
      activeUniforms[u.name] = u.value;
      var wrap = document.createElement("div");
      wrap.className = "u-item";
      var head = document.createElement("div");
      head.className = "u-head";
      var lbl = document.createElement("span");
      lbl.textContent = u.label + " (" + u.name + ")";
      var val = document.createElement("span");
      val.textContent = Number(u.value).toFixed(2);
      head.appendChild(lbl);
      head.appendChild(val);
      var input = document.createElement("input");
      input.type = "range";
      input.min = u.min;
      input.max = u.max;
      input.step = u.step;
      input.value = u.value;
      input.addEventListener("input", function () {
        var n = Number(input.value);
        activeUniforms[u.name] = n;
        val.textContent = n.toFixed(2);
      });
      wrap.appendChild(head);
      wrap.appendChild(input);
      uniformsBar.appendChild(wrap);
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function runAnalyze() {
    fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: editor.value })
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var p = data.profile;
        tierEl.textContent = p.tier;
        var issueTotal = data.summary.errors + data.summary.warnings;
        diagCountEl.textContent = issueTotal > 0 ? "(" + issueTotal + ")" : "(OK)";
        var html = [];
        html.push('<div class="tier-card"><div class="tier-badge tier-' + p.tier + '">' + p.tier + "</div>");
        html.push("<div><div style='font-weight:700'>Mobile GPU Tier " + p.tier + " (~" + p.estimatedCycles + " cycles, " + p.estimatedFrameBudgetPct + "% of 1080p@60fps budget)</div>");
        html.push("<div style='font-size:12px;color:var(--muted);margin-top:3px'>" + escapeHtml(p.tierSummary) + "</div></div></div>");
        html.push('<div class="stat-grid">');
        html.push('<div class="stat"><div class="k">ALU Ops</div><div class="v">' + p.aluOps + "</div></div>");
        html.push('<div class="stat"><div class="k">Transcendentals</div><div class="v">' + p.transcendentals + "</div></div>");
        html.push('<div class="stat"><div class="k">Texture Fetches</div><div class="v">' + p.textureFetches + "</div></div>");
        html.push('<div class="stat"><div class="k">Branches</div><div class="v">' + p.branches + "</div></div>");
        html.push('<div class="stat"><div class="k">Loops (Max Depth)</div><div class="v">' + p.loops + " (" + p.maxLoopDepth + ")</div></div>");
        html.push('<div class="stat"><div class="k">Uniforms / Funcs</div><div class="v">' + data.uniforms.length + " / " + data.functions.length + "</div></div>");
        html.push("</div>");
        html.push('<div class="diag-list">');
        if (data.diagnostics.length === 0) {
          html.push('<div class="diag">No mobile GPU or GLSL ES 3.00 lint issues detected.</div>');
        } else {
          data.diagnostics.forEach(function (d) {
            html.push('<div class="diag ' + d.severity + '">');
            html.push('<div class="meta">' + d.severity.toUpperCase() + " [" + d.rule + "] line " + d.line + ":" + d.col + "</div>");
            html.push("<div>" + escapeHtml(d.message) + "</div>");
            if (d.hint) html.push('<div class="hint">' + escapeHtml(d.hint) + "</div>");
            html.push("</div>");
          });
        }
        html.push("</div>");
        profilerPanel.innerHTML = html.join("");
      })
      .catch(function () {});
  }

  function scheduleUpdate() {
    updateGutter();
    recompile(editor.value);
    clearTimeout(analyzeTimer);
    analyzeTimer = setTimeout(runAnalyze, 180);
  }
  editor.addEventListener("input", scheduleUpdate);

  // Tabs
  document.querySelectorAll(".tab-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll(".tab-btn").forEach(function (b) { b.classList.remove("active"); });
      document.querySelectorAll(".tab-body").forEach(function (t) { t.classList.remove("active"); });
      btn.classList.add("active");
      document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
      if (btn.dataset.tab === "baker") refreshBake();
    });
  });

  // Playback buttons
  document.getElementById("btn-pause").addEventListener("click", function (e) {
    paused = !paused;
    e.target.textContent = paused ? "Resume" : "Pause";
    e.target.classList.toggle("active", paused);
    if (!paused) startTime = performance.now() - elapsed * 1000;
  });
  document.getElementById("btn-reset").addEventListener("click", function () {
    elapsed = 0;
    startTime = performance.now();
  });

  // Texture baker preview
  function refreshBake() {
    var type = document.getElementById("bake-type").value;
    var map = document.getElementById("bake-map").value;
    var size = document.getElementById("bake-size").value;
    var seed = document.getElementById("bake-seed").value;
    var scale = document.getElementById("bake-scale").value;
    var strength = document.getElementById("bake-strength").value;
    var url = "/api/bake?type=" + encodeURIComponent(type) +
      "&map=" + encodeURIComponent(map) +
      "&size=" + encodeURIComponent(size) +
      "&seed=" + encodeURIComponent(seed) +
      "&scale=" + encodeURIComponent(scale) +
      "&strength=" + encodeURIComponent(strength);
    document.getElementById("bake-img").src = url;
    var dl = document.getElementById("bake-download");
    dl.href = url;
    dl.download = type + "_s" + seed + "_" + size + "x" + size + "_" + map + ".png";
  }
  document.getElementById("btn-bake").addEventListener("click", refreshBake);
  ["bake-type", "bake-map", "bake-size"].forEach(function (id) {
    document.getElementById(id).addEventListener("change", refreshBake);
  });

  // Render loop
  function frame(now) {
    resize();
    var dt = now - lastFrame;
    lastFrame = now;
    frameAcc += dt;
    frameCount++;
    if (frameAcc >= 400) {
      var avgMs = frameAcc / frameCount;
      fpsEl.textContent = Math.round(1000 / Math.max(0.1, avgMs));
      msEl.textContent = avgMs.toFixed(1);
      frameAcc = 0;
      frameCount = 0;
    }
    if (!paused) elapsed = (now - startTime) / 1000;

    if (gl && program) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);
      var locTime = gl.getUniformLocation(program, "u_time");
      if (locTime) gl.uniform1f(locTime, elapsed);
      var locRes = gl.getUniformLocation(program, "u_resolution");
      if (locRes) gl.uniform2f(locRes, canvas.width, canvas.height);
      var locMouse = gl.getUniformLocation(program, "u_mouse");
      if (locMouse) gl.uniform2f(locMouse, mouse[0], mouse[1]);
      Object.keys(activeUniforms).forEach(function (name) {
        var loc = gl.getUniformLocation(program, name);
        if (loc) gl.uniform1f(loc, activeUniforms[name]);
      });
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    requestAnimationFrame(frame);
  }

  // Load presets & initial source
  Promise.all([
    fetch("/api/presets").then(function (r) { return r.json(); }),
    fetch("/api/source").then(function (r) { return r.json(); })
  ]).then(function (res) {
    presets = res[0];
    var initial = res[1];
    presets.forEach(function (p) {
      var opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.name;
      presetSelect.appendChild(opt);
    });
    presetSelect.addEventListener("change", function () {
      var p = presets.find(function (x) { return x.id === presetSelect.value; });
      if (!p) return;
      editor.value = p.fragment;
      renderUniformSliders(p.uniforms);
      scheduleUpdate();
    });
    editor.value = initial.source;
    var matched = presets.find(function (x) { return x.id === initial.presetId; }) || presets[0];
    if (matched) {
      presetSelect.value = matched.id;
      renderUniformSliders(matched.uniforms);
    }
    scheduleUpdate();
    requestAnimationFrame(frame);
  });

  // Hot-reload SSE
  if (typeof EventSource !== "undefined") {
    var ev = new EventSource("/api/events");
    ev.addEventListener("reload", function (e) {
      try {
        var payload = JSON.parse(e.data);
        if (payload.source) {
          editor.value = payload.source;
          liveStatus.textContent = "Reloaded";
          setTimeout(function () { liveStatus.textContent = "WebGL2"; }, 1200);
          scheduleUpdate();
        }
      } catch (_) {}
    });
  }
})();
</script>
</body>
</html>`;
}

function readJsonBody(req, maxBytes = 512 * 1024) {
  return new Promise((resolvePromise, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolvePromise(text ? JSON.parse(text) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

export async function startPlayground({ file = null, port = 3894, host = "127.0.0.1" } = {}) {
  const watchedPath = file ? resolve(file) : null;
  const sseClients = new Set();
  let watcher = null;
  let debounceTimer = null;

  if (watchedPath) {
    watcher = watch(watchedPath, () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        try {
          const source = await readFile(watchedPath, "utf8");
          const msg = `event: reload\ndata: ${JSON.stringify({ filename: basename(watchedPath), source })}\n\n`;
          for (const res of sseClients) {
            res.write(msg);
          }
        } catch {
          // Ignore transient editor save locks
        }
      }, 100);
    });
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${host}`);

    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(renderPlaygroundHTML({ watchedFile: watchedPath }));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/presets") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(PRESETS));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/source") {
      try {
        if (watchedPath) {
          const source = await readFile(watchedPath, "utf8");
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ watched: true, filename: basename(watchedPath), presetId: null, source }));
        } else {
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ watched: false, filename: null, presetId: PRESETS[0].id, source: PRESETS[0].fragment }));
        }
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/analyze") {
      try {
        const body = await readJsonBody(req);
        const result = analyzeGLSL(String(body.source || ""), { stage: body.stage || "auto" });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/bake") {
      try {
        const type = url.searchParams.get("type") || "fbm";
        const map = url.searchParams.get("map") || "height";
        const size = Math.max(32, Math.min(512, parseInt(url.searchParams.get("size") || "256", 10) || 256));
        const seed = parseInt(url.searchParams.get("seed") || "42", 10) || 42;
        const scale = Math.max(2, Math.min(16, parseInt(url.searchParams.get("scale") || "4", 10) || 4));
        const octaves = Math.max(1, Math.min(8, parseInt(url.searchParams.get("octaves") || "5", 10) || 5));
        const normalStrength = Math.max(0.5, Math.min(12, parseFloat(url.searchParams.get("strength") || "2.5") || 2.5));

        if (!NOISE_TYPES.includes(type) || !MAP_TYPES.includes(map)) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Invalid type or map parameter" }));
          return;
        }

        const baked = bakeTextureSet({ type, size, seed, scale, octaves, normalStrength, maps: [map] });
        const png = baked.maps[map].png;
        res.writeHead(200, {
          "Content-Type": "image/png",
          "Content-Length": String(png.length),
          "Cache-Control": "no-store"
        });
        res.end(png);
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive"
      });
      res.write(": connected\n\n");
      sseClients.add(res);
      req.on("close", () => sseClients.delete(res));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(port, host, () => {
      server.off("error", rejectListen);
      resolveListen();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  const actualUrl = `http://${host}:${actualPort}`;

  return {
    server,
    port: actualPort,
    url: actualUrl,
    close: async () => {
      if (watcher) watcher.close();
      clearTimeout(debounceTimer);
      for (const client of sseClients) client.end();
      sseClients.clear();
      await new Promise((resolveClose) => server.close(() => resolveClose()));
    }
  };
}
