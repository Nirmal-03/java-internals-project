# Setup & Start Guide

A step-by-step guide to get the **Java Internal Flow Visualizer** running on your machine.

---

## 1. What is this project?

A browser-based, debugger-style visualizer that takes Java source code and shows
**how the JVM internally executes it** — ClassLoader → Linking → Initialization →
Method Area → Stack → Heap → PC Register → Output — as a Blender-style
node graph with step-by-step explanations and a mindmap overview.

It is a **pure static website** (HTML + CSS + vanilla JavaScript). No build
step, no backend, no database, no compilation.

---

## 2. Requirements

You only need **one** of the following to serve the files locally:

| Option        | Version           | Used for                |
| ------------- | ----------------- | ----------------------- |
| Python        | 3.6 or newer      | Built-in `http.server`  |
| Node.js       | 14 or newer       | `npx serve` / `npx http-server` |
| VS Code       | any recent        | "Live Server" extension |
| Any web server| —                 | nginx, Apache, etc.     |

> ⚠️ Do **not** open `index.html` with `file://` directly — some browsers
> block module-style script loading. Always serve over `http://`.

See [requirements.txt](requirements.txt) for the (empty) Python dep list and
[package.json](package.json) for Node metadata.

---

## 3. Get the code

```bash
git clone <your-repo-url> java-internal-fow-project
cd java-internal-fow-project
```

Or download the ZIP from GitHub and extract it.

---

## 4. Start the local server

Pick **any one** of these methods.

### Option A — Python (recommended, zero-install on macOS/Linux)

```bash
python3 -m http.server 5173
```

Then open: <http://localhost:5173>

### Option B — Node.js

```bash
npx serve . -l 5173
# or
npx http-server -p 5173
```

Then open: <http://localhost:5173>

### Option C — VS Code Live Server

1. Install the **Live Server** extension by Ritwick Dey.
2. Right-click `index.html` → **Open with Live Server**.

### Option D — npm script (uses Python under the hood)

```bash
npm start
```

---

## 5. Use the app

1. The editor is pre-loaded with a `Hello` + `Greeter` sample program.
2. Click **▶ Run Flow** to build the JVM execution graph.
3. Step through the flow:
   - **Next ▶** — advance one internal JVM step (loader, link, frame, PC, …)
   - **⤼ Step Line** — debugger-style *step over*: jump to the next Java source line (shortcut: **F10**)
   - **◀ Prev** — go back one step (shortcut: **←**)
   - **Auto-play** — animate forward (shortcut: **Space**)
   - **⟲ Reset** — clear the canvas
4. Watch the orange highlight move through your code and read the
   *What / Why / Purpose* explanation in the left panel.
5. When the flow finishes, click **🧠 Open Mindmap** for a hierarchical
   overview. Click any leaf to jump back to that step.

### Canvas interactions

- **Drag the empty canvas** → pan
- **Mouse wheel**             → zoom
- **Drag a node**             → reposition it (edges follow live)
- **Click a node**            → jump to that step
- **⤢ Fit**                   → recenter all nodes

### Keyboard shortcuts

| Key            | Action                       |
| -------------- | ---------------------------- |
| `Ctrl/Cmd + Enter` | Run Flow                 |
| `→`            | Next step                    |
| `←`            | Previous step                |
| `Space`        | Toggle Auto-play             |
| `F10`          | Step to next source line     |

---

## 6. Project structure

```
.
├── index.html              # UI shell
├── styles.css              # Blender-ish dark theme
├── js/
│   ├── parser.js           # Lightweight Java parser (regex-based)
│   ├── flow.js             # Builds ordered JVM step nodes
│   ├── graph.js            # Renders the node graph + edges
│   ├── mindmap.js          # Full-screen hierarchical mindmap
│   └── main.js             # Wires the UI together
├── package.json            # Node metadata + npm start script
├── requirements.txt        # Python deps (none)
├── vercel.json             # Vercel static deploy config
├── _redirects              # Netlify SPA fallback
└── .github/workflows/
    └── deploy.yml          # GitHub Pages auto-deploy
```

---

## 7. Deployment (optional)

This is a static site, so it deploys anywhere.

### GitHub Pages
Push to `main` — the workflow at `.github/workflows/deploy.yml` publishes
automatically. Your site appears at `https://<user>.github.io/<repo>/`.

### Vercel
```bash
npm i -g vercel
vercel
```
The `vercel.json` is already configured.

### Netlify
Drag the project folder into <https://app.netlify.com/drop> — done.

---

## 8. Troubleshooting

| Problem                                        | Fix                                                    |
| ---------------------------------------------- | ------------------------------------------------------ |
| Page is blank / "Failed to load js/parser.js"  | You opened `index.html` via `file://`. Use `http://`.  |
| Port 5173 is busy                              | Use any free port: `python3 -m http.server 8000`       |
| `python3: command not found`                   | Install Python 3 or use Node option B                  |
| Edits to `.js`/`.css` don't show               | Hard-refresh the tab: `Cmd/Ctrl + Shift + R`           |
| Parse error in explainer                       | Java input is restricted to a small subset (see below) |

### Supported Java subset

The parser is intentionally minimal — enough to demonstrate JVM internals,
not to compile real programs. It understands:

- Classes, fields (incl. `static`), constructors, methods
- Variable declarations & assignments
- `new Type(args)`, `new Type[size]`
- Method calls, `System.out.println`
- `if` / `for` / `while` / `try` / `return` / `throw` (as opaque blocks)

It does **not** support generics-heavy code, lambdas, annotations, or
multi-file imports. Stick to the sample's style for best results.

---

## 9. License

See `README.md` for license details.
