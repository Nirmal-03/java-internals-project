# ☕ Java Internal Flow Visualizer

Paste any Java program and watch the JVM internals execute it as a step-by-step animation:

- **Class Loader Subsystem** — Bootstrap → Extension → Application loaders, with the
  **Loading → Linking (Verify · Prepare · Resolve) → Initialization (`<clinit>`)** phases.
- **Method Area / Metaspace** — class metadata, static fields, method bytecode.
- **Heap** — every `new` allocates an object here; Young / Old generations shown.
- **JVM Stack** — one stack per thread; method calls push/pop frames with locals & operand stack.
- **PC Register** — current instruction pointer per thread.
- **Native Method Stack** — native (JNI) calls such as `PrintStream.write`.
- **Console** — `System.out.println` output.

Animations adapt **dynamically** to your code — if you use `static`, multiple classes,
threads, arrays, recursion, exceptions, etc., those flows are added automatically.

> ⚠️ This tool **simulates** JVM behavior to teach internals. It does **not** compile or
> run real Java in your browser.

---

## Run locally

It is just static files — open `index.html` directly in a browser, **or** serve it:

```bash
npm start          # http://localhost:5173
# or
python3 -m http.server 5173
```

## Deploy

Pick any static host:

| Host             | Steps                                                                  |
|------------------|------------------------------------------------------------------------|
| **GitHub Pages** | Push to GitHub. The workflow in `.github/workflows/deploy.yml` deploys automatically. Enable Pages → "GitHub Actions" in repo settings. |
| **Vercel**       | `npx vercel` — uses `vercel.json`.                                     |
| **Netlify**      | Drag-drop the folder onto app.netlify.com — `_redirects` is included.  |
| **Cloudflare Pages** | Connect repo, build command: *(none)*, output dir: `/`.            |
| **Any web server** | Copy the folder to your `htdocs` / `public` directory.               |

No build step, no backend, no API keys.

---

## Project structure

```
index.html            # UI layout
styles.css            # JVM panels, animations, theme
js/parser.js          # Lightweight Java source parser
js/simulator.js       # Builds animation steps from parsed AST
js/animator.js        # Renders steps + particle effects
js/main.js            # Wires UI controls + sample code
.github/workflows/    # GitHub Pages auto-deploy
vercel.json           # Vercel config
_redirects            # Netlify SPA fallback
```

## What the parser supports

- Multiple classes; `extends`, `implements`
- Static & instance fields, with initializers
- Methods with parameters, return types, recursion
- `new Type(args)`, array allocation `new T[n]`
- Local variable declarations & assignments
- `System.out.println(...)`, including string concatenation
- `if` / `for` / `while` / `try` blocks (control-flow visualized)
- `throw` (exception object on heap, frame unwinding)
- Threads (`new Thread(...).start()`) — extra JVM stack appears

It is intentionally a **best-effort** parser tuned for teaching, not a Java compiler.

## Keyboard

- `Ctrl/Cmd + Enter` — Run animation
- Speed slider — controls step delay (≈120 ms – 1.5 s)

## License

MIT — use freely for teaching, demos, or your portfolio.
