const NS = 'http://www.w3.org/2000/svg';
const ink = document.getElementById('ink');
const labels = document.getElementById('labels');
const cursor = document.getElementById('cursor');
const STROKE = { stroke: '#38bdf8', 'stroke-width': 4, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };

function svg(tag, attrs) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  ink.appendChild(el);
  return el;
}

function label(x, y, text) {
  if (!text) return;
  const el = document.createElement('div');
  el.className = 'label';
  el.textContent = text;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  labels.appendChild(el);
}

function clear() {
  ink.querySelectorAll(':scope > :not(defs)').forEach((n) => n.remove());
  labels.replaceChildren();
}

const draw = {
  point: (it) => {
    svg('circle', { cx: it.x, cy: it.y, r: 18, ...STROKE });
    svg('circle', { cx: it.x, cy: it.y, r: 5, fill: '#38bdf8' });
    label(it.x + 18, it.y, it.label);
  },
  box: (it) => {
    svg('rect', { x: it.x, y: it.y, width: it.w || 0, height: it.h || 0, rx: 8, ...STROKE });
    label(it.x + (it.w || 0), it.y, it.label);
  },
  arrow: (it) => {
    svg('line', { x1: it.x, y1: it.y, x2: it.to_x, y2: it.to_y, ...STROKE, 'marker-end': 'url(#head)' });
    label(it.x, it.y, it.label);
  },
  text: (it) => label(it.x - 12, it.y, it.label),
  path: (it) => {
    if (!it.points || !it.points.length) return;
    svg('polyline', { points: it.points.map((p) => `${p.x},${p.y}`).join(' '), ...STROKE });
    label(it.points[0].x, it.points[0].y, it.label);
  },
};

sky.on('overlay:annotate', ({ items, clear: wipe }) => {
  if (wipe) clear();
  for (const it of items) (draw[it.type] || (() => {}))(it);
});

sky.on('overlay:clear', clear);

sky.on('overlay:busy', (busy) => {
  document.body.classList.toggle('busy', busy);
  if (busy) clear();
});

sky.on('overlay:cursor', (p, kind) => {
  if (!p) return cursor.classList.remove('on');
  cursor.classList.add('on');
  cursor.style.transform = `translate(${p.x}px, ${p.y}px)`;
  if (kind && kind.includes('click')) {
    const r = document.createElement('div');
    r.className = 'ripple';
    r.style.left = `${p.x}px`;
    r.style.top = `${p.y}px`;
    document.body.appendChild(r);
    setTimeout(() => r.remove(), 500);
  }
});
