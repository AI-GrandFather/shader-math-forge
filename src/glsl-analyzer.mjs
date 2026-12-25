// GLSL ES 3.00 Lexer, Static Analyzer, Mobile GPU Linter & Cost Profiler
// Zero external dependencies — pure ESM Node.js 20+

export const GLSL_KEYWORDS = new Set([
  "in", "out", "inout", "uniform", "const", "flat", "smooth", "centroid",
  "layout", "precision", "highp", "mediump", "lowp", "invariant",
  "struct", "if", "else", "for", "while", "do", "switch", "case", "default",
  "break", "continue", "return", "discard", "true", "false", "void"
]);

export const GLSL_TYPES = new Set([
  "float", "int", "uint", "bool",
  "vec2", "vec3", "vec4",
  "ivec2", "ivec3", "ivec4",
  "uvec2", "uvec3", "uvec4",
  "bvec2", "bvec3", "bvec4",
  "mat2", "mat3", "mat4",
  "mat2x2", "mat2x3", "mat2x4",
  "mat3x2", "mat3x3", "mat3x4",
  "mat4x2", "mat4x3", "mat4x4",
  "sampler2D", "sampler3D", "samplerCube", "sampler2DArray",
  "sampler2DShadow", "samplerCubeShadow", "sampler2DArrayShadow",
  "isampler2D", "isampler3D", "isamplerCube", "isampler2DArray",
  "usampler2D", "usampler3D", "usamplerCube", "usampler2DArray"
]);

export const TRANSCENDENTAL_FUNCS = new Set([
  "pow", "sin", "cos", "tan", "asin", "acos", "atan",
  "sinh", "cosh", "tanh", "asinh", "acosh", "atanh",
  "exp", "exp2", "log", "log2",
  "sqrt", "inversesqrt", "normalize", "length", "distance"
]);

export const TEXTURE_FUNCS = new Set([
  "texture", "textureProj", "textureLod", "textureOffset",
  "texelFetch", "texelFetchOffset", "textureProjOffset",
  "textureLodOffset", "textureProjLod", "textureProjLodOffset",
  "textureGrad", "textureGradOffset", "textureProjGrad", "textureProjGradOffset"
]);

export const CHEAP_BUILTINS = new Set([
  "abs", "sign", "floor", "trunc", "round", "roundEven", "ceil", "fract",
  "mod", "min", "max", "clamp", "mix", "step", "smoothstep",
  "dot", "cross", "reflect", "refract", "faceforward",
  "matrixCompMult", "outerProduct", "transpose", "determinant", "inverse",
  "lessThan", "lessThanEqual", "greaterThan", "greaterThanEqual",
  "equal", "notEqual", "any", "all", "not",
  "dFdx", "dFdy", "fwidth", "radians", "degrees"
]);

const MULTI_CHAR_OPS = new Set([
  "<<=", ">>=",
  "++", "--", "<=", ">=", "==", "!=", "&&", "||", "^^",
  "<<", ">>", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^="
]);

const SINGLE_CHAR_OPS = new Set([
  "+", "-", "*", "/", "%", "=", "<", ">", "!", "&", "|", "^", "~"
]);

const PUNCT_CHARS = new Set([
  "(", ")", "{", "}", "[", "]", ";", ",", ".", "?", ":"
]);

function isIdentStart(ch) {
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
}

function isIdentPart(ch) {
  const c = ch.charCodeAt(0);
  return isIdentStart(ch) || (c >= 48 && c <= 57);
}

function isDigit(ch) {
  const c = ch.charCodeAt(0);
  return c >= 48 && c <= 57;
}

function isHexDigit(ch) {
  const c = ch.charCodeAt(0);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
}

/**
 * Tokenize GLSL ES 3.00 source into structured tokens with exact 1-based line & col.
 */
