/* ============================================================
 * mindmap.js — renders the full step list as a mindmap:
 *
 *   Root (JVM Execution)
 *     ├── Source
 *     ├── Class Loader
 *     │     ├── step n
 *     │     └── step m
 *     ├── Linking
 *     ├── Initialization
 *     ├── Method Area
 *     ├── JVM Stack
 *     ├── Heap
 *     ├── PC / Native
 *     ├── Output
 *     └── End / Errors
 *
 * Pure SVG, pan + zoom + click-leaf-to-jump.
 * ============================================================ */
(function (global) {
  'use strict';

  const CAT_LABELS = {
    source: 'Source',     loader: 'Class Loader', link:   'Linking',
    init:   'Initialization', method: 'Method Area', stack:  'JVM Stack',
    heap:   'Heap',       pc:     'PC / Native',  out:    'Output',
    end:    'End / Errors',
  };
  const CAT_ORDER = ['source','loader','link','init','method','stack','heap','pc','out','end'];

  const Mindmap = {
    nodes: [],
    onJump: null,
    tx: 0, ty: 0, scale: 1,

    init() {
      this.modal   = document.getElementById('mindmap-modal');
      this.body    = document.getElementById('mindmap-body');
      this.svg     = document.getElementById('mindmap-svg');
      this.bindInteractions();
    },

    open(nodes, onJump) {
      this.nodes = nodes || [];
      this.onJump = onJump;
      this.modal.classList.remove('hidden');
      this.render();
      // wait for layout, then fit
      requestAnimationFrame(() => this.fit());
    },
    close() { this.modal.classList.add('hidden'); },

    render() {
      // group nodes by category, preserving original step indices
      const grouped = new Map();
      CAT_ORDER.forEach(c => grouped.set(c, []));
      this.nodes.forEach((n, i) => {
        const list = grouped.get(n.cat) || grouped.get('end');
        list.push({ ...n, stepIndex: i });
      });

      // layout: root center-left, categories spread vertically, leaves to the right
      const ROW = 38;
      const ROOT_X = 60;
      const CAT_X  = 280;
      const LEAF_X = 600;
      const ROOT_W = 180, CAT_W = 200, LEAF_W = 360, H = 28;

      // compute category Y positions based on number of leaves
      const presentCats = CAT_ORDER.filter(c => grouped.get(c).length > 0);
      let y = 30;
      const positions = {};   // cat -> {y (cat center), leaves: [{node, y}]}
      for (const c of presentCats) {
        const leaves = grouped.get(c);
        const block = Math.max(1, leaves.length) * ROW;
        const catY = y + block / 2;
        const leafYs = leaves.map((n, i) => ({ node: n, y: y + i * ROW + ROW / 2 }));
        positions[c] = { y: catY, leaves: leafYs };
        y += block + 16;
      }
      const totalH = Math.max(y + 30, 400);
      const totalW = LEAF_X + LEAF_W + 60;
      const rootY = totalH / 2;

      // build SVG
      const svg = this.svg;
      svg.setAttribute('width', totalW);
      svg.setAttribute('height', totalH);
      svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
      svg.style.width  = totalW + 'px';
      svg.style.height = totalH + 'px';
      svg.innerHTML = '';

      const ns = 'http://www.w3.org/2000/svg';

      // Links: root → each category
      for (const c of presentCats) {
        const p = positions[c];
        svg.appendChild(curve(ROOT_X + ROOT_W, rootY, CAT_X, p.y));
      }
      // Links: category → each leaf
      for (const c of presentCats) {
        const p = positions[c];
        const cx = CAT_X + CAT_W;
        for (const leaf of p.leaves) {
          svg.appendChild(curve(cx, p.y, LEAF_X, leaf.y));
        }
      }

      // Root node
      svg.appendChild(rectNode(ROOT_X, rootY - H/2, ROOT_W, H,
        '🚀 JVM Execution', 'cat-root'));

      // Category nodes
      for (const c of presentCats) {
        const p = positions[c];
        const label = `${CAT_LABELS[c]}  ·  ${p.leaves.length}`;
        svg.appendChild(rectNode(CAT_X, p.y - H/2, CAT_W, H, label, 'cat cat-' + c));
      }
      // Leaf nodes
      for (const c of presentCats) {
        for (const leaf of positions[c].leaves) {
          const label = `#${leaf.node.stepIndex + 1}  ${truncate(leaf.node.title, 40)}`;
          const g = rectNode(LEAF_X, leaf.y - H/2, LEAF_W, H, label, 'cat-' + c, leaf.node);
          g.addEventListener('click', () => {
            if (this.onJump) this.onJump(leaf.node.stepIndex);
            this.close();
          });
          svg.appendChild(g);
        }
      }

      function curve(x1, y1, x2, y2) {
        const dx = Math.max(60, (x2 - x1) * 0.5);
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`);
        path.setAttribute('class', 'mm-link');
        return path;
      }
      function rectNode(x, y, w, h, label, cls, data) {
        const g = document.createElementNS(ns, 'g');
        g.setAttribute('class', 'mm-node ' + (cls || ''));
        g.setAttribute('transform', `translate(${x}, ${y})`);
        const r = document.createElementNS(ns, 'rect');
        r.setAttribute('width', w); r.setAttribute('height', h);
        r.setAttribute('rx', 8);    r.setAttribute('ry', 8);
        g.appendChild(r);
        const t = document.createElementNS(ns, 'text');
        t.setAttribute('x', 12); t.setAttribute('y', h / 2);
        t.textContent = label;
        if (data && data.subtitle) {
          const title = document.createElementNS(ns, 'title');
          title.textContent = `${data.title}\n${data.subtitle}\n\n${data.what || ''}`;
          g.appendChild(title);
        }
        g.appendChild(t);
        return g;
      }
      function truncate(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
    },

    bindInteractions() {
      let drag = false, sx = 0, sy = 0, stx = 0, sty = 0;
      this.body.addEventListener('mousedown', e => {
        if (e.target.closest('.mm-node')) return;
        drag = true; this.body.classList.add('dragging');
        sx = e.clientX; sy = e.clientY; stx = this.tx; sty = this.ty;
      });
      window.addEventListener('mousemove', e => {
        if (!drag) return;
        this.tx = stx + (e.clientX - sx);
        this.ty = sty + (e.clientY - sy);
        this.apply();
      });
      window.addEventListener('mouseup', () => { drag = false; this.body.classList.remove('dragging'); });
      this.body.addEventListener('wheel', e => {
        e.preventDefault();
        const rect = this.body.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const factor = Math.exp(-e.deltaY * 0.0015);
        const newScale = Math.max(0.25, Math.min(2.5, this.scale * factor));
        this.tx = mx - (mx - this.tx) * (newScale / this.scale);
        this.ty = my - (my - this.ty) * (newScale / this.scale);
        this.scale = newScale;
        this.apply();
      }, { passive: false });

      document.getElementById('mm-close').addEventListener('click', () => this.close());
      document.getElementById('mm-fit').addEventListener('click', () => this.fit());
      this.modal.addEventListener('click', e => { if (e.target === this.modal) this.close(); });
    },

    apply() { this.svg.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.scale})`; },

    fit() {
      const rect = this.body.getBoundingClientRect();
      const sw = parseFloat(this.svg.getAttribute('width'))  || 1;
      const sh = parseFloat(this.svg.getAttribute('height')) || 1;
      const sx = rect.width  / sw;
      const sy = rect.height / sh;
      this.scale = Math.min(1.0, Math.min(sx, sy) * 0.95);
      this.tx = (rect.width  - sw * this.scale) / 2;
      this.ty = (rect.height - sh * this.scale) / 2;
      this.apply();
    },
  };

  global.Mindmap = Mindmap;
})(window);
