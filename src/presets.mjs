// 6 Production-Grade GLSL ES 3.00 Game Shader Presets for WebGL2
// Every preset passes shader-math-forge lint with 0 errors and clean mobile GPU discipline.

export const PRESETS = [
  {
    id: "stylized-water",
    name: "Stylized Water",
    description: "Animated dual-layer Voronoi caustics, depth gradient, Fresnel rim, and shoreline foam.",
    tags: ["water", "caustics", "stylized", "2d/3d"],
    uniforms: [
      { name: "u_speed", type: "float", label: "Flow Speed", min: 0.1, max: 3.0, step: 0.05, value: 0.8 },
      { name: "u_scale", type: "float", label: "Caustic Scale", min: 2.0, max: 14.0, step: 0.25, value: 6.0 },
      { name: "u_foam", type: "float", label: "Foam Intensity", min: 0.0, max: 1.5, step: 0.05, value: 0.75 }
    ],
    fragment: `#version 300 es
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec2 u_mouse;
uniform float u_speed;
uniform float u_scale;
uniform float u_foam;

out vec4 fragColor;

vec2 hash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}

float voronoiCaustics(vec2 uv, float t) {
  vec2 g = floor(uv);
  vec2 f = fract(uv);
  float minDist = 1.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 lattice = vec2(float(x), float(y));
      vec2 rnd = hash22(g + lattice);
      vec2 offset = 0.5 + 0.42 * sin(t + 6.2831 * rnd);
      vec2 diff = lattice + offset - f;
      float d = dot(diff, diff);
      minDist = min(minDist, d);
    }
  }
  return pow(clamp(minDist, 0.0, 1.0), 1.6);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;
  vec2 aspectUv = (gl_FragCoord.xy - 0.5 * u_resolution) / u_resolution.y;
  float t = u_time * u_speed;

  // Gentle mouse ripple perturbation
  vec2 m = (u_mouse - 0.5) * vec2(u_resolution.x / u_resolution.y, 1.0);
  float mDist = length(aspectUv - m);
  vec2 ripple = normalize(aspectUv - m + 0.0001) * sin(mDist * 28.0 - t * 4.0) * exp(-mDist * 4.0) * 0.018;

  vec2 p = (aspectUv + ripple) * u_scale;
  float c1 = voronoiCaustics(p + vec2(t * 0.18, t * 0.12), t * 1.1);
  float c2 = voronoiCaustics(p * 1.35 - vec2(t * 0.14, -t * 0.2), t * 0.9);
  float caustics = smoothstep(0.08, 0.65, c1 + c2);

  // Depth gradient + Fresnel edge glow
  vec3 deepColor = vec3(0.03, 0.19, 0.34);
  vec3 shallowColor = vec3(0.06, 0.56, 0.68);
  vec3 col = mix(deepColor, shallowColor, smoothstep(0.0, 1.0, uv.y * 0.8 + 0.15));

  col += vec3(0.38, 0.88, 0.98) * caustics * 0.52;

  // Animated shoreline / crest foam
  float edgeDist = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  float foamWave = smoothstep(0.14, 0.0, edgeDist + caustics * 0.06) * u_foam;
  float fresnel = pow(1.0 - clamp(1.0 - length(aspectUv) * 1.1, 0.0, 1.0), 3.0);
  col = mix(col, vec3(0.92, 0.98, 1.0), clamp(foamWave + fresnel * 0.22, 0.0, 1.0));

  fragColor = vec4(col, 1.0);
}
`
  },
  {
    id: "dissolve-edge",
    name: "Dissolve Edge",
    description: "Multi-octave FBM dissolve effect with glowing multi-stop ember burn edge.",
    tags: ["vfx", "dissolve", "fire", "rpg"],
    uniforms: [
      { name: "u_dissolve", type: "float", label: "Dissolve Amount", min: 0.0, max: 1.0, step: 0.01, value: 0.45 },
      { name: "u_edgeWidth", type: "float", label: "Ember Width", min: 0.02, max: 0.22, step: 0.005, value: 0.09 },
      { name: "u_scale", type: "float", label: "Noise Scale", min: 2.0, max: 12.0, step: 0.25, value: 5.5 }
    ],
    fragment: `#version 300 es
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec2 u_mouse;
uniform float u_dissolve;
uniform float u_edgeWidth;
uniform float u_scale;

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    v += amp * valueNoise(p);
    p *= 2.03;
    amp *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / u_resolution.y;
  float n = fbm(uv * u_scale + vec2(0.0, u_time * 0.12));

  // Animate dissolve gently around slider value + mouse X offset
  float threshold = clamp(u_dissolve + sin(u_time * 0.9) * 0.12 + (u_mouse.x - 0.5) * 0.2, 0.02, 0.98);
  float delta = n - threshold;

  // Base metallic plate pattern
  float grid = smoothstep(0.03, 0.04, abs(fract(uv.x * 6.0) - 0.5)) *
               smoothstep(0.03, 0.04, abs(fract(uv.y * 6.0) - 0.5));
  vec3 surface = mix(vec3(0.11, 0.13, 0.18), vec3(0.22, 0.27, 0.34), grid);
  surface += vec3(0.06, 0.09, 0.14) * (1.0 - length(uv));

  // Glowing ember edge gradient (char -> orange -> white-hot)
  float edgeMask = 1.0 - smoothstep(0.0, u_edgeWidth, delta);
  float hotCore = 1.0 - smoothstep(0.0, u_edgeWidth * 0.35, delta);
  vec3 ember = mix(vec3(0.95, 0.22, 0.03), vec3(1.0, 0.92, 0.55), hotCore) * 1.85;

  float visible = smoothstep(-0.008, 0.008, delta);
  vec3 bg = vec3(0.03, 0.035, 0.05) + vec3(0.15, 0.04, 0.01) * exp(-abs(delta) * 14.0);
  vec3 solid = mix(surface, ember, edgeMask);
  vec3 col = mix(bg, solid, visible);

  fragColor = vec4(col, 1.0);
}
`
  },
  {
    id: "hologram-scan",
    name: "Hologram Scan",
    description: "Sci-fi hologram with crisp scanlines, periodic glitch jitter, chromatic fringe, and Fresnel rim.",
    tags: ["scifi", "ui", "hologram", "glitch"],
    uniforms: [
      { name: "u_scanDensity", type: "float", label: "Scanline Density", min: 40.0, max: 240.0, step: 5.0, value: 120.0 },
      { name: "u_glitch", type: "float", label: "Glitch Strength", min: 0.0, max: 1.0, step: 0.05, value: 0.45 },
      { name: "u_hueShift", type: "float", label: "Cyan-Violet Mix", min: 0.0, max: 1.0, step: 0.05, value: 0.2 }
    ],
    fragment: `#version 300 es
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec2 u_mouse;
uniform float u_scanDensity;
uniform float u_glitch;
uniform float u_hueShift;

out vec4 fragColor;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  return fract(p * (p + p));
}

float sdHoloCore(vec2 p, float t) {
  float ring = abs(length(p) - 0.30) - 0.015;
  float inner = length(p) - (0.16 + 0.02 * sin(t * 3.0));
  float crossBars = min(abs(p.x), abs(p.y)) - 0.008;
  float clippedBars = max(crossBars, length(p) - 0.34);
  return min(min(ring, inner), clippedBars);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;
  vec2 p = (gl_FragCoord.xy - 0.5 * u_resolution) / u_resolution.y;

  // Periodic horizontal glitch bands
  float band = floor(uv.y * 28.0);
  float pulse = step(0.84, hash11(floor(u_time * 6.0) + band * 13.7));
  float jitter = (hash11(band + floor(u_time * 18.0)) - 0.5) * 0.09 * pulse * u_glitch;
  vec2 gp = p + vec2(jitter, 0.0);

  // Chromatic aberration on SDF hologram silhouette
  float dR = sdHoloCore(gp + vec2(0.006, 0.0), u_time);
  float dG = sdHoloCore(gp, u_time);
  float dB = sdHoloCore(gp - vec2(0.006, 0.0), u_time);

  vec3 shape = vec3(
    smoothstep(0.012, -0.004, dR),
    smoothstep(0.012, -0.004, dG),
    smoothstep(0.012, -0.004, dB)
  );
  float glow = exp(-max(dG, 0.0) * 16.0);

  // Scanlines + rolling sweep bar
  float scan = 0.72 + 0.28 * sin(uv.y * u_scanDensity * 3.14159 - u_time * 8.0);
  float sweep = exp(-abs(fract(uv.y - u_time * 0.22) - 0.5) * 28.0);

  vec3 holoTint = mix(vec3(0.08, 0.92, 1.0), vec3(0.68, 0.32, 1.0), u_hueShift + u_mouse.x * 0.2);
  vec3 bg = vec3(0.015, 0.03, 0.055) + holoTint * (0.04 * sweep);
  vec3 col = bg + (shape * 0.9 + glow * 0.45) * holoTint * scan;
  col += holoTint * sweep * 0.35 * (glow + 0.15);

  fragColor = vec4(col, 1.0);
}
`
  },
  {
    id: "retro-crt",
    name: "Retro CRT",
    description: "Barrel-curved CRT screen with RGB aperture-grille phosphor mask, scanlines, and vignette.",
    tags: ["retro", "postprocess", "crt", "arcade"],
    uniforms: [
      { name: "u_curvature", type: "float", label: "Barrel Curvature", min: 0.0, max: 0.35, step: 0.01, value: 0.16 },
      { name: "u_scanline", type: "float", label: "Scanline Depth", min: 0.0, max: 0.6, step: 0.02, value: 0.28 },
      { name: "u_vignette", type: "float", label: "Vignette", min: 0.0, max: 1.0, step: 0.05, value: 0.55 }
    ],
    fragment: `#version 300 es
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec2 u_mouse;
uniform float u_curvature;
uniform float u_scanline;
uniform float u_vignette;

out vec4 fragColor;

vec2 curveUV(vec2 uv, float amount) {
  vec2 centered = uv * 2.0 - 1.0;
  vec2 offset = centered.yx * centered.yx * amount;
  centered += centered * offset;
  return centered * 0.5 + 0.5;
}

vec3 arcadeScene(vec2 uv, float t) {
  // Synthwave sunset & perspective grid
  vec3 sky = mix(vec3(0.08, 0.02, 0.18), vec3(0.95, 0.26, 0.48), smoothstep(0.45, 0.95, 1.0 - uv.y));
  vec2 sunP = uv - vec2(0.5, 0.62);
  sunP.x *= u_resolution.x / u_resolution.y;
  float sun = smoothstep(0.18, 0.17, length(sunP));
  float sunStripes = step(0.25, fract(uv.y * 26.0 - t * 0.6));
  vec3 sunCol = mix(vec3(1.0, 0.85, 0.22), vec3(1.0, 0.25, 0.52), clamp((0.76 - uv.y) * 3.0, 0.0, 1.0));
  vec3 col = mix(sky, sunCol, sun * mix(1.0, sunStripes, smoothstep(0.62, 0.48, uv.y)));

  // Perspective neon ground grid
  float horizon = 0.45;
  if (uv.y < horizon) {
    float depth = 1.0 / max(horizon - uv.y, 0.015);
    float gx = abs(fract((uv.x - 0.5) * depth * 0.9) - 0.5);
    float gz = abs(fract(depth * 0.45 - t * 1.4) - 0.5);
    float line = max(smoothstep(0.06, 0.0, gx), smoothstep(0.06, 0.0, gz));
    vec3 ground = vec3(0.04, 0.01, 0.10) + vec3(0.15, 0.85, 1.0) * line * exp(-depth * 0.05);
    col = ground;
  }
  return col;
}

void main() {
  vec2 rawUv = gl_FragCoord.xy / u_resolution;
  vec2 uv = curveUV(rawUv, u_curvature);

  float inBounds = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  float chroma = 0.0025 + u_mouse.x * 0.003;
  vec3 col = vec3(
    arcadeScene(uv + vec2(chroma, 0.0), u_time).r,
    arcadeScene(uv, u_time).g,
    arcadeScene(uv - vec2(chroma, 0.0), u_time).b
  );

  // Horizontal scanlines
  float scan = 1.0 - u_scanline * (0.5 + 0.5 * sin(uv.y * u_resolution.y * 1.6));
  col *= scan;

  // RGB phosphor triad mask
  float triad = mod(floor(gl_FragCoord.x), 3.0);
  vec3 mask = vec3(
    step(triad, 0.5),
    step(0.5, triad) * step(triad, 1.5),
    step(1.5, triad)
  );
  col *= mix(vec3(1.0), mask * 1.35, 0.24);

  // Corner vignette
  vec2 v = uv * (1.0 - uv);
  float vig = pow(clamp(v.x * v.y * 16.0, 0.0, 1.0), u_vignette);
  col *= vig * inBounds;

  fragColor = vec4(col, 1.0);
}
`
  },
  {
    id: "procedural-planet",
    name: "Procedural Planet",
    description: "Analytic sphere with FBM continents, ocean specular highlight, clouds, and atmospheric scattering.",
    tags: ["space", "planet", "3d", "procedural"],
    uniforms: [
      { name: "u_spin", type: "float", label: "Rotation Speed", min: 0.0, max: 1.5, step: 0.05, value: 0.35 },
      { name: "u_clouds", type: "float", label: "Cloud Cover", min: 0.0, max: 1.0, step: 0.05, value: 0.55 },
      { name: "u_atmo", type: "float", label: "Atmosphere Glow", min: 0.2, max: 2.0, step: 0.05, value: 1.0 }
    ],
    fragment: `#version 300 es
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec2 u_mouse;
uniform float u_spin;
uniform float u_clouds;
uniform float u_atmo;

out vec4 fragColor;

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
    mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),
    u.z
  );
}

float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise3D(p);
    p *= 2.05;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * u_resolution) / u_resolution.y;
  float r = 0.38;
  float d2 = dot(p, p);

  // Starfield background
  vec2 starCell = floor(gl_FragCoord.xy * 0.25);
  float star = step(0.994, hash31(vec3(starCell, 1.0)));
  vec3 col = vec3(0.01, 0.015, 0.035) + vec3(0.85, 0.9, 1.0) * star;

  // Light direction controllable with mouse
  vec3 lightDir = normalize(vec3((u_mouse.x - 0.5) * 2.4 + 0.7, (u_mouse.y - 0.5) * 1.4 + 0.35, 0.8));

  // Outer atmospheric halo
  float halo = exp(-max(length(p) - r, 0.0) * 10.5) * 0.55 * u_atmo;
  col += vec3(0.22, 0.58, 1.0) * halo;

  if (d2 < r * r) {
    float z = sqrt(r * r - d2);
    vec3 n = normalize(vec3(p, z));

    // Rotate planet around Y axis
    float a = u_time * u_spin;
    float ca = cos(a);
    float sa = sin(a);
    vec3 rotN = vec3(n.x * ca + n.z * sa, n.y, -n.x * sa + n.z * ca);

    float elev = fbm3(rotN * 3.4);
    float cloud = smoothstep(1.0 - u_clouds * 0.65, 0.92, fbm3(rotN * 4.8 + vec3(u_time * 0.08, 0.0, 0.0)));

    // Biome palette: ocean -> shore -> forest -> mountain -> polar ice
    vec3 ocean = mix(vec3(0.03, 0.14, 0.36), vec3(0.06, 0.36, 0.62), smoothstep(0.32, 0.52, elev));
    vec3 land = mix(vec3(0.14, 0.44, 0.22), vec3(0.58, 0.52, 0.42), smoothstep(0.56, 0.76, elev));
    vec3 surface = mix(ocean, land, smoothstep(0.50, 0.53, elev));
    surface = mix(surface, vec3(0.92, 0.96, 1.0), smoothstep(0.76, 0.88, abs(rotN.y) + elev * 0.15));
    surface = mix(surface, vec3(0.96, 0.98, 1.0), cloud * 0.85);

    float ndl = max(dot(n, lightDir), 0.0);
    vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));
    float spec = pow(max(dot(n, halfVec), 0.0), 28.0) * (1.0 - smoothstep(0.50, 0.53, elev)) * (1.0 - cloud);

    float rim = pow(1.0 - max(n.z, 0.0), 3.0) * u_atmo;
    vec3 lit = surface * (0.08 + ndl * 1.1) + vec3(0.75, 0.88, 1.0) * spec * 0.65;
    lit += vec3(0.24, 0.62, 1.0) * rim * (0.25 + ndl * 0.75);
    col = lit;
  }

  fragColor = vec4(col, 1.0);
}
`
  },
  {
    id: "plasma-portal",
    name: "Plasma Portal",
    description: "Domain-warped FBM energy vortex with polar swirl, electric core, and pulsing palette.",
    tags: ["vfx", "portal", "magic", "fbm"],
    uniforms: [
      { name: "u_swirl", type: "float", label: "Vortex Swirl", min: 0.5, max: 6.0, step: 0.1, value: 2.8 },
      { name: "u_energy", type: "float", label: "Energy Boost", min: 0.4, max: 2.0, step: 0.05, value: 1.15 },
      { name: "u_speed", type: "float", label: "Pulse Speed", min: 0.2, max: 2.5, step: 0.05, value: 1.0 }
    ],
    fragment: `#version 300 es
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec2 u_mouse;
uniform float u_swirl;
uniform float u_energy;
uniform float u_speed;

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.02;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * u_resolution) / u_resolution.y;
  p -= (u_mouse - 0.5) * 0.15;
  float t = u_time * u_speed;

  float r = length(p);
  float angle = atan(p.y, p.x);

  // Polar swirl domain warp
  float twist = angle + u_swirl / (r + 0.28) - t * 0.9;
  vec2 swirled = vec2(cos(twist), sin(twist)) * r * 3.5;

  float q = fbm(swirled + vec2(t * 0.25, -t * 0.2));
  float f = fbm(swirled + vec2(q * 2.4, -q * 1.9) + t * 0.15);

  float ring = exp(-abs(r - 0.28) * 9.5);
  float core = exp(-r * 6.5);

  vec3 c1 = vec3(0.18, 0.04, 0.42);
  vec3 c2 = vec3(0.08, 0.72, 0.98);
  vec3 c3 = vec3(0.98, 0.34, 0.82);

  vec3 col = mix(c1, c2, clamp(f * 1.3, 0.0, 1.0));
  col = mix(col, c3, clamp(q * ring * 1.8, 0.0, 1.0));
  col *= (ring * 1.45 + exp(-r * 2.8) * 0.85) * u_energy;
  col += vec3(0.85, 0.95, 1.0) * core * 1.25;

  fragColor = vec4(col, 1.0);
}
`
  }
];

export function getPreset(id) {
  return PRESETS.find((p) => p.id === id) || null;
}