export function tokenize(source) {
  const tokens = [];
  const len = source.length;
  let i = 0;
  let line = 1;
  let col = 1;

  const advance = () => {
    const ch = source[i++];
    if (ch === "\n") {
      line++;
      col = 1;
    } else {
      col++;
    }
    return ch;
  };

  while (i < len) {
    const ch = source[i];

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      advance();
      continue;
    }

    const startLine = line;
    const startCol = col;
    const startOffset = i;

    // Single-line comment
    if (ch === "/" && source[i + 1] === "/") {
      let text = "";
      while (i < len && source[i] !== "\n") {
        text += advance();
      }
      tokens.push({ kind: "comment", value: text, line: startLine, col: startCol, offset: startOffset });
      continue;
    }

    // Block comment
    if (ch === "/" && source[i + 1] === "*") {
      let text = advance() + advance();
      let closed = false;
      while (i < len) {
        if (source[i] === "*" && source[i + 1] === "/") {
          text += advance() + advance();
          closed = true;
          break;
        }
        text += advance();
      }
      tokens.push({
        kind: "comment",
        value: text,
        unterminated: !closed,
        line: startLine,
        col: startCol,
        offset: startOffset
      });
      continue;
    }

    // Preprocessor directive (#...)
    if (ch === "#") {
      let text = "";
      while (i < len) {
        if (source[i] === "\\" && (source[i + 1] === "\n" || (source[i + 1] === "\r" && source[i + 2] === "\n"))) {
          text += advance();
          if (source[i] === "\r") text += advance();
          if (source[i] === "\n") text += advance();
          continue;
        }
        if (source[i] === "\n") break;
        text += advance();
      }
      tokens.push({ kind: "preprocessor", value: text.trim(), line: startLine, col: startCol, offset: startOffset });
      continue;
    }

    // Number (hex, float, int/uint)
    if (isDigit(ch) || (ch === "." && i + 1 < len && isDigit(source[i + 1]))) {
      let text = "";
      if (ch === "0" && (source[i + 1] === "x" || source[i + 1] === "X")) {
        text += advance() + advance();
        while (i < len && isHexDigit(source[i])) text += advance();
        if (i < len && (source[i] === "u" || source[i] === "U")) text += advance();
      } else {
        let hasDot = false;
        while (i < len && isDigit(source[i])) text += advance();
        if (i < len && source[i] === ".") {
          hasDot = true;
          text += advance();
          while (i < len && isDigit(source[i])) text += advance();
        }
        if (i < len && (source[i] === "e" || source[i] === "E")) {
          hasDot = true;
          text += advance();
          if (i < len && (source[i] === "+" || source[i] === "-")) text += advance();
          while (i < len && isDigit(source[i])) text += advance();
        }
        if (i < len) {
          if (hasDot && (source[i] === "f" || source[i] === "F")) text += advance();
          else if (!hasDot && (source[i] === "u" || source[i] === "U")) text += advance();
        }
      }
      tokens.push({ kind: "number", value: text, line: startLine, col: startCol, offset: startOffset });
      continue;
    }

    // Identifier / Keyword / Type
    if (isIdentStart(ch)) {
      let text = "";
      while (i < len && isIdentPart(source[i])) text += advance();
      let kind = "ident";
      if (GLSL_TYPES.has(text)) kind = "type";
      else if (GLSL_KEYWORDS.has(text)) kind = "keyword";
      tokens.push({ kind, value: text, line: startLine, col: startCol, offset: startOffset });
      continue;
    }

    // 3-char operator
    const three = source.slice(i, i + 3);
    if (MULTI_CHAR_OPS.has(three)) {
      advance(); advance(); advance();
      tokens.push({ kind: "op", value: three, line: startLine, col: startCol, offset: startOffset });
      continue;
    }

    // 2-char operator
    const two = source.slice(i, i + 2);
    if (MULTI_CHAR_OPS.has(two)) {
      advance(); advance();
      tokens.push({ kind: "op", value: two, line: startLine, col: startCol, offset: startOffset });
      continue;
    }

    // Punctuation
    if (PUNCT_CHARS.has(ch)) {
      advance();
      tokens.push({ kind: "punct", value: ch, line: startLine, col: startCol, offset: startOffset });
      continue;
    }

    // Single-char operator
    if (SINGLE_CHAR_OPS.has(ch)) {
      advance();
      tokens.push({ kind: "op", value: ch, line: startLine, col: startCol, offset: startOffset });
      continue;
    }

    // Unknown char
    advance();
    tokens.push({ kind: "unknown", value: ch, line: startLine, col: startCol, offset: startOffset });
  }

  return tokens;
}

