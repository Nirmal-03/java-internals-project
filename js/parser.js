/* ============================================================
 * parser.js — lightweight Java source parser.
 * Not a full Java compiler — extracts structural info needed
 * for the JVM internal-flow simulation:
 *   - classes (name, static fields, instance fields, methods)
 *   - methods (name, params, body statements with line numbers)
 *   - statements: variable decl, assignment, method call,
 *     new object, return, if/else, for/while loops, print,
 *     thread create/start, throw, try/catch.
 * ============================================================ */
(function (global) {
  'use strict';

  const PRIMITIVES = new Set(['int', 'long', 'short', 'byte', 'float', 'double', 'boolean', 'char']);

  function stripComments(src) {
    return src
      .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
      .replace(/\/\/[^\n]*/g, m => m.replace(/[^\n]/g, ' '));
  }

  // Find line number (1-based) of an index in source.
  function lineOf(src, idx) {
    let n = 1;
    for (let i = 0; i < idx && i < src.length; i++) if (src[i] === '\n') n++;
    return n;
  }

  // Find matching closing brace for a '{' at index openIdx.
  function matchBrace(src, openIdx) {
    let depth = 0;
    for (let i = openIdx; i < src.length; i++) {
      const c = src[i];
      if (c === '"' || c === "'") {
        // skip string/char literal
        const q = c; i++;
        while (i < src.length && src[i] !== q) { if (src[i] === '\\') i++; i++; }
      } else if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) return i; }
    }
    return -1;
  }

  // Split a body into top-level statements (by ';' and block boundaries).
  function splitStatements(body, baseLine, src, baseIdx) {
    const stmts = [];
    let i = 0, start = 0, depth = 0;
    while (i < body.length) {
      const c = body[i];
      if (c === '"' || c === "'") {
        const q = c; i++;
        while (i < body.length && body[i] !== q) { if (body[i] === '\\') i++; i++; }
        i++; continue;
      }
      if (c === '{') {
        // capture preceding header (if/for/while/else/try) + block as one statement
        const headerStart = start;
        const blockOpen = i;
        const blockClose = matchBrace(body, blockOpen);
        if (blockClose < 0) break;
        const text = body.substring(headerStart, blockClose + 1).trim();
        if (text) {
          stmts.push({
            text,
            line: baseLine + countLines(body, 0, headerStart),
            isBlock: true,
            header: body.substring(headerStart, blockOpen).trim(),
            block: body.substring(blockOpen + 1, blockClose),
            blockBaseLine: baseLine + countLines(body, 0, blockOpen + 1),
          });
        }
        i = blockClose + 1;
        // skip trailing 'else' / 'catch' / 'finally' attached to this block
        let j = i;
        while (j < body.length && /\s/.test(body[j])) j++;
        const rest = body.substring(j);
        const m = rest.match(/^(else\s+if\b|else\b|catch\s*\([^)]*\)|finally\b)/);
        if (m) {
          // re-include into previous stmt (rough)
          const last = stmts[stmts.length - 1];
          // find next block
          const nextBraceIdx = body.indexOf('{', j);
          if (nextBraceIdx >= 0) {
            const close2 = matchBrace(body, nextBraceIdx);
            if (close2 > 0) {
              last.text = body.substring(headerStart, close2 + 1).trim();
              i = close2 + 1;
            }
          }
        }
        start = i;
        continue;
      }
      if (c === ';' && depth === 0) {
        const text = body.substring(start, i).trim();
        if (text) stmts.push({
          text,
          line: baseLine + countLines(body, 0, start),
          isBlock: false,
        });
        i++; start = i; continue;
      }
      if (c === '(') depth++;
      else if (c === ')') depth--;
      i++;
    }
    return stmts;
  }

  function countLines(s, from, to) {
    let n = 0;
    for (let i = from; i < to; i++) if (s[i] === '\n') n++;
    return n;
  }

  function parseMethodSignature(header) {
    // [modifiers...] returnType name(params)
    const m = header.match(/^([\w\s<>,\[\]]*?)\b([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*(throws[^{]*)?$/);
    if (!m) return null;
    const modsAndType = m[1].trim().split(/\s+/).filter(Boolean);
    const name = m[2];
    const paramsRaw = m[3].trim();
    const isStatic = modsAndType.includes('static');
    let returnType = modsAndType.length ? modsAndType[modsAndType.length - 1] : 'void';
    // constructor: returnType is the class name itself (no return token before name)
    const params = paramsRaw ? paramsRaw.split(',').map(p => {
      const parts = p.trim().split(/\s+/);
      return { type: parts.slice(0, -1).join(' ') || 'Object', name: parts[parts.length - 1] };
    }) : [];
    return { name, returnType, params, isStatic, modifiers: modsAndType.slice(0, -1) };
  }

  function parseClassBody(body, baseLine, className) {
    const fields = [];
    const methods = [];
    let i = 0;
    while (i < body.length) {
      // skip whitespace
      while (i < body.length && /\s/.test(body[i])) i++;
      if (i >= body.length) break;
      // find next ';' or '{' at depth 0
      let j = i, depth = 0, sawParen = false;
      while (j < body.length) {
        const c = body[j];
        if (c === '"' || c === "'") {
          const q = c; j++;
          while (j < body.length && body[j] !== q) { if (body[j] === '\\') j++; j++; }
          j++; continue;
        }
        if (c === '(') { depth++; sawParen = true; }
        else if (c === ')') depth--;
        else if (c === '{' && depth === 0) break;
        else if (c === ';' && depth === 0) break;
        j++;
      }
      if (j >= body.length) break;
      const header = body.substring(i, j).trim();
      if (body[j] === '{') {
        // method or nested class — for our purposes, treat it as a method.
        const close = matchBrace(body, j);
        if (close < 0) break;
        const sig = parseMethodSignature(header);
        const blockBody = body.substring(j + 1, close);
        const methodLine = baseLine + countLines(body, 0, i);
        const blockLine = baseLine + countLines(body, 0, j + 1);
        if (sig) {
          methods.push({
            ...sig,
            line: methodLine,
            body: blockBody,
            statements: splitStatements(blockBody, blockLine),
          });
        }
        i = close + 1;
      } else {
        // field declaration
        const tokens = header.split(/\s+/);
        const isStatic = tokens.includes('static');
        const isFinal = tokens.includes('final');
        // last token contains "name" or "name = value"
        const eqIdx = header.indexOf('=');
        let name, init = null, type;
        if (eqIdx >= 0) {
          const left = header.substring(0, eqIdx).trim().split(/\s+/);
          name = left[left.length - 1];
          type = left[left.length - 2] || 'Object';
          init = header.substring(eqIdx + 1).trim();
        } else {
          name = tokens[tokens.length - 1];
          type = tokens[tokens.length - 2] || 'Object';
        }
        if (name && /^[A-Za-z_$][\w$]*$/.test(name)) {
          fields.push({ name, type, isStatic, isFinal, init,
            line: baseLine + countLines(body, 0, i) });
        }
        i = j + 1;
      }
    }
    return { fields, methods };
  }

  function parse(source) {
    const src = stripComments(source);
    const classes = [];
    const classRegex = /\b(?:public\s+|private\s+|protected\s+|abstract\s+|final\s+|static\s+)*class\s+([A-Za-z_$][\w$]*)(?:\s+extends\s+([A-Za-z_$][\w$.]*))?(?:\s+implements\s+([^\{]+))?\s*\{/g;
    let m;
    while ((m = classRegex.exec(src)) !== null) {
      const name = m[1];
      const ext = m[2] || 'java.lang.Object';
      const impl = m[3] ? m[3].split(',').map(s => s.trim()) : [];
      const openIdx = src.indexOf('{', m.index);
      const closeIdx = matchBrace(src, openIdx);
      if (closeIdx < 0) continue;
      const body = src.substring(openIdx + 1, closeIdx);
      const baseLine = lineOf(src, openIdx + 1);
      const { fields, methods } = parseClassBody(body, baseLine, name);
      classes.push({
        name, extends: ext, implements: impl,
        line: lineOf(src, m.index),
        fields, methods,
      });
    }
    // Find main class
    let mainClass = null, mainMethod = null;
    for (const c of classes) {
      const mm = c.methods.find(x => x.name === 'main' && x.isStatic
        && x.params.length === 1 && /String\s*\[\s*\]/.test(x.params[0].type + ' ' + x.params[0].name));
      if (mm) { mainClass = c; mainMethod = mm; break; }
    }
    if (!mainClass && classes.length) {
      // fallback: first class with any method
      mainClass = classes[0];
      mainMethod = classes[0].methods[0];
    }
    return { source, classes, mainClass, mainMethod, primitives: PRIMITIVES };
  }

  // Classify a single statement text into a typed action.
  function classifyStatement(text) {
    const t = text.trim().replace(/;$/, '');
    // System.out.println / print
    let m = t.match(/^System\.out\.(println|print)\s*\((.*)\)$/s);
    if (m) return { kind: 'print', newline: m[1] === 'println', argExpr: m[2] };
    // new Thread(...).start()
    m = t.match(/^(?:new\s+Thread\s*\([^)]*\)\s*\.start\s*\(\s*\))$/);
    if (m) return { kind: 'thread-start' };
    // Thread t = new Thread(...);  / .start later
    m = t.match(/^([\w<>,\[\]\s]+?)\s+([A-Za-z_$][\w$]*)\s*=\s*new\s+([A-Za-z_$][\w$.]*)\s*\(([^)]*)\)$/);
    if (m) return { kind: 'new', varType: m[1].trim(), varName: m[2], className: m[3], args: m[4] };
    // arr decl: int[] a = new int[5];
    m = t.match(/^([\w.]+)\s*\[\s*\]\s+([A-Za-z_$][\w$]*)\s*=\s*new\s+([\w.]+)\s*\[\s*([^\]]+)\s*\]$/);
    if (m) return { kind: 'new-array', elemType: m[1], varName: m[2], size: m[4] };
    // primitive/local decl with init: int x = 10
    m = t.match(/^([\w<>,\[\]\.]+)\s+([A-Za-z_$][\w$]*)\s*=\s*(.+)$/s);
    if (m && !/^(if|while|for|return|throw|new)\b/.test(m[1])) {
      return { kind: 'decl', type: m[1], name: m[2], expr: m[3] };
    }
    // assignment: x = expr
    m = t.match(/^([A-Za-z_$][\w$.\[\]]*)\s*=\s*(.+)$/s);
    if (m) return { kind: 'assign', target: m[1], expr: m[2] };
    // return
    m = t.match(/^return\b\s*(.*)$/s);
    if (m) return { kind: 'return', expr: m[1] };
    // throw
    m = t.match(/^throw\s+(.+)$/s);
    if (m) return { kind: 'throw', expr: m[1] };
    // method call (foo() or this.foo() or Obj.foo())
    m = t.match(/^([A-Za-z_$][\w$.]*)\s*\((.*)\)$/s);
    if (m) return { kind: 'call', target: m[1], args: m[2] };
    // block-like header captured separately
    if (/^if\b/.test(t)) return { kind: 'if', text: t };
    if (/^for\b/.test(t)) return { kind: 'for', text: t };
    if (/^while\b/.test(t)) return { kind: 'while', text: t };
    if (/^try\b/.test(t)) return { kind: 'try', text: t };
    return { kind: 'expr', text: t };
  }

  global.JavaParser = { parse, classifyStatement, PRIMITIVES };
})(window);
