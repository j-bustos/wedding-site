// Find your seat: venue map renderer for thebustos2026.com/seating.
// Draws the final reception floor plan from venue-layout.json into an <svg>, with the guest's table highlighted.
// Plain browser JavaScript, no dependencies. Used client-side after /api/seat returns the guest's table.
//
//   import layout from '../data/venue-layout.json';
//   import { renderVenueMap, describeTable } from '../lib/venue-map.js';
//   renderVenueMap(svgElement, layout, '7');        // highlight Table 7
//   renderVenueMap(svgElement, layout, 'sweetheart'); // highlight the sweetheart table
//   describeTable(layout, '7');                     // "Right side as you walk in, middle of the room"
//
// The entrance is at the bottom of the drawing, where the guest stands, so left and right match the guest's view.

const NS = 'http://www.w3.org/2000/svg';
const INK = '#2E4636';
const CIN = '#9C4F22';
const TINT = '#F6E6DA';
const FONT = 'Jost, -apple-system, "Segoe UI", sans-serif';

function el(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}

function txt(parent, x, y, s, size, o = {}) {
  const t = el('text', {
    x, y,
    fill: o.fill || INK,
    'font-size': size,
    'font-weight': o.weight || 600,
    'text-anchor': 'middle',
    'letter-spacing': o.ls != null ? o.ls : 1.5,
    'font-family': FONT
  }, parent);
  if (o.rotate) t.setAttribute('transform', `rotate(90 ${x} ${y})`);
  t.textContent = s;
  return t;
}

const hasBox = (it) => typeof it.w === 'number' && typeof it.h === 'number';