function findMatchingDelim(codeTokens, openIdx, openChar, closeChar) {
  let depth = 0;
  for (let i = openIdx; i < codeTokens.length; i++) {
    const v = codeTokens[i].value;
    if (v === openChar) depth++;
    else if (v === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseIntConstant(tok, defines) {
  if (!tok) return null;
  if (tok.kind === "number") {
    const cleaned = tok.value.replace(/[uUfF]$/, "");
    const n = cleaned.startsWith("0x") || cleaned.startsWith("0X")
      ? parseInt(cleaned, 16)
      : Number(cleaned);
    return Number.isFinite(n) ? Math.floor(n) : null;
  }
  if (tok.kind === "ident" && defines.has(tok.value)) {
    const raw = defines.get(tok.value);
    const n = Number(raw);
    return Number.isFinite(n) ? Math.floor(n) : null;
  }
  return null;
}

/**
 * Analyze a GLSL ES 3.00 shader: returns symbols, diagnostics, and mobile GPU cost profile.
 */
export function analyzeGLSL(source, options = {}) {
  const tokens = tokenize(source);
  const diagnostics = [];

  // Check unterminated comments
  for (const tok of tokens) {
    if (tok.kind === "comment" && tok.unterminated) {
      diagnostics.push({
        rule: "unterminated-comment",
        severity: "error",
        line: tok.line,
        col: tok.col,
        message: "Unterminated block comment /* ... */.",
        hint: "Close the block comment with */."
      });
    }
  }

  // Preprocessor parsing
  const directives = [];
  const defines = new Map();
  let versionDirective = null;
  let firstNonCommentToken = null;

  for (const tok of tokens) {
    if (tok.kind === "comment") continue;
    if (!firstNonCommentToken) firstNonCommentToken = tok;
    if (tok.kind === "preprocessor") {
      directives.push(tok);
      const body = tok.value.slice(1).trim();
      const parts = body.split(/\s+/);
      const cmd = parts[0];
      if (cmd === "version") {
        versionDirective = {
          raw: tok.value,
          version: parts[1] || "",
          profile: parts[2] || "",
          line: tok.line,
          col: tok.col,
          isFirst: tok === firstNonCommentToken
        };
      } else if (cmd === "define" && parts.length >= 3) {
        defines.set(parts[1], parts.slice(2).join(" ").replace(/\/\/.*$/, "").trim());
      }
    }
  }

  // Code tokens (strip comments & preprocessor)
  const code = tokens.filter((t) => t.kind !== "comment" && t.kind !== "preprocessor");

  // Detect stage
  let stage = options.stage || "auto";
  if (stage === "auto") {
    const hasGlPosition = code.some((t) => t.kind === "ident" && t.value === "gl_Position");
    const hasGlFrag = code.some((t) => t.kind === "ident" && (t.value === "gl_FragCoord" || t.value === "gl_FragDepth"));
    const hasDiscard = code.some((t) => t.kind === "keyword" && t.value === "discard");
    stage = hasGlPosition && !hasGlFrag && !hasDiscard ? "vertex" : "fragment";
  }

  // 1. Check #version 300 es
  if (!versionDirective) {
    diagnostics.push({
      rule: "missing-version",
      severity: "error",
      line: 1,
      col: 1,
      message: "Missing #version 300 es directive.",
      hint: "Add '#version 300 es' on the first line for WebGL2 / GLSL ES 3.00."
    });
  } else if (versionDirective.version !== "300" || versionDirective.profile !== "es") {
    diagnostics.push({
      rule: "missing-version",
      severity: "error",
      line: versionDirective.line,
      col: versionDirective.col,
      message: `Expected '#version 300 es', found '${versionDirective.raw}'.`,
      hint: "WebGL2 requires '#version 300 es' as the shader version directive."
    });
  } else if (!versionDirective.isFirst) {
    diagnostics.push({
      rule: "version-not-first",
      severity: "error",
      line: versionDirective.line,
      col: versionDirective.col,
      message: "'#version 300 es' must appear before any other code or directives.",
      hint: "Move '#version 300 es' to line 1."
    });
  }

  // 2. Check delimiter balance
  const delimStack = [];
  const openToClose = { "{": "}", "(": ")", "[": "]" };
  const closeToOpen = { "}": "{", ")": "(", "]": "[" };
  for (const tok of code) {
    if (tok.kind === "punct" && openToClose[tok.value]) {
      delimStack.push(tok);
    } else if (tok.kind === "punct" && closeToOpen[tok.value]) {
      const top = delimStack[delimStack.length - 1];
      if (!top || top.value !== closeToOpen[tok.value]) {
        diagnostics.push({
          rule: "unbalanced-delimiters",
          severity: "error",
          line: tok.line,
          col: tok.col,
          message: `Unexpected closing '${tok.value}' without matching '${closeToOpen[tok.value]}'.`,
          hint: "Check braces, parentheses, and brackets for balance."
        });
      } else {
        delimStack.pop();
      }
    }
  }
  for (const unclosed of delimStack) {
    diagnostics.push({
      rule: "unbalanced-delimiters",
      severity: "error",
      line: unclosed.line,
      col: unclosed.col,
      message: `Unclosed '${unclosed.value}' (expected matching '${openToClose[unclosed.value]}').`,
      hint: "Close all opened braces, parentheses, and brackets."
    });
  }

  // 3. Extract top-level declarations: precision, uniform, in, out, structs, functions
  const precisions = [];
  const uniforms = [];
  const inputs = [];
  const outputs = [];
  const structs = [];
  const functions = [];
  const structNames = new Set();

  let i = 0;
  let braceDepth = 0;

  while (i < code.length) {
    const tok = code[i];

    if (tok.kind === "punct" && tok.value === "{") {
      braceDepth++;
      i++;
      continue;
    }
    if (tok.kind === "punct" && tok.value === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
      i++;
      continue;
    }

    if (braceDepth !== 0) {
      i++;
      continue;
    }

    // precision <qual> <type>;
    if (tok.kind === "keyword" && tok.value === "precision") {
      const qual = code[i + 1];
      const typ = code[i + 2];
      if (qual && typ) {
        precisions.push({
          qualifier: qual.value,
          type: typ.value,
          line: tok.line,
          col: tok.col
        });
      }
      while (i < code.length && code[i].value !== ";") i++;
      i++;
      continue;
    }

    // struct Name { ... };
    if (tok.kind === "keyword" && tok.value === "struct") {
      const nameTok = code[i + 1];
      if (nameTok && nameTok.kind === "ident") {
        structNames.add(nameTok.value);
        structs.push({ name: nameTok.value, line: nameTok.line, col: nameTok.col });
      }
      const openBrace = code.findIndex((t, idx) => idx > i && t.value === "{");
      if (openBrace !== -1) {
        const closeBrace = findMatchingDelim(code, openBrace, "{", "}");
        i = closeBrace !== -1 ? closeBrace + 1 : i + 1;
      } else {
        i++;
      }
      continue;
    }

    // Skip optional layout(...)
    let j = i;
    if (code[j]?.kind === "keyword" && code[j].value === "layout") {
      j++;
      if (code[j]?.value === "(") {
        const end = findMatchingDelim(code, j, "(", ")");
        j = end !== -1 ? end + 1 : j + 1;
      }
    }

    // Collect storage / interpolation / precision qualifiers
    const qualifiers = [];
    while (
      j < code.length &&
      code[j].kind === "keyword" &&
      ["uniform", "in", "out", "flat", "smooth", "centroid", "const", "invariant", "highp", "mediump", "lowp"].includes(code[j].value)
    ) {
      qualifiers.push(code[j].value);
      j++;
    }

    const typeTok = code[j];
    const isType =
      typeTok &&
      (typeTok.kind === "type" ||
        (typeTok.kind === "keyword" && typeTok.value === "void") ||
        (typeTok.kind === "ident" && structNames.has(typeTok.value)));

    if (isType && code[j + 1]?.kind === "ident") {
      const nameTok = code[j + 1];
      const afterName = code[j + 2];

      // Function definition or prototype: type name( ... ) { ... } or ;
      if (afterName && afterName.value === "(") {
        const closeParen = findMatchingDelim(code, j + 2, "(", ")");
        if (closeParen !== -1) {
          const nextTok = code[closeParen + 1];
          // Parse parameter names
          const params = [];
          for (let p = j + 3; p < closeParen; p++) {
            if (code[p].kind === "ident" && (code[p + 1]?.value === "," || code[p + 1]?.value === ")" || code[p + 1]?.value === "[")) {
              params.push(code[p].value);
            }
          }
          if (nextTok && nextTok.value === "{") {
            const closeBrace = findMatchingDelim(code, closeParen + 1, "{", "}");
            functions.push({
              name: nameTok.value,
              returnType: typeTok.value,
              params,
              line: nameTok.line,
              col: nameTok.col,
              bodyStart: closeParen + 1,
              bodyEnd: closeBrace !== -1 ? closeBrace : code.length - 1
            });
            i = closeBrace !== -1 ? closeBrace + 1 : code.length;
            continue;
          } else {
            // Prototype
            while (i < code.length && code[i].value !== ";") i++;
            i++;
            continue;
          }
        }
      }

      // Uniform / in / out variable declarations (may have comma-separated names)
      const storage = qualifiers.find((q) => q === "uniform" || q === "in" || q === "out");
      if (storage) {
        let k = j + 1;
        while (k < code.length && code[k].value !== ";") {
          if (code[k].kind === "ident") {
            const decl = {
              name: code[k].value,
              type: typeTok.value,
              qualifiers,
              line: code[k].line,
              col: code[k].col,
              tokenIndex: k
            };
            if (storage === "uniform") uniforms.push(decl);
            else if (storage === "in") inputs.push(decl);
            else if (storage === "out") outputs.push(decl);
            k++;
            // Skip array brackets or initializer
            while (k < code.length && code[k].value !== "," && code[k].value !== ";") {
              if (code[k].value === "(") {
                const c = findMatchingDelim(code, k, "(", ")");
                k = c !== -1 ? c + 1 : k + 1;
              } else {
                k++;
              }
            }
            if (code[k]?.value === ",") k++;
          } else {
            k++;
          }
        }
        i = k + 1;
        continue;
      }
    }

    i++;
  }

  // 4. Fragment shader float precision check
  const hasFloatPrecision = precisions.some((p) => p.type === "float");
  if (stage === "fragment" && !hasFloatPrecision) {
    diagnostics.push({
      rule: "missing-float-precision",
      severity: "error",
      line: versionDirective ? versionDirective.line + 1 : 1,
      col: 1,
      message: "Fragment shader is missing a default float precision qualifier.",
      hint: "Add 'precision highp float;' or 'precision mediump float;' near the top to avoid iOS/Android WebGL2 compile failures."
    });
  }

  // 5. Walk function bodies for unused symbols, loop analysis, and GPU cost model
  const referencedIdents = new Set();
  const calledFunctions = new Set();

  let aluOps = 0;
  let transcendentals = 0;
  let textureFetches = 0;
  let branches = 0;
  let discards = 0;
  let loopCount = 0;
  let maxLoopDepth = 0;

  const inputNames = new Set(inputs.map((inp) => inp.name));

  // Helper to analyze a token range with loop context
  function analyzeRange(start, end, loopStack) {
    const multiplier = loopStack.reduce((acc, l) => acc * l.iters, 1);

    let idx = start;
    while (idx <= end && idx < code.length) {
      const t = code[idx];

      // Track identifier references (skip field access .xyz)
      if (t.kind === "ident" && code[idx - 1]?.value !== ".") {
        referencedIdents.add(t.value);
        if (code[idx + 1]?.value === "(") {
          calledFunctions.add(t.value);
        }
      }

      // Detect loops: for (...) { ... } or while (...) { ... } or do { ... } while (...)
      if (t.kind === "keyword" && (t.value === "for" || t.value === "while" || t.value === "do")) {
        loopCount++;
        const nextDepth = loopStack.length + 1;
        if (nextDepth > maxLoopDepth) maxLoopDepth = nextDepth;

        if (t.value === "for") {
          const openParen = idx + 1;
          const closeParen = code[openParen]?.value === "("
            ? findMatchingDelim(code, openParen, "(", ")")
            : -1;

          let estIters = 8;
          let isConstantBound = false;

          if (closeParen !== -1) {
            // Inspect for(init; cond; step)
            const header = code.slice(openParen + 1, closeParen);
            const semi1 = header.findIndex((h) => h.value === ";");
            const semi2 = header.findIndex((h, hi) => hi > semi1 && h.value === ";");
            const initSlice = semi1 !== -1 ? header.slice(0, semi1) : [];
            const condSlice = semi1 !== -1 && semi2 !== -1 ? header.slice(semi1 + 1, semi2) : [];

            // Reference idents in header
            for (const h of header) {
              if (h.kind === "ident") referencedIdents.add(h.value);
            }

            // Look for constant bound like i < 16 or i <= 8
            const cmpIdx = condSlice.findIndex((c) => ["<", "<=", ">", ">="].includes(c.value));
            if (cmpIdx !== -1) {
              const rhs = condSlice[cmpIdx + 1];
              const lhs = condSlice[cmpIdx - 1];
              const boundVal = parseIntConstant(rhs, defines) ?? parseIntConstant(lhs, defines);
              if (boundVal !== null && boundVal >= 0) {
                isConstantBound = true;
                // Try to extract init value
                const eqIdx = initSlice.findIndex((x) => x.value === "=");
                const initVal = eqIdx !== -1 ? (parseIntConstant(initSlice[eqIdx + 1], defines) ?? 0) : 0;
                const op = condSlice[cmpIdx].value;
                let count = Math.abs(boundVal - initVal);
                if (op === "<=" || op === ">=") count += 1;
                estIters = Math.max(1, Math.min(count, 256));
              }
            }
          }

          if (!isConstantBound) {
            diagnostics.push({
              rule: "unbounded-loop",
              severity: "warn",
              line: t.line,
              col: t.col,
              message: "Loop bound is not a compile-time constant integer.",
              hint: "Use a constant integer or #define bound so mobile GPU compilers can unroll or schedule the loop safely."
            });
          }

          const bodyStart = closeParen !== -1 ? closeParen + 1 : idx + 1;
          let bodyEnd = bodyStart;
          if (code[bodyStart]?.value === "{") {
            const cb = findMatchingDelim(code, bodyStart, "{", "}");
            bodyEnd = cb !== -1 ? cb : end;
          } else {
            while (bodyEnd <= end && code[bodyEnd]?.value !== ";") bodyEnd++;
          }

          analyzeRange(bodyStart + (code[bodyStart]?.value === "{" ? 1 : 0), bodyEnd, [
            ...loopStack,
            { kind: "for", iters: estIters, line: t.line }
          ]);
          idx = bodyEnd + 1;
          continue;
        }

        if (t.value === "while") {
          diagnostics.push({
            rule: "unbounded-loop",
            severity: "warn",
            line: t.line,
            col: t.col,
            message: "'while' loop has dynamic termination condition.",
            hint: "Prefer a bounded 'for' loop with a constant upper limit on mobile GPUs."
          });
          const openParen = idx + 1;
          const closeParen = code[openParen]?.value === "("
            ? findMatchingDelim(code, openParen, "(", ")")
            : -1;
          const bodyStart = closeParen !== -1 ? closeParen + 1 : idx + 1;
          let bodyEnd = bodyStart;
          if (code[bodyStart]?.value === "{") {
            const cb = findMatchingDelim(code, bodyStart, "{", "}");
            bodyEnd = cb !== -1 ? cb : end;
          } else {
            while (bodyEnd <= end && code[bodyEnd]?.value !== ";") bodyEnd++;
          }
          analyzeRange(bodyStart + (code[bodyStart]?.value === "{" ? 1 : 0), bodyEnd, [
            ...loopStack,
            { kind: "while", iters: 8, line: t.line }
          ]);
          idx = bodyEnd + 1;
          continue;
        }

        if (t.value === "do") {
          diagnostics.push({
            rule: "unbounded-loop",
            severity: "warn",
            line: t.line,
            col: t.col,
            message: "'do-while' loop has dynamic termination condition.",
            hint: "Prefer a bounded 'for' loop with a constant upper limit on mobile GPUs."
          });
          const bodyStart = idx + 1;
          let bodyEnd = bodyStart;
          if (code[bodyStart]?.value === "{") {
            const cb = findMatchingDelim(code, bodyStart, "{", "}");
            bodyEnd = cb !== -1 ? cb : end;
          }
          analyzeRange(bodyStart + 1, bodyEnd, [
            ...loopStack,
            { kind: "do", iters: 8, line: t.line }
          ]);
          idx = bodyEnd + 1;
          continue;
        }
      }

      // Dynamic branching inside loop
      if (t.kind === "keyword" && t.value === "if") {
        branches += multiplier;
        if (stage === "fragment" && loopStack.length > 0) {
          diagnostics.push({
            rule: "branch-in-loop",
            severity: "warn",
            line: t.line,
            col: t.col,
            message: `Dynamic 'if' branch inside a loop (depth ${loopStack.length}) in fragment shader.`,
            hint: "Replace dynamic branching with branchless step()/mix()/smoothstep() to prevent warp divergence on mobile GPUs."
          });
        }
      }

      // Ternary counts as light branch/select
      if (t.kind === "punct" && t.value === "?") {
        branches += multiplier;
      }

      // Discard
      if (t.kind === "keyword" && t.value === "discard") {
        discards += multiplier;
        diagnostics.push({
          rule: "discard-in-fragment",
          severity: "info",
          line: t.line,
          col: t.col,
          message: "'discard' disables Early-Z / Hidden Surface Removal on mobile tile GPUs.",
          hint: "If possible, alpha-blend or alpha-clip only on small screen-space regions."
        });
      }

      // Function calls: transcendentals, texture fetches, cheap builtins
      if (t.kind === "ident" && code[idx + 1]?.value === "(") {
        const fnName = t.value;

        if (TRANSCENDENTAL_FUNCS.has(fnName)) {
          transcendentals += multiplier;
          if (loopStack.length > 0) {
            diagnostics.push({
              rule: "transcendental-in-loop",
              severity: "warn",
              line: t.line,
              col: t.col,
              message: `Expensive transcendental '${fnName}()' called inside loop (depth ${loopStack.length}).`,
              hint: "Hoist invariant math outside the loop or use polynomial/dot-product approximations."
            });
          }
        } else if (TEXTURE_FUNCS.has(fnName)) {
          textureFetches += multiplier;
          // Inspect UV argument (2nd argument of texture(sampler, uv, ...))
          const closeParen = findMatchingDelim(code, idx + 1, "(", ")");
          if (closeParen !== -1) {
            const args = code.slice(idx + 2, closeParen);
            // Find first top-level comma
            let pDepth = 0;
            let commaIdx = -1;
            for (let a = 0; a < args.length; a++) {
              if (args[a].value === "(") pDepth++;
              else if (args[a].value === ")") pDepth--;
              else if (args[a].value === "," && pDepth === 0) {
                commaIdx = a;
                break;
              }
            }
            const uvTokens = commaIdx !== -1 ? args.slice(commaIdx + 1) : [];
            const isSimpleVarying =
              uvTokens.length === 1 &&
              uvTokens[0].kind === "ident" &&
              inputNames.has(uvTokens[0].value);
            const hasMathInUv = uvTokens.some((u) => u.kind === "op" || (u.kind === "ident" && uvTokens[uvTokens.indexOf(u) + 1]?.value === "("));

            if (loopStack.length > 0 && (hasMathInUv || !isSimpleVarying)) {
              diagnostics.push({
                rule: "dependent-texture-read",
                severity: "warn",
                line: t.line,
                col: t.col,
                message: `Dependent texture read '${fnName}()' with computed UV inside loop.`,
                hint: "Computed UVs inside loops stall texture pre-fetch on mobile GPUs; precompute offsets or reduce tap count."
              });
            }
          }
        } else if (CHEAP_BUILTINS.has(fnName)) {
          aluOps += 2 * multiplier;
        }
      }

      // Arithmetic ALU ops
      if (t.kind === "op" && ["+", "-", "*", "/", "%", "+=", "-=", "*=", "/="].includes(t.value)) {
        aluOps += (t.value === "/" || t.value === "/=" ? 3 : 1) * multiplier;
      }

      idx++;
    }
  }

  for (const fn of functions) {
    analyzeRange(fn.bodyStart + 1, fn.bodyEnd - 1, []);
  }

  // 6. Unused uniforms
  for (const u of uniforms) {
    if (!referencedIdents.has(u.name)) {
      diagnostics.push({
        rule: "unused-uniform",
        severity: "warn",
        line: u.line,
        col: u.col,
        message: `Uniform '${u.name}' (${u.type}) is declared but never used.`,
        hint: "Remove unused uniforms to keep uniform buffers lean."
      });
    }
  }

  // 7. Unused helper functions
  for (const fn of functions) {
    if (fn.name !== "main" && !calledFunctions.has(fn.name)) {
      diagnostics.push({
        rule: "unused-function",
        severity: "warn",
        line: fn.line,
        col: fn.col,
        message: `Helper function '${fn.name}()' is defined but never called.`,
        hint: "Remove dead helper functions to reduce shader compile time."
      });
    }
  }

  // Sort diagnostics by line, then col
  diagnostics.sort((a, b) => a.line - b.line || a.col - b.col);

  // Mobile GPU Cost Model (1080p @ 60fps reference)
  const estimatedCycles = Math.round(
    aluOps * 1 +
    transcendentals * 6 +
    textureFetches * 12 +
    branches * 3 +
    discards * 4
  );

  let tier = "A";
  let tierSummary = "Excellent for 60fps @ 1080p on mid-range mobile GPUs.";
  if (estimatedCycles > 650) {
    tier = "F";
    tierSummary = "Very heavy fragment cost; likely drops below 30fps fullscreen on mobile.";
  } else if (estimatedCycles > 350) {
    tier = "D";
    tierSummary = "Heavy fragment cost; consider reducing loop iterations or transcendentals.";
  } else if (estimatedCycles > 180) {
    tier = "C";
    tierSummary = "Moderate fragment cost; fine for partial-screen effects, watch thermal throttling fullscreen.";
  } else if (estimatedCycles > 80) {
    tier = "B";
    tierSummary = "Good mobile performance; comfortably hits 60fps on modern iOS/Android GPUs.";
  }

  // Rough % of 16.6ms fullscreen 1080p mobile fragment budget (~500 cycles = 100%)
  const estimatedFrameBudgetPct = Math.min(200, Math.round((estimatedCycles / 500) * 100));

  const errorCount = diagnostics.filter((d) => d.severity === "error").length;
  const warnCount = diagnostics.filter((d) => d.severity === "warn").length;
  const infoCount = diagnostics.filter((d) => d.severity === "info").length;

  return {
    stage,
    version: versionDirective ? versionDirective.raw : null,
    precisions,
    uniforms,
    inputs,
    outputs,
    structs,
    functions: functions.map(({ name, returnType, params, line, col }) => ({ name, returnType, params, line, col })),
    tokenCount: tokens.length,
    diagnostics,
    summary: {
      errors: errorCount,
      warnings: warnCount,
      infos: infoCount,
      passed: errorCount === 0
    },
    profile: {
      aluOps,
      transcendentals,
      textureFetches,
      branches,
      discards,
      loops: loopCount,
      maxLoopDepth,
      estimatedCycles,
      estimatedFrameBudgetPct,
      tier,
      tierSummary
    }
  };
}
