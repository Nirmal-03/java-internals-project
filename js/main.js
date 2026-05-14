/* ============================================================
 * main.js — wires UI: editor + controls + explainer + graph.
 * ============================================================ */
(function () {
  'use strict';

  const SAMPLE = `// Edit the code, then press "Run Flow".
public class Hello {
    static int counter = 0;

    public static void main(String[] args) {
        String name = "World";
        Greeter g = new Greeter(name);
        g.greet();
        counter = counter + 1;
        System.out.println("counter=" + counter);
    }
}

class Greeter {
    String who;

    Greeter(String w) {
        who = w;
    }

    void greet() {
        System.out.println("Hello, " + who + "!");
    }
}`;

  const codeEl   = document.getElementById('code');
  const gutter   = document.getElementById('gutter');
  const hl       = document.getElementById('hl');
  const runBtn   = document.getElementById('btn-run');
  const prevBtn  = document.getElementById('btn-prev');
  const nextBtn  = document.getElementById('btn-next');
  const stepLineBtn = document.getElementById('btn-step-line');
  const autoBtn  = document.getElementById('btn-auto');
  const resetBtn = document.getElementById('btn-reset');
  const sampleBtn= document.getElementById('btn-sample');
  const fitBtn   = document.getElementById('btn-fit');
  const speed    = document.getElementById('speed');
  const helpBtn  = document.getElementById('btn-help');
  const helpClose= document.getElementById('btn-close-help');
  const helpModal= document.getElementById('help-modal');

  const sTag    = document.getElementById('step-tag');
  const sNum    = document.getElementById('step-num');
  const sTitle  = document.getElementById('step-title');
  const sWhat   = document.getElementById('step-what');
  const sWhy    = document.getElementById('step-why');
  const sPurpose= document.getElementById('step-purpose');
  const sPrev   = document.getElementById('step-prev');
  const sNext   = document.getElementById('step-next');
  const progress = document.getElementById('progress');

  const sLine   = document.getElementById('step-line');
  const mindmapBtn = document.getElementById('btn-mindmap');

  // Remembers the last source-code line we knew about, so steps that don't
  // carry a line (e.g. <clinit>, PC update) still keep the highlight on the
  // most recent meaningful source line.
  let lastKnownLine = null;

  let autoPlaying = false;

  function refreshGutter() {
    const n = codeEl.value.split('\n').length || 1;
    let g = '';
    for (let i = 1; i <= n; i++) g += `<span class="gln">${i}</span>\n`;
    gutter.innerHTML = g;
    let h = '';
    for (let i = 0; i < n; i++) h += '<span class="ln"> </span>\n';
    hl.innerHTML = h;
  }

  function syncScroll() {
    gutter.scrollTop = codeEl.scrollTop;
    hl.scrollTop = codeEl.scrollTop;
    hl.scrollLeft = codeEl.scrollLeft;
  }

  function highlightLine(line) {
    const lns  = hl.querySelectorAll('.ln');
    const glns = gutter.querySelectorAll('.gln');
    lns.forEach(l  => l.classList.remove('active'));
    glns.forEach(l => l.classList.remove('active'));
    if (line && lns[line - 1]) {
      lns[line - 1].classList.add('active');
      if (glns[line - 1]) glns[line - 1].classList.add('active');
      const lineHeight = parseFloat(getComputedStyle(codeEl).lineHeight) || 20;
      const target = (line - 1) * lineHeight - codeEl.clientHeight / 2;
      codeEl.scrollTop = Math.max(0, target);
      gutter.scrollTop = codeEl.scrollTop;
      hl.scrollTop = codeEl.scrollTop;
    }
  }

  function speedToMs(v) {
    const min = 200, max = 1800;
    return Math.round(max - ((v - 1) / 9) * (max - min));
  }

  function runFlow() {
    try {
      const parsed = JavaParser.parse(codeEl.value);
      const nodes  = JavaFlow.build(parsed);
      lastKnownLine = null;
      Graph.load(nodes);
      Graph.gotoIndex(0);
      progress.textContent = `1 / ${nodes.length}`;
      hideDoneBanner();
    } catch (err) {
      console.error(err);
      sTitle.textContent = 'Parse error';
      sWhat.textContent  = String(err.message || err);
    }
  }

  Graph.onChange = (cur, total, node, prev, next) => {
    progress.textContent = `${cur + 1} / ${total}`;
    if (!node) {
      sTag.textContent = 'IDLE';
      sNum.textContent = '—';
      sLine.classList.add('hidden');
      sTitle.textContent = 'Press “Run Flow” to begin';
      sWhat.textContent  = 'Each JVM action becomes a node. Connections show the exact order of execution.';
      sWhy.textContent   = '—';
      sPurpose.textContent = '—';
      sPrev.textContent = '—'; sNext.textContent = next ? next.title : '—';
      lastKnownLine = null;
      highlightLine(null);
      return;
    }
    sTag.textContent = (node.cat || 'NODE').toUpperCase();
    sNum.textContent = `step ${cur + 1} of ${total}`;
    sTitle.textContent = node.title;
    sWhat.textContent    = node.what    || node.subtitle || '—';
    sWhy.textContent     = node.why     || (prev ? `Continues from “${prev.title}”.` : 'Start of the program.');
    sPurpose.textContent = node.purpose || '—';
    sPrev.textContent  = prev ? `${prev.title}` : '— start —';
    sNext.textContent  = next ? `${next.title}` : '— end —';

    // Show "line N" badge + highlight; if this step has no line, keep the
    // last known one so the user can still see what part of source is running.
    const effectiveLine = node.line || lastKnownLine;
    if (node.line) lastKnownLine = node.line;
    if (effectiveLine) {
      sLine.textContent = 'line ' + effectiveLine;
      sLine.classList.remove('hidden');
    } else {
      sLine.classList.add('hidden');
    }
    highlightLine(effectiveLine);

    prevBtn.disabled = cur <= 0;
    nextBtn.disabled = cur >= total - 1;

    if (cur === total - 1) showDoneBanner();
    else hideDoneBanner();
  };

  function showDoneBanner() {
    if (document.querySelector('.done-banner')) return;
    const canvas = document.getElementById('canvas');
    const b = document.createElement('div');
    b.className = 'done-banner';
    b.innerHTML = `✅ Flow complete — view it as a mindmap? <button id="open-mm">🧠 Open Mindmap</button>`;
    canvas.appendChild(b);
    b.querySelector('#open-mm').addEventListener('click', openMindmap);
  }
  function hideDoneBanner() {
    const b = document.querySelector('.done-banner'); if (b) b.remove();
  }

  function openMindmap() {
    if (!Graph.nodes.length) runFlow();
    Mindmap.open(Graph.nodes, idx => Graph.gotoIndex(idx));
  }

  // ---- buttons ----
  runBtn.addEventListener('click', () => { autoPlaying = false; autoBtn.textContent = 'Auto-play'; runFlow(); });
  prevBtn.addEventListener('click', () => { Graph.pause(); autoPlaying = false; autoBtn.textContent = 'Auto-play'; Graph.prev(); });
  nextBtn.addEventListener('click', () => { Graph.pause(); autoPlaying = false; autoBtn.textContent = 'Auto-play'; Graph.next(); });

  // "Step Line" — debugger-style step over: advance until we land on a node
  // whose source line is different from the current one (i.e. the next
  // executable Java line). Internal sub-steps for the same line are skipped.
  function stepToNextLine() {
    Graph.pause();
    autoPlaying = false;
    autoBtn.textContent = 'Auto-play';
    const nodes = Graph.nodes || [];
    if (!nodes.length) return;
    const cur = Graph.cur;
    // Find the most recent line on or before current step.
    let curLine = null;
    for (let i = Math.max(0, cur); i >= 0; i--) {
      if (nodes[i] && nodes[i].line) { curLine = nodes[i].line; break; }
    }
    // Walk forward to the next node whose .line exists and differs.
    for (let i = cur + 1; i < nodes.length; i++) {
      const ln = nodes[i] && nodes[i].line;
      if (ln && ln !== curLine) { Graph.gotoIndex(i); return; }
    }
    // No more source lines — jump to the final step (JVM Shutdown).
    Graph.gotoIndex(nodes.length - 1);
  }
  stepLineBtn.addEventListener('click', stepToNextLine);
  autoBtn.addEventListener('click', () => {
    if (!Graph.nodes.length) runFlow();
    autoPlaying = !autoPlaying;
    if (autoPlaying) {
      autoBtn.textContent = '⏸ Pause';
      Graph.setSpeed(speedToMs(parseInt(speed.value, 10)));
      Graph.play();
    } else {
      autoBtn.textContent = 'Auto-play';
      Graph.pause();
    }
  });
  resetBtn.addEventListener('click', () => { Graph.reset(); autoPlaying = false; autoBtn.textContent = 'Auto-play'; });
  sampleBtn.addEventListener('click', () => { codeEl.value = SAMPLE; refreshGutter(); });
  fitBtn.addEventListener('click', () => Graph.fit());
  speed.addEventListener('input', e => Graph.setSpeed(speedToMs(parseInt(e.target.value, 10))));

  helpBtn.addEventListener('click', () => helpModal.classList.remove('hidden'));
  helpClose.addEventListener('click', () => helpModal.classList.add('hidden'));
  helpModal.addEventListener('click', e => { if (e.target === helpModal) helpModal.classList.add('hidden'); });

  codeEl.addEventListener('input', refreshGutter);
  codeEl.addEventListener('scroll', syncScroll);

  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); runFlow(); }
    if (document.activeElement === codeEl) return;
    if (e.key === 'ArrowRight') Graph.next();
    if (e.key === 'ArrowLeft')  Graph.prev();
    if (e.key === ' ')          { e.preventDefault(); autoBtn.click(); }
    if (e.key === 'F10')        { e.preventDefault(); stepToNextLine(); }
  });

  // boot
  Graph.init();
  Mindmap.init();
  mindmapBtn.addEventListener('click', openMindmap);
  codeEl.value = SAMPLE;
  refreshGutter();
  runFlow();
  prevBtn.disabled = true;
})();