function wrapLines(label, w, size) {
  const maxChars = Math.max(3, Math.floor((w - 10) / (size * 0.66)));
  const words = String(label || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const wd of words) {
    const next = cur ? cur + ' ' + wd : wd;
    if (next.length > maxChars && cur) { lines.push(cur); cur = wd; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 4);
}

function boxLabel(g, it, size) {
  const vertical = it.h > it.w * 1.8 && it.w < 70;
  if (vertical) { txt(g, it.w / 2, it.h / 2 + size * 0.35, it.label || '', size, { rotate: true, ls: 3 }); return; }
  const lines = wrapLines(it.label, it.w, size);
  const lh = size * 1.25;
  const top = it.h / 2 - ((lines.length - 1) * lh) / 2 + size * 0.35;
  lines.forEach((ln, i) => txt(g, it.w / 2, top + i * lh, ln, size));
}

function chair(g, x, y, hot) {
  el('circle', { cx: x, cy: y, r: 6, fill: hot ? TINT : '#fff', stroke: hot ? CIN : INK, 'stroke-width': 1.6 }, g);
}

function transformOf(it) {
  let t = `translate(${it.x} ${it.y})`;
  const a = it.ang || 0;
  if (a) t += hasBox(it) ? ` rotate(${a} ${it.w / 2} ${it.h / 2})` : ` rotate(${a})`;
  return t;
}

function isTarget(it, highlight) {
  if (highlight == null || highlight === '') return false;
  const h = String(highlight).trim().toLowerCase();
  if (it.type === 'sweet') return h === 'sweetheart' || h === '0';
  if (it.type === 'round' || it.type === 'long') return String(it.num) === h.replace(/^table\s*/, '');
  return false;
}

function drawItem(it, hot) {
  const g = el('g', { transform: transformOf(it) });
  const fs = it.fs || 0;
  const tableFill = hot ? CIN : '#fff';
  const tableStroke = hot ? CIN : INK;
  const numFill = hot ? '#fff' : INK;
  switch (it.type) {
    case 'round': {
      if (hot) el('circle', { r: 64, fill: CIN, 'fill-opacity': 0.14 }, g);
      const n = Math.max(0, it.chairs | 0);
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n - Math.PI / 2;
        chair(g, 42 * Math.cos(a), 42 * Math.sin(a), hot);
      }
      el('circle', { r: 30, fill: tableFill, stroke: tableStroke, 'stroke-width': 2.5 }, g);
      txt(g, 0, (fs || 18) * 0.36, it.num || '', fs || 18, { ls: 0, fill: numFill });
      break;
    }
    case 'long': {
      if (hot) el('rect', { x: -28, y: -28, width: it.w + 56, height: it.h + 56, rx: 20, fill: CIN, 'fill-opacity': 0.14 }, g);
      const vert = it.h >= it.w;
      const L = vert ? it.h : it.w;
      const S = vert ? it.w : it.h;
      const n = Math.max(0, it.side | 0);
      const m = Math.max(0, it.ends | 0);
      for (let i = 0; i < n; i++) {
        const p = n === 1 ? L / 2 : 10 + (i * (L - 20)) / (n - 1);
        if (vert) { chair(g, -10, p, hot); chair(g, S + 10, p, hot); } else { chair(g, p, -10, hot); chair(g, p, S + 10, hot); }
      }
      for (let j = 0; j < m; j++) {
        const q = S * ((j + 1) / (m + 1));
        if (vert) { chair(g, q, -10, hot); chair(g, q, L + 10, hot); } else { chair(g, -10, q, hot); chair(g, L + 10, q, hot); }
      }
      el('rect', { width: it.w, height: it.h, fill: tableFill, stroke: tableStroke, 'stroke-width': 2.5 }, g);
      txt(g, it.w / 2, it.h / 2 + (fs || 17) * 0.36, it.num || '', fs || 17, { ls: 0, fill: numFill });
      break;
    }
    case 'sweet': {
      if (hot) el('rect', { x: -24, y: -24, width: it.w + 48, height: it.h + 64, rx: 18, fill: CIN, 'fill-opacity': 0.14 }, g);
      el('rect', { width: it.w, height: it.h, fill: tableFill, stroke: tableStroke, 'stroke-width': 2.5 }, g);
      if (hot) { const lines = wrapLines(it.label, it.w, fs || 13); lines.forEach((ln, i) => txt(g, it.w / 2, it.h / 2 + 4.5 + i * 16 - (lines.length - 1) * 8, ln, fs || 13, { fill: '#fff' })); }
      else boxLabel(g, it, fs || 13);
      chair(g, it.w / 2 - 17, it.h + 16, hot);
      chair(g, it.w / 2 + 17, it.h + 16, hot);
      break;
    }
    case 'box':
      el('rect', { width: it.w, height: it.h, fill: '#fff', stroke: INK, 'stroke-width': 2.5 }, g);
      boxLabel(g, it, fs || (it.h < 26 ? 9.5 : (Math.min(it.w, it.h) > 120 ? 20 : 13)));
      break;
    case 'stairs': {
      el('rect', { width: it.w, height: it.h, fill: '#fff', stroke: INK, 'stroke-width': 2.5 }, g);
      const vert = it.h >= it.w;
      const L = vert ? it.h : it.w;
      let d = '';
      for (let p = 20; p < L - 6; p += 20) d += vert ? `M0 ${p} H${it.w} ` : `M${p} 0 V${it.h} `;
      el('path', { d, stroke: INK, 'stroke-width': 1.5 }, g);
      txt(g, it.w / 2, it.h + 22, it.label || 'STAIRS', fs || 12);
      break;
    }
    case 'restrooms': {
      el('rect', { width: it.w, height: it.h, fill: '#fff', stroke: INK, 'stroke-width': 2.5 }, g);
      const cx = it.w / 2;
      const top = Math.max(14, it.h / 2 - 34);
      el('circle', { cx: cx - 14, cy: top + 8, r: 6, fill: INK }, g);
      el('rect', { x: cx - 20, y: top + 17, width: 12, height: 24, rx: 3, fill: INK }, g);
      el('circle', { cx: cx + 14, cy: top + 8, r: 6, fill: INK }, g);
      el('path', { d: `M${cx + 14} ${top + 16} L${cx + 4} ${top + 42} H${cx + 24} Z`, fill: INK }, g);
      txt(g, cx, top + 66, it.label || 'RESTROOMS', fs || 11, { ls: 1 });
      break;
    }
    case 'photo': {
      el('rect', { width: it.w, height: it.h, fill: '#fff', stroke: INK, 'stroke-width': 2.5 }, g);
      const cx = it.w / 2;
      const top = Math.max(10, it.h / 2 - 44);
      el('rect', { x: cx - 16, y: top + 6, width: 32, height: 22, rx: 4, fill: 'none', stroke: INK, 'stroke-width': 2 }, g);
      el('circle', { cx, cy: top + 17, r: 6, fill: 'none', stroke: INK, 'stroke-width': 2 }, g);
      const size = fs || 12;
      wrapLines(it.label || 'PHOTO BOOTH', it.w, size).forEach((ln, i) => txt(g, cx, top + 54 + i * size * 1.4, ln, size));
      break;
    }
    case 'foyer': {
      const open = Math.round(it.h * 0.37);
      el('path', { d: `M0 ${open} V0 H${it.w} V${open}`, fill: 'none', stroke: INK, 'stroke-width': 3.5 }, g);
      break;
    }
    case 'chair':
      el('circle', { r: 7, fill: '#fff', stroke: INK, 'stroke-width': 2 }, g);
      break;
    case 'arrow': {
      const a = el('g', { transform: `rotate(${it.rot || 0})` }, g);
      el('path', { d: 'M5 -8 L-5 0 L5 8', fill: 'none', stroke: CIN, 'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, a);
      break;
    }
    case 'text':
      txt(g, 0, 0, it.label || '', fs || 11, { ls: 2 });
      break;
    case 'you':
      el('circle', { r: 7, fill: CIN }, g);
      el('circle', { r: 13, fill: 'none', stroke: CIN, 'stroke-width': 1.5, 'stroke-opacity': 0.5 }, g);
      txt(g, 0, 28, it.label || 'YOU ARE HERE', fs || 10, { fill: CIN, ls: 1 });
      break;
    case 'entrance':
      el('rect', { x: -50, y: -18, width: 100, height: 36, rx: 18, fill: INK }, g);
      txt(g, 0, 5, it.label || 'ENTRANCE', fs || 13, { fill: '#fff', ls: 2 });
      break;
    default:
      return null;
  }
  return g;
}

export function renderVenueMap(svg, layout, highlight) {
  const room = layout.room || { w: 800, h: 1000 };
  const items = Array.isArray(layout.items) ? layout.items : [];
  svg.setAttribute('viewBox', `0 0 ${room.w} ${room.h + 60}`);
  svg.setAttribute('role', 'img');
  while (svg.firstChild) svg.removeChild(svg.firstChild);

  el('rect', { x: 4, y: 4, width: room.w - 8, height: room.h - 4, fill: '#fff' }, svg);
  const ent = items.find((i) => i.type === 'entrance');
  const R = room.w - 4;
  const B = room.h;
  const gx = ent ? Math.min(Math.max(ent.x, 60), room.w - 60) : null;
  el('path', {
    d: gx == null ? `M4 ${B} L4 4 L${R} 4 L${R} ${B} Z` : `M${gx - 50} ${B} L4 ${B} L4 4 L${R} 4 L${R} ${B} L${gx + 50} ${B}`,
    fill: 'none', stroke: INK, 'stroke-width': 5
  }, svg);

  let target = null;
  for (const it of items) {
    if (isTarget(it, highlight)) { target = it; continue; }
    const g = drawItem(it, false);
    if (g) svg.appendChild(g);
  }
  if (target) { const g = drawItem(target, true); if (g) svg.appendChild(g); }

  const name = target ? (target.type === 'sweet' ? 'the sweetheart table' : `table ${target.num}`) : null;
  svg.setAttribute('aria-label', name
    ? `Reception floor plan, entrance at the bottom. Your seat, ${name}, is highlighted.`
    : 'Reception floor plan with table numbers, entrance at the bottom.');
  return target;
}

export function describeTable(layout, highlight) {
  const room = layout.room || { w: 800, h: 1000 };
  const it = (layout.items || []).find((i) => isTarget(i, highlight));
  if (!it) return '';
  if (it.type === 'sweet') return 'Just past the foyer, in front of you as you walk in';
  const cx = hasBox(it) ? it.x + it.w / 2 : it.x;
  const cy = hasBox(it) ? it.y + it.h / 2 : it.y;
  const side = cx < room.w / 2 ? 'left' : 'right';
  const f = cy / room.h;
  const depth = f > 0.74 ? 'near the entrance' : f >= 0.45 ? 'middle of the room' : 'toward the stage';
  if (it.type === 'long') return `Long table on your ${side}, ${depth}`;
  const wall = cx < 120 || cx > room.w - 120 ? ', along the wall' : '';
  return `${side === 'left' ? 'Left' : 'Right'} side as you walk in, ${depth}${wall}`;
}
