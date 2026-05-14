/* ============================================================
 * graph.js — Blender-style node graph renderer
 *
 * - Auto-layouts nodes into 9 columns by category
 * - Connects them with curved SVG edges in temporal order
 * - Step-by-step reveal: nodes fade in, current edge glows
 * - Pan (drag) + zoom (wheel) + Fit-to-screen
 * ============================================================ */
(function (global) {
  'use strict';

  const COLS = ['source','loader','link','init','method','stack','heap','pc','out'];
  const COL_OF_END = 8; // end nodes share the last column (with red border)

  const NODE_W = 200;
  const NODE_H_EST = 86;
  const COL_W = 260;
  const ROW_H = 110;
  const PAD_X = 30;
  const PAD_Y = 40;

  const Graph = {
    nodes: [],          // logical nodes from JavaFlow
    rendered: [],       // {dom, x, y, w, h, idx}
    edges: [],          // {fromIdx, toIdx, pathEl}
    cur: -1,            // index of currently active node (-1 = none)
    timer: null,
    speedMs: 700,
    onChange: null,     // callback (curIdx, total, node, prev, next)

    // viewport transform
    tx: 0, ty: 0, scale: 1,

    init() {
      this.canvas    = document.getElementById('canvas');
      this.viewport  = document.getElementById('viewport');
      this.svg       = document.getElementById('edges');
      this.nodesEl   = document.getElementById('nodes');
      this.zoomPill  = document.getElementById('zoom-pill');

      this.bindCanvasInteractions();
    },

    load(nodes) {
      this.cancel();
      this.nodes = nodes || [];
      this.cur = -1;
      this.layout();
      this.fit();
      if (this.onChange) this.onChange(-1, this.nodes.length, null, null, this.nodes[0] || null);
    },

    layout() {
      // clear
      this.nodesEl.innerHTML = '';
      // remove old paths but keep <defs>
      Array.from(this.svg.querySelectorAll('path')).forEach(p => p.remove());
      this.rendered = [];
      this.edges = [];

      const colCount = new Array(COLS.length).fill(0);

      this.nodes.forEach((n, i) => {
        let colIdx = COLS.indexOf(n.cat);
        if (colIdx < 0) colIdx = COL_OF_END;          // end / unknown
        const row = colCount[colIdx]++;
        const x = PAD_X + colIdx * COL_W;
        const y = PAD_Y + row * ROW_H;

        const el = this.makeNodeEl(n, i + 1);
        el.style.left = x + 'px';
        el.style.top  = y + 'px';
        this.nodesEl.appendChild(el);

        // measure after insert
        const h = el.offsetHeight || NODE_H_EST;
        this.rendered.push({ dom: el, x, y, w: NODE_W, h, idx: i });
      });

      // Edges: i -> i+1 in temporal order
      for (let i = 0; i < this.rendered.length - 1; i++) {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', this.edgePath(this.rendered[i], this.rendered[i + 1]));
        this.svg.appendChild(path);
        this.edges.push({ fromIdx: i, toIdx: i + 1, pathEl: path });
      }

      // size svg / viewport to fit
      const maxX = Math.max(...this.rendered.map(r => r.x + r.w), 800) + 60;
      const maxY = Math.max(...this.rendered.map(r => r.y + r.h), 400) + 60;
      this.svg.setAttribute('width', maxX);
      this.svg.setAttribute('height', maxY);
      this.svg.style.width  = maxX + 'px';
      this.svg.style.height = maxY + 'px';
      this.viewport.style.width  = maxX + 'px';
      this.viewport.style.height = maxY + 'px';
    },

    edgePath(a, b) {
      const x1 = a.x + a.w;
      const y1 = a.y + a.h / 2;
      const x2 = b.x;
      const y2 = b.y + b.h / 2;
      const dx = Math.max(60, Math.abs(x2 - x1) * 0.5);
      return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
    },

    makeNodeEl(n, num) {
      const el = document.createElement('div');
      el.className = 'node c-' + n.cat;
      const catLabel = (n.cat || 'node').toUpperCase();
      el.innerHTML = `
        <div class="nhead">
          <span class="ndot"></span>
          <span class="ncat">${escapeHtml(catLabel)}</span>
          <span class="nnum">#${num}</span>
        </div>
        <div class="ntitle">${escapeHtml(n.title || '')}</div>
        <div class="nsub">${escapeHtml(n.subtitle || '')}</div>
      `;
      this.attachNodeDrag(el);
      return el;
    },

    // Drag a single node within the viewport. If the user just clicks
    // (no movement), it counts as a "select" and jumps the flow to it.
    attachNodeDrag(el) {
      let dragging = false, moved = false;
      let startX = 0, startY = 0, origX = 0, origY = 0;

      el.addEventListener('mousedown', e => {
        if (e.button !== 0) return;
        e.stopPropagation();        // don't pan the canvas
        dragging = true; moved = false;
        startX = e.clientX; startY = e.clientY;
        origX = parseFloat(el.style.left) || 0;
        origY = parseFloat(el.style.top)  || 0;
      });

      const onMove = e => {
        if (!dragging) return;
        const dx = (e.clientX - startX) / this.scale;
        const dy = (e.clientY - startY) / this.scale;
        if (!moved && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
          moved = true;
          el.classList.add('dragging');
        }
        if (moved) {
          const nx = origX + dx;
          const ny = origY + dy;
          el.style.left = nx + 'px';
          el.style.top  = ny + 'px';
          // update rendered cache + redraw connected edges
          const r = this.rendered.find(r => r.dom === el);
          if (r) {
            r.x = nx; r.y = ny;
            this.updateEdgesFor(r.idx);
          }
        }
      };
      const onUp = () => {
        if (!dragging) return;
        dragging = false;
        if (!moved) {
          // treat as a click → jump flow to this node
          const r = this.rendered.find(rr => rr.dom === el);
          if (r) this.gotoIndex(r.idx);
        } else {
          el.classList.remove('dragging');
        }
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },

    updateEdgesFor(idx) {
      // Edge i connects rendered[i] -> rendered[i+1], so node `idx`
      // affects edges (idx-1) and (idx).
      const apply = (i) => {
        if (i < 0 || i >= this.edges.length) return;
        const e = this.edges[i];
        e.pathEl.setAttribute('d',
          this.edgePath(this.rendered[e.fromIdx], this.rendered[e.toIdx]));
      };
      apply(idx - 1);
      apply(idx);
    },

    // ---- step navigation ----
    next() { if (this.cur < this.nodes.length - 1) this.gotoIndex(this.cur + 1); },
    prev() { if (this.cur > 0) this.gotoIndex(this.cur - 1); },

    gotoIndex(i) {
      if (i < 0 || i >= this.nodes.length) return;
      // mark all up-to-and-including i as visible
      this.rendered.forEach((r, idx) => {
        r.dom.classList.toggle('visible', idx <= i);
        r.dom.classList.toggle('active', idx === i);
      });
      this.edges.forEach(e => {
        e.pathEl.classList.remove('active', 'visible');
        if (e.toIdx <= i) e.pathEl.classList.add('visible');
        if (e.toIdx === i) e.pathEl.classList.add('active');
      });
      this.cur = i;
      this.scrollIntoView(i);
      if (this.onChange) {
        this.onChange(i, this.nodes.length,
          this.nodes[i],
          this.nodes[i - 1] || null,
          this.nodes[i + 1] || null);
      }
    },

    scrollIntoView(i) {
      const r = this.rendered[i]; if (!r) return;
      const rect = this.canvas.getBoundingClientRect();
      const cx = (r.x + r.w / 2) * this.scale + this.tx;
      const cy = (r.y + r.h / 2) * this.scale + this.ty;
      const margin = 80;
      let dx = 0, dy = 0;
      if (cx < margin) dx = margin - cx;
      else if (cx > rect.width - margin) dx = rect.width - margin - cx;
      if (cy < margin) dy = margin - cy;
      else if (cy > rect.height - margin) dy = rect.height - margin - cy;
      if (dx || dy) {
        this.tx += dx; this.ty += dy;
        this.applyTransform();
      }
    },

    play() {
      if (!this.nodes.length) return;
      this.cancel();
      if (this.cur >= this.nodes.length - 1) this.gotoIndex(0);
      this.timer = setInterval(() => {
        if (this.cur >= this.nodes.length - 1) { this.cancel(); return; }
        this.next();
      }, this.speedMs);
    },
    pause() { this.cancel(); },
    cancel() { if (this.timer) { clearInterval(this.timer); this.timer = null; } },
    setSpeed(ms) { this.speedMs = ms; if (this.timer) { this.cancel(); this.play(); } },

    reset() {
      this.cancel();
      this.cur = -1;
      this.rendered.forEach(r => r.dom.classList.remove('visible', 'active'));
      this.edges.forEach(e => e.pathEl.classList.remove('active', 'visible'));
      if (this.onChange) this.onChange(-1, this.nodes.length, null, null, this.nodes[0] || null);
    },

    // ---- pan / zoom ----
    bindCanvasInteractions() {
      let dragging = false, sx = 0, sy = 0, stx = 0, sty = 0;
      this.canvas.addEventListener('mousedown', e => {
        if (e.target.closest('.node')) return;
        dragging = true;
        this.canvas.classList.add('dragging');
        sx = e.clientX; sy = e.clientY; stx = this.tx; sty = this.ty;
      });
      window.addEventListener('mousemove', e => {
        if (!dragging) return;
        this.tx = stx + (e.clientX - sx);
        this.ty = sty + (e.clientY - sy);
        this.applyTransform();
      });
      window.addEventListener('mouseup', () => {
        dragging = false; this.canvas.classList.remove('dragging');
      });

      this.canvas.addEventListener('wheel', e => {
        e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const factor = Math.exp(-e.deltaY * 0.0015);
        const newScale = Math.max(0.25, Math.min(2.0, this.scale * factor));
        // keep mouse position fixed
        this.tx = mx - (mx - this.tx) * (newScale / this.scale);
        this.ty = my - (my - this.ty) * (newScale / this.scale);
        this.scale = newScale;
        this.applyTransform();
      }, { passive: false });
    },

    applyTransform() {
      this.viewport.style.transform =
        `translate(${this.tx}px, ${this.ty}px) scale(${this.scale})`;
      this.zoomPill.textContent = Math.round(this.scale * 100) + '%';
    },

    fit() {
      if (!this.rendered.length) return;
      const minX = Math.min(...this.rendered.map(r => r.x)) - 30;
      const minY = Math.min(...this.rendered.map(r => r.y)) - 30;
      const maxX = Math.max(...this.rendered.map(r => r.x + r.w)) + 30;
      const maxY = Math.max(...this.rendered.map(r => r.y + r.h)) + 30;
      const rect = this.canvas.getBoundingClientRect();
      const sx = rect.width  / (maxX - minX);
      const sy = rect.height / (maxY - minY);
      this.scale = Math.min(1.0, Math.min(sx, sy) * 0.95);
      this.tx = -minX * this.scale + (rect.width  - (maxX - minX) * this.scale) / 2;
      this.ty = -minY * this.scale + (rect.height - (maxY - minY) * this.scale) / 2;
      this.applyTransform();
    },
  };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c =>
      ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[c]);
  }

  global.Graph = Graph;
})(window);
