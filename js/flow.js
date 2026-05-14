/* ============================================================
 * flow.js — turns parsed Java into a sequence of high-level
 * "nodes" (one per JVM event) for the node-graph view.
 *
 * Each node:
 *   {
 *     id, cat, title, subtitle,
 *     what     : "what this step does, in plain English",
 *     why      : "why the JVM moves to this step from the previous one",
 *     purpose  : "why this concept exists in the JVM at all",
 *     line?    : source-code line number to highlight
 *   }
 *
 * Categories (also column keys):
 *   source | loader | link | init | method | stack | heap | pc | out | end
 * ============================================================ */
(function (global) {
  'use strict';

  const BUILTIN = new Set([
    'java.lang.Object','java.lang.String','java.lang.System','java.lang.Thread',
    'java.lang.Integer','java.lang.Math','java.lang.Exception','java.lang.RuntimeException',
    'java.lang.NullPointerException','java.lang.ArithmeticException',
    'java.lang.ArrayIndexOutOfBoundsException',
  ]);

  function loaderFor(name) {
    if (BUILTIN.has(name) || name.startsWith('java.lang.')) return 'Bootstrap';
    if (name.startsWith('javax.') || name.startsWith('java.util.')) return 'Extension';
    return 'Application';
  }

  function defaultValue(t) {
    if (['int','long','short','byte'].includes(t)) return 0;
    if (['float','double'].includes(t)) return 0.0;
    if (t === 'boolean') return false;
    if (t === 'char') return "'\\0'";
    return 'null';
  }

  function build(parsed) {
    const nodes = [];
    let idCounter = 1;
    const refOf = (() => { let n = 0; return () => '@0x' + (++n).toString(16).padStart(3,'0'); })();

    const loadedClasses = new Set();
    const heap = {};
    const statics = {};
    const node = (cat, title, subtitle, info, extra = {}) => {
      const n = {
        id: 'n' + (idCounter++),
        cat, title,
        subtitle: subtitle || '',
        what:    info.what || '',
        why:     info.why  || '',
        purpose: info.purpose || '',
        ...extra,
      };
      nodes.push(n); return n;
    };

    // ===== 0. Source =====
    node('source', 'Java Source Code',
      parsed.mainClass ? parsed.mainClass.name + '.java' : '(no class)', {
      what:    'You wrote Java source code on the left. The Java compiler (javac) translates each class into a compact .class file containing JVM bytecode — a portable, low-level instruction set.',
      why:     'The JVM does not read .java files directly. Everything else in this flow happens because the JVM was asked to run the bytecode of your main class.',
      purpose: 'Bytecode is the universal language of the JVM. It is the bridge between any source language (Java, Kotlin, Scala, Groovy…) and any operating system or CPU.',
    });

    if (!parsed.mainClass) {
      node('end', 'No class found', '', {
        what: 'The parser could not find a class declaration in your source.',
        why:  'Java requires every program to live inside at least one class.',
        purpose: 'A class is the smallest unit the ClassLoader can load.',
      });
      return nodes;
    }
    if (!parsed.mainMethod) {
      node('end', 'Missing main(String[] args)', parsed.mainClass.name, {
        what: 'No public static void main(String[] args) method was found.',
        why:  'When you type `java Hello`, the JVM looks for exactly that signature to start execution.',
        purpose: 'main() is the well-known entry point. Without it, the JVM has no idea where to begin.',
      });
      return nodes;
    }

    // ===== 1. Bring up main class through ClassLoader pipeline =====
    loadClass(parsed.mainClass.name,
      'because it contains main() — the entry point the `java` command was told to run.');

    // ===== 2. Create main thread + push main frame =====
    node('stack', 'Create the "main" Thread', 'Thread-1: main', {
      what:    'The JVM creates the application\'s main thread. Every thread receives its own private JVM Stack and PC Register.',
      why:     'Now that the entry class is loaded and initialized, the JVM needs an execution context (a thread) to actually run main().',
      purpose: 'Stacks and PCs are per-thread because two threads must be able to call different methods at the same time without stepping on each other. The Heap and Method Area, by contrast, are shared.',
    });

    execMethod(parsed.mainClass.name, parsed.mainMethod, [], 0);

    // ===== 3. Done =====
    node('end', 'JVM Shutdown', 'main() returned', {
      what:    'main() returned and all non-daemon threads finished, so the JVM ends the process. Shutdown hooks run, the Garbage Collector may do a final pass, and memory is released back to the OS.',
      why:     'A Java process lives as long as at least one non-daemon thread is alive. Once main() returns and there are no others, there is nothing left to do.',
      purpose: 'A clean shutdown lets your code release files, sockets and OS resources gracefully.',
    });

    return nodes;

    // ============ helpers ============

    function loadClass(name, reason) {
      if (loadedClasses.has(name)) return;
      loadedClasses.add(name);

      const which = loaderFor(name);
      const userClass = parsed.classes.find(c => c.name === name);

      node('loader', `${which} ClassLoader handles ${name}`, name, {
        what:    `Class loaders use parent-delegation: the Application loader first asks the Extension loader, which asks the Bootstrap loader. The first one that can find "${name}" loads it. Here, the ${which} loader takes responsibility.`,
        why:     `The JVM needs the bytecode of ${name} ${reason} A class is loaded the very first time it is actively used.`,
        purpose: 'Parent-delegation prevents anyone from sneaking in a fake java.lang.String — core classes always come from a trusted loader. It also avoids loading the same class twice.',
      });

      node('link', `Loading: read ${name}.class bytes`, 'phase 1 of 3 (Linking)', {
        what:    'The classloader locates the .class file (in rt.jar / a jmod / your classpath / a jar), reads the raw bytes, and builds an internal Class<?> object representing the type.',
        why:     'Before the JVM can do anything with the class, it needs the bytecode in memory in a structured form.',
        purpose: 'Loading is decoupled from running so that classes can come from many sources — disk, network, generated bytecode — through the same interface.',
      });
      node('link', 'Verify: bytecode is safe', 'phase 2 of 3 (Linking)', {
        what:    'The Verifier walks the bytecode and checks: no illegal jumps, the operand stack is type-safe at every instruction, final classes are not subclassed, accesses respect public/private, etc.',
        why:     'After loading we have raw bytes. Before we trust them, we have to make sure they cannot crash or break the JVM.',
        purpose: 'Verification is what makes Java a memory-safe language even when running untrusted bytecode (applets, plugins, mobile code).',
      });
      node('link', 'Prepare: static fields → defaults', 'phase 3 of 3 (Linking)', {
        what:    'Memory for every static field is allocated and given the JVM default value: 0 for numbers, false for boolean, null for references. NO user code runs here.',
        why:     'Static fields must exist in memory before <clinit> runs, because <clinit> assigns to them.',
        purpose: 'Defaulting first means you can never read uninitialised memory in Java — every variable always has a defined value.',
      });
      node('link', 'Resolve: symbolic refs → direct refs', 'optional / lazy', {
        what:    'Symbolic references in the constant pool (e.g. the string "Greeter.greet:()V") are resolved to direct memory pointers to the actual classes / methods.',
        why:     'When bytecode says "call greet on a Greeter", the JVM needs to know exactly where greet\'s bytecode lives.',
        purpose: 'Resolution is often done lazily — only when an instruction actually needs the reference — to keep startup fast.',
      });

      const memberSummary = userClass
        ? `${userClass.fields.length} fields · ${userClass.methods.length} methods`
        : 'JDK class';
      node('method', `Class metadata stored in Method Area`, `${name} · ${memberSummary}`, {
        what:    `The Class<?> blueprint — its name, parent, constant pool, field descriptors and method bytecode — is stored in the Method Area (called Metaspace in HotSpot since JDK 8).`,
        why:     'Linking is finished, so the class definition is now stable and ready to be referenced by every running thread.',
        purpose: `There is only one copy per class for the whole JVM. All instances of ${name} share the same metadata, which is why class definitions cost memory once, not per-object.`,
      });

      if (userClass) {
        const inits = userClass.fields.filter(f => f.isStatic);
        if (inits.length) {
          const lines = inits.map(f => {
            const v = f.init ? f.init : defaultValue(f.type);
            statics[`${name}.${f.name}`] = v;
            return `${f.type} ${f.name} = ${v}`;
          }).join('\n');
          node('init', `<clinit> runs static initializers`, name, {
            what:    `The JVM calls the synthetic <clinit> method, which executes static field initializers and static { } blocks, top to bottom:\n${lines}`,
            why:     'A class becomes "initialized" the very first time it is actively used. Until <clinit> finishes, no instance can be created and no static method can be called.',
            purpose: '<clinit> is run exactly once per class per loader, by the JVM itself, with thread-safe locking. That guarantees you never see a half-initialized class.',
          });
        } else {
          node('init', `<clinit> (nothing to do)`, name, {
            what:    'There are no static initializers, so the initialization phase finishes immediately.',
            why:     'The JVM still has to mark the class as "initialized" before any of its members can be used.',
            purpose: 'Marking initialization explicitly lets the JVM enforce "use before init is impossible" for every class uniformly.',
          });
        }
      }
    }

    function execMethod(className, method, argValues, depth) {
      if (depth > 25) {
        node('end', 'StackOverflowError', `${className}.${method.name}`, {
          what:    'The JVM Stack ran out of room because too many frames were pushed.',
          why:     'Every method call pushes a new frame. Deep recursion without a base case keeps pushing forever.',
          purpose: 'A bounded stack catches runaway recursion fast, instead of letting the process grow and corrupt the OS.',
        });
        return;
      }

      const localsList = method.params.map((p, i) => `${p.type} ${p.name} = arg${i}`).join('\n') || '(no parameters)';
      node('stack', `Push frame: ${method.name}()`, `${className}.${method.name}`, {
        what:    `A new stack frame is pushed onto the current thread's JVM Stack. The frame contains:\n• a local-variable array (parameters first):\n${indent(localsList)}\n• an operand stack (the work area where bytecodes pop/push values)\n• a reference to ${className}'s constant pool`,
        why:     'Bytecode just hit an "invoke…" instruction (or this is main). The JVM needs a fresh, isolated execution context for the called method.',
        purpose: 'Frames isolate each call: locals of one method cannot accidentally read locals of another. When the method returns, popping the frame instantly cleans everything up — no allocation overhead.',
      }, { line: method.line });

      node('pc', `PC Register → ${method.name}:0`, className, {
        what:    'The Program Counter register for this thread is set to the address of the first bytecode instruction of the new method.',
        why:     'After pushing the frame, the JVM needs to know which instruction to execute next.',
        purpose: 'Each thread has its own PC so the JVM (and a debugger) always knows exactly where every thread is paused.',
      });

      const locals = {};
      method.params.forEach((p, i) => locals[p.name] = `arg${i}`);

      for (const stmt of method.statements) {
        runStatement(className, method, stmt, locals, depth);
      }

      node('stack', `Pop frame: ${method.name}()`, `${className}.${method.name}`, {
        what:    'The method returned. Its frame is popped, releasing all its locals and operand stack. The caller frame becomes the top of the stack again.',
        why:     'A return / end of method body tells the JVM this execution context is done.',
        purpose: 'Popping is O(1) and instantly reclaims memory. This is why short-lived locals in Java are essentially free.',
      });
    }

    function runStatement(className, method, stmt, locals, depth) {
      const action = JavaParser.classifyStatement(stmt.text);
      const line = stmt.line;

      switch (action.kind) {
        case 'decl': {
          const v = evalExpr(action.expr, locals);
          if (v && v.__alloc) {
            allocObject(v.__alloc.type, v.__alloc.fields, line, action.name);
            locals[action.name] = '@ref';
          } else if (v && v.__array) {
            allocArray(v.__array.type, v.__array.size, line, action.name);
            locals[action.name] = '@ref';
          } else {
            locals[action.name] = display(v);
            const isPrim = ['int','long','short','byte','float','double','boolean','char'].includes(action.type);
            node('stack', `Local: ${action.type} ${action.name}`, `${action.name} = ${display(v)}`, {
              what:    `A new local-variable slot is reserved in the current frame and written with ${display(v)}.`,
              why:     `The source line "${stmt.text}" declares a variable, so the JVM stores it in the active frame.`,
              purpose: isPrim
                ? 'Primitive locals live entirely on the stack — no Heap allocation, no GC. That is why primitives are extremely fast.'
                : 'For reference types, the slot stores a pointer (the @ref) into the Heap, while the actual object lives there.',
            }, { line });
          }
          break;
        }
        case 'assign': {
          const v = evalExpr(action.expr, locals);
          const dv = display(v && (v.__alloc || v.__array) ? '@ref' : v);
          locals[action.target] = dv;
          node('stack', `Reassign: ${action.target}`, `${action.target} = ${dv}`, {
            what:    'The local-variable slot in the current stack frame is overwritten with the new value.',
            why:     `An assignment expression "${stmt.text}" was executed.`,
            purpose: 'For reference types, replacing a slot leaves the previous object on the Heap. If no other reference points to it, it becomes eligible for the Garbage Collector.',
          }, { line });
          break;
        }
        case 'new': {
          loadClass(action.className, `because the code "${stmt.text}" creates a new instance of it.`);
          const userCls = parsed.classes.find(c => c.name === action.className);
          const fields = {};
          if (userCls) for (const f of userCls.fields.filter(x => !x.isStatic))
            fields[f.name] = defaultValue(f.type);
          allocObject(action.className, fields, line, action.varName);
          locals[action.varName] = '@ref';
          break;
        }
        case 'new-array': {
          allocArray(action.elemType, action.size, line, action.varName);
          locals[action.varName] = '@ref';
          break;
        }
        case 'print': {
          const v = evalExpr(action.argExpr, locals);
          const text = (typeof v === 'string') ? v : display(v);
          node('pc', 'Native call: PrintStream.write', 'JNI bridge', {
            what:    'System.out.println delegates to PrintStream.write, which is a NATIVE method (implemented in C/C++ inside the JDK). A frame is pushed on the Native Method Stack while it runs.',
            why:     'A println call was reached. Anything the JVM cannot do in pure bytecode (like talking to the OS console) crosses into native code through JNI.',
            purpose: 'The Native Method Stack exists so the JVM can keep its own bytecode-level stack clean while still calling into the operating system.',
          }, { line });
          node('out', action.newline ? 'println output' : 'print output', text, {
            what:    `The text "${text}" is written to standard output (System.out).`,
            why:     'The native call asked the operating system to write bytes to stdout.',
            purpose: 'I/O is one of the few side effects users actually see — it is the program "doing something" from the outside.',
          }, { line });
          break;
        }
        case 'call': {
          const found = findMethod(parsed, action.target, className);
          if (found) {
            loadClass(found.className, `because the call "${action.target}()" needs its bytecode.`);
            node('method', `Resolve method: ${action.target}()`, found.className + '.' + found.method.name, {
              what:    'The JVM looks up the method in the Method Area: it walks the class hierarchy (for virtual calls) and finds the bytecode to invoke.',
              why:     'A method invocation cannot run until the JVM knows exactly which bytecode it should jump to.',
              purpose: 'Late binding (resolving at the call site) is what enables polymorphism — the same call can land in a different method depending on the actual object type.',
            }, { line });
            execMethod(found.className, found.method, [], depth + 1);
          } else {
            node('method', `Invoke external: ${action.target}()`, '(library / not modelled)', {
              what:    'This call targets a class outside the modelled source. The JVM would still load and execute it the same way.',
              why:     'The current statement contains a method call.',
              purpose: 'Library calls follow the same loader-link-init-execute pipeline as your own classes.',
            }, { line });
          }
          break;
        }
        case 'return': {
          const v = action.expr ? evalExpr(action.expr, locals) : '';
          node('stack', `return ${display(v) || ''}`.trim(), '', {
            what:    'The return value (if any) is pushed onto the caller frame\'s operand stack. The current frame is then about to be popped.',
            why:     'A return statement finished the method.',
            purpose: 'The operand-stack hand-off is how method results travel up to the caller without using shared memory.',
          }, { line });
          break;
        }
        case 'throw': {
          const v = evalExpr(action.expr, locals);
          const t = (v && v.__alloc) ? v.__alloc.type : 'Throwable';
          node('end', `Throw ${t}`, '', {
            what:    'The exception object is allocated on the Heap, then the JVM unwinds frames from the stack one by one looking for a matching catch handler.',
            why:     'A throw statement was reached.',
            purpose: 'Exception unwinding lets you handle errors at any caller in the chain, instead of checking error codes everywhere.',
          }, { line });
          break;
        }
        case 'if': case 'for': case 'while': case 'try': {
          node('pc', action.kind.toUpperCase() + ' control flow', stmt.text.split('{')[0].trim(), {
            what:    `Java compiles ${action.kind} into conditional jump bytecodes (if_icmplt, ifeq, goto, etc.). The JVM evaluates the condition on the operand stack, then updates the PC Register accordingly.`,
            why:     'The execution path needs to choose where to go next.',
            purpose: 'Branching at the bytecode level is just "set PC = X if condition" — extremely cheap and what makes loops, if/else and method dispatch possible.',
          }, { line });
          const m = stmt.text.match(/\{([\s\S]*)\}\s*$/);
          if (m) {
            const inner = simulateInnerBlock(m[1], stmt.blockBaseLine || line);
            for (const s of inner) runStatement(className, method, s, locals, depth);
          }
          break;
        }
        default:
          if (stmt.text.length < 80) {
            node('stack', 'Execute statement', stmt.text, {
              what:    'The JVM runs the bytecodes for this statement using the current frame\'s operand stack.',
              why:     'It is the next instruction in the method body.',
              purpose: 'Every Java statement eventually becomes a sequence of stack-machine bytecodes.',
            }, { line });
          }
      }
    }

    function allocObject(type, fields, line, varName) {
      const ref = refOf();
      heap[ref] = { type, fields };
      const fieldText = Object.entries(fields).map(([k,v]) => `${k} = ${v}`).join('\n') || '(none)';
      node('heap', `Allocate ${type} on Heap`, `${ref}  ←  ${varName || ''}`, {
        what:    `A fresh object is allocated in the Heap (Young Generation). Memory is zeroed and instance fields receive default values:\n${indent(fieldText)}\nThe constructor will then assign real values.`,
        why:     `The code asked for "new ${type}(…)". Objects always live on the Heap so they can outlive any single method call.`,
        purpose: 'The Heap is shared across all threads and managed by the Garbage Collector, so you never have to manually free objects. New objects start in Young Gen because most die young — collecting that area is very fast.',
      }, { line });
    }

    function allocArray(elemType, size, line, varName) {
      const ref = refOf();
      heap[ref] = { type: elemType + '[]', length: size };
      node('heap', `Allocate ${elemType}[${size}]`, `${ref}  ←  ${varName || ''}`, {
        what:    `An array object is allocated on the Heap with length ${size}. Every element is initialised to the default value of ${elemType} (0 / null / false).`,
        why:     `"new ${elemType}[${size}]" requires Heap storage because arrays may be passed around between methods and threads.`,
        purpose: 'Arrays are real Java objects (with a length field) so the JVM can bounds-check every access — the source of ArrayIndexOutOfBoundsException, and a key safety guarantee.',
      }, { line });
    }

    function evalExpr(expr, locals) {
      expr = String(expr || '').trim();
      if (!expr) return '';
      if (/^"(?:[^"\\]|\\.)*"$/.test(expr)) {
        try { return JSON.parse(expr); } catch { return expr.slice(1,-1); }
      }
      if (/^-?\d+(\.\d+)?[fFdDlL]?$/.test(expr)) return parseFloat(expr.replace(/[fFdDlL]$/,''));
      if (expr === 'true') return true;
      if (expr === 'false') return false;
      if (expr === 'null') return null;
      let m;
      if ((m = expr.match(/^new\s+([A-Za-z_$][\w$.]*)\s*\((.*)\)$/))) {
        const userCls = parsed.classes.find(c => c.name === m[1]);
        const fields = {};
        if (userCls) for (const f of userCls.fields.filter(x => !x.isStatic))
          fields[f.name] = defaultValue(f.type);
        return { __alloc: { type: m[1], fields } };
      }
      if ((m = expr.match(/^new\s+([A-Za-z_$][\w$.]*)\s*\[\s*([^\]]+)\s*\]$/))) {
        return { __array: { type: m[1], size: m[2] } };
      }
      if (/^[A-Za-z_$][\w$]*$/.test(expr)) {
        return locals[expr] !== undefined ? locals[expr] : `<${expr}>`;
      }
      if (expr.includes('+')) {
        const parts = splitTopLevel(expr, '+').map(p => evalExpr(p.trim(), locals));
        if (parts.some(p => typeof p === 'string')) return parts.map(p => String(p)).join('');
        try { return parts.reduce((a,b) => Number(a) + Number(b), 0); } catch { return expr; }
      }
      return `<${expr}>`;
    }

    function splitTopLevel(s, sep) {
      const out = []; let depth = 0, start = 0, q = null;
      for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
        if (c === '"' || c === "'") { q = c; continue; }
        if (c === '(' || c === '[') depth++;
        else if (c === ')' || c === ']') depth--;
        else if (c === sep && depth === 0) { out.push(s.substring(start, i)); start = i + 1; }
      }
      out.push(s.substring(start));
      return out;
    }

    function simulateInnerBlock(body, baseLine) {
      const out = [];
      let depth = 0, start = 0, q = null;
      for (let i = 0; i < body.length; i++) {
        const c = body[i];
        if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
        if (c === '"' || c === "'") { q = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') depth--;
        else if (c === ';' && depth === 0) {
          const text = body.substring(start, i).trim();
          if (text) out.push({ text, line: baseLine + countNL(body, 0, start) });
          start = i + 1;
        }
      }
      return out;
    }
    function countNL(s, from, to) { let n = 0; for (let i = from; i < to; i++) if (s[i] === '\n') n++; return n; }

    function findMethod(parsed, target, currentClass) {
      let methodName, ownerName = currentClass;
      if (target.includes('.')) {
        const parts = target.split('.');
        methodName = parts.pop();
        const left = parts.join('.');
        if (parsed.classes.find(c => c.name === left)) ownerName = left;
      } else methodName = target;
      const cls = parsed.classes.find(c => c.name === ownerName);
      if (!cls) return null;
      const method = cls.methods.find(m => m.name === methodName);
      return method ? { className: ownerName, method } : null;
    }

    function display(v) {
      if (v === null || v === undefined) return '';
      if (typeof v === 'string') return JSON.stringify(v);
      if (typeof v === 'object') return '@ref';
      return String(v);
    }
    function indent(s) { return s.split('\n').map(l => '  ' + l).join('\n'); }
  }

  global.JavaFlow = { build };
})(window);
