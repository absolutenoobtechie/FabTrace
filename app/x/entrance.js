// Entrance world: a 2.5D isometric canvas of the simulated fab campus.
// Water particles follow the same path as the engine topology
// (reservoir → purification → shared line → fab → reclaim → cooling).
// Four places in the world map to the four intents; an accessible HTML menu
// carries the same choices, so nothing depends on finding a hotspot.

const COS = Math.cos(Math.PI / 6); const SIN = Math.sin(Math.PI / 6);
const PAL = {
  skyTop: '#f4ede2', skyBottom: '#ecd9c2', ground: '#e6dccb', groundEdge: '#d6c8b2', grid: 'rgba(120,100,70,.08)',
  top: '#fbf8f2', left: '#e7ddcd', right: '#cfc1ab', ink: '#1d1b17', inkSoft: 'rgba(29,27,23,.55)',
  orange: '#ee5a24', glow: '#ffb27a', water: '#2a97a1', waterLight: '#8fd4d4', waterDeep: '#17707a', reclaim: '#7d9a62', steel: '#3b3933',
};

const OBJECTS = [
  { id: 'challenge', label: 'The reservoir', verb: 'Challenge', anchor: [5.2, 12.2, 1.4] },
  { id: 'discover', label: 'Purification plant', verb: 'Discover', anchor: [11.6, 10.6, 3.6] },
  { id: 'operate', label: 'The fab', verb: 'Operate', anchor: [16.5, 4.2, 4.6] },
  { id: 'validate', label: 'Science lab', verb: 'Validate', anchor: [4.6, 3.8, 3.9] },
];

const PIPE_PATH = [[7.6, 12.4], [9.4, 12.4], [9.4, 11.6], [10.4, 11.6], [13.6, 11.6], [14.6, 11.6], [14.6, 8.6], [14.6, 6.4], [16.2, 6.4]];
const RECLAIM_PATH = [[20.6, 8.2], [20.6, 10.4], [19.8, 10.4], [19.8, 12.2], [21.2, 12.2]];

export function createEntrance({ canvas, stage, pins, onChoose, onHover }) {
  const ctx = canvas.getContext('2d');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let W = 0; let H = 0; let stageLeft = 0; let dpr = 1; let scale = 30; let ox = 0; let oy = 0;
  let mouse = { x: -1e4, y: -1e4, nx: 0, ny: 0 }; let cam = { x: 0, y: 0 };
  let hover = null; let lift = Object.fromEntries(OBJECTS.map(o => [o.id, 0]));
  let zoom = null; let raf = 0; let alive = true; let t0 = performance.now();
  const hit = new Map();
  const drops = Array.from({ length: 34 }, (_, i) => ({ s: i / 34, path: 0 }));
  const reclaimDrops = Array.from({ length: 10 }, (_, i) => ({ s: i / 10 }));
  const steam = Array.from({ length: 18 }, (_, i) => ({ k: i / 18, tower: i % 2 }));
  // Rain over the catchment: short dashes drifting toward the reservoir that bend around the cursor.
  const rain = Array.from({ length: 130 }, () => ({ x: Math.random(), y: Math.random(), a: 0, v: 0.6 + Math.random() * 0.8 }));

  const P = (x, y, z = 0) => [ox + (x - y) * COS * scale + cam.x, oy + (x + y) * SIN * scale - z * scale + cam.y];

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const r = stage.getBoundingClientRect(); const c = canvas.getBoundingClientRect();
    const sx = r.left - c.left; const sy = r.top - c.top; stageLeft = W > 900 ? sx : 0;
    // World bounds in iso units: x 0..24, y 0..16 → width (24+16)*COS, height (24+16)*SIN + 6 (heights) + pins
    const worldW = (24 + 16) * COS; const worldH = (24 + 16) * SIN + 7.2;
    scale = Math.max(8, Math.min(r.width / worldW, r.height / worldH));
    ox = sx + r.width / 2 - ((24 - 16) / 2) * COS * scale;
    oy = sy + (r.height - worldH * scale) / 2 + 7.2 * scale - 0.6 * scale;
    draw(performance.now());
  }

  function poly(points, fill, stroke) {
    ctx.beginPath(); points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }

  function box(x, y, z, w, d, h, { top = PAL.top, left = PAL.left, right = PAL.right, stroke = 'rgba(29,27,23,.35)' } = {}) {
    const a = P(x, y + d, z), b = P(x + w, y + d, z), c = P(x + w, y, z);
    const a2 = P(x, y + d, z + h), b2 = P(x + w, y + d, z + h), c2 = P(x + w, y, z + h), d2 = P(x, y, z + h);
    poly([a, b, b2, a2], left, stroke); poly([b, c, c2, b2], right, stroke); poly([d2, c2, b2, a2], top, stroke);
    return [P(x, y, z), a, b, c, d2, c2, b2, a2];
  }

  function cylinder(cx, cy, z, r, h, { side = PAL.left, top = PAL.top, fillLevel = null, fillColor = PAL.water } = {}) {
    const [x0, y0] = P(cx, cy, z); const [, y1] = P(cx, cy, z + h);
    const rx = r * scale * 1.06; const ry = rx * 0.5;
    const g = ctx.createLinearGradient(x0 - rx, 0, x0 + rx, 0); g.addColorStop(0, top); g.addColorStop(0.45, side); g.addColorStop(1, PAL.right);
    ctx.beginPath(); ctx.ellipse(x0, y0, rx, ry, 0, 0, Math.PI); ctx.lineTo(x0 - rx, y1); ctx.ellipse(x0, y1, rx, ry, 0, Math.PI, 0, true); ctx.closePath();
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = 'rgba(29,27,23,.35)'; ctx.lineWidth = 1; ctx.stroke();
    if (fillLevel != null) { ctx.fillStyle = fillColor; ctx.globalAlpha *= 0.85; const yl = y0 - (y0 - y1) * fillLevel; ctx.fillRect(x0 - rx * 0.12, yl, rx * 0.24, y0 - yl - ry * 0.2); ctx.globalAlpha /= 0.85; }
    ctx.beginPath(); ctx.ellipse(x0, y1, rx, ry, 0, 0, Math.PI * 2); ctx.fillStyle = top; ctx.fill(); ctx.stroke();
    return [[x0 - rx, y0 + ry], [x0 + rx, y0 + ry], [x0 + rx, y1 - ry], [x0 - rx, y1 - ry]];
  }

  function hull(points) {
    const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = []; for (const p of pts) { while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop(); lower.push(p); }
    const upper = []; for (const p of pts.reverse()) { while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop(); upper.push(p); }
    upper.pop(); lower.pop(); return lower.concat(upper);
  }

  function register(id, points) { const path = new Path2D(); hull(points).forEach(([x, y], i) => i ? path.lineTo(x, y) : path.moveTo(x, y)); path.closePath(); hit.set(id, path); }

  function along(path, s) {
    const segs = []; let total = 0;
    for (let i = 1; i < path.length; i += 1) { const l = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); segs.push(l); total += l; }
    let d = s * total;
    for (let i = 0; i < segs.length; i += 1) { if (d <= segs[i]) { const k = d / segs[i]; return [path[i][0] + (path[i + 1][0] - path[i][0]) * k, path[i][1] + (path[i + 1][1] - path[i][1]) * k]; } d -= segs[i]; }
    return path.at(-1);
  }

  function pipe(path, color, z = 0.18) {
    ctx.beginPath(); path.forEach(([x, y], i) => { const [px, py] = P(x, y, z); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.strokeStyle = 'rgba(29,27,23,.55)'; ctx.lineWidth = Math.max(3, scale * 0.2); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.6, scale * 0.12); ctx.stroke();
  }

  function dim() { return 1; }

  function drawGround() {
    const sky = ctx.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, PAL.skyTop); sky.addColorStop(1, PAL.skyBottom);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    const sun = P(22, -6, 8); const rg = ctx.createRadialGradient(sun[0], sun[1], 0, sun[0], sun[1], scale * 18);
    rg.addColorStop(0, 'rgba(255,190,130,.45)'); rg.addColorStop(1, 'rgba(255,190,130,0)'); ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    const [rx, ry] = P(5, 12.2, 0);
    ctx.lineCap = 'round';
    for (const d of rain) {
      if (!reduced.matches) { d.y += 0.0009 * d.v; d.x += 0.00025 * d.v; if (d.y > 1 || d.x > 1) { d.y = 0; d.x = Math.random(); } }
      const px = stageLeft + d.x * (W - stageLeft); const py = d.y * H;
      let ang = Math.atan2(ry - py, rx - px);
      const dx = px - mouse.x; const dy = py - mouse.y; const dist = Math.hypot(dx, dy); const near = Math.max(0, 1 - dist / 160);
      if (near > 0) ang += near * 1.6 * Math.sign(dx * Math.sin(ang) - dy * Math.cos(ang) || 1);
      d.a += (ang - d.a) * 0.12;
      const len = 4 + near * 6; const ox2 = near * dx / Math.max(1, dist) * 14; const oy2 = near * dy / Math.max(1, dist) * 14;
      ctx.strokeStyle = near > 0 ? `rgba(31,138,150,${0.35 + near * 0.5})` : 'rgba(80,70,55,.22)'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(px + ox2, py + oy2); ctx.lineTo(px + ox2 + Math.cos(d.a) * len, py + oy2 + Math.sin(d.a) * len); ctx.stroke();
    }
    // Plinth: the campus sits on a slab, like an exhibition model.
    const corners = [P(0, 0), P(24, 0), P(24, 16), P(0, 16)];
    const edge = 0.7;
    poly([P(0, 16), P(24, 16), P(24, 16, -edge), P(0, 16, -edge)], PAL.groundEdge, 'rgba(29,27,23,.25)');
    poly([P(24, 0), P(24, 16), P(24, 16, -edge), P(24, 0, -edge)], '#c9b99f', 'rgba(29,27,23,.25)');
    poly(corners, PAL.ground, 'rgba(29,27,23,.25)');
    ctx.strokeStyle = PAL.grid; ctx.lineWidth = 1;
    for (let i = 1; i < 24; i += 1) { const [a, b] = [P(i, 0), P(i, 16)]; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); }
    for (let j = 1; j < 16; j += 1) { const [a, b] = [P(0, j), P(24, j)]; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); }
  }

  function drawReservoir(t) {
    ctx.globalAlpha = dim('challenge');
    const z = lift.challenge * 0.5;
    const rim = [P(2, 9.4, z), P(8, 9.4, z), P(8, 15, z), P(2, 15, z)];
    poly(rim, '#d9ccb6', 'rgba(29,27,23,.35)');
    const inner = [P(2.4, 9.8, z), P(7.6, 9.8, z), P(7.6, 14.6, z), P(2.4, 14.6, z)];
    const g = ctx.createLinearGradient(inner[0][0], inner[0][1], inner[2][0], inner[2][1]); g.addColorStop(0, PAL.waterLight); g.addColorStop(1, PAL.water);
    poly(inner, g);
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1.2;
    for (let k = 0; k < 6; k += 1) {
      const ph = reduced.matches ? 0 : (t / 2400 + k / 6) % 1;
      const yy = 10.2 + ph * 4.2; const [a, b] = [P(2.8 + (k % 2), yy, z), P(4.6 + (k % 2), yy, z)];
      ctx.globalAlpha = dim('challenge') * (1 - Math.abs(ph - 0.5) * 2) * 0.8; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
    }
    ctx.globalAlpha = dim('challenge');
    const pts = [...rim, ...box(6.6, 11.6, z, 1.2, 1.2, 1.3, { top: '#f8f3ea' })];
    box(6.9, 11.9, z + 1.3, 0.6, 0.6, 0.35, { top: PAL.orange, left: '#c94a1c', right: '#a83c15' });
    register('challenge', pts);
    ctx.globalAlpha = 1;
  }

  function drawPlant() {
    ctx.globalAlpha = dim('discover');
    const z = lift.discover * 0.5;
    const pts = [...box(9.6, 10, z, 4.4, 2.6, 1.1)];
    for (let i = 0; i < 4; i += 1) pts.push(...cylinder(10.2 + i * 0.85, 9.5, z + 1.1, 0.32, 1.5, { top: '#f6f1e8' }));
    pts.push(...cylinder(13.2, 9.0, z, 0.95, 3.2, { fillLevel: 0.72, fillColor: PAL.water }));
    register('discover', pts);
    ctx.globalAlpha = 1;
  }

  function drawFab(t) {
    ctx.globalAlpha = dim('operate');
    const z = lift.operate * 0.5;
    const x = 15.6, y = 1.2, w = 7.6, d = 5.6, h = 2.8;
    const pts = box(x, y, z, w, d, h, { top: '#f2ece2' });
    // Glowing cleanroom windows on the left face.
    for (let i = 0; i < 6; i += 1) {
      const wx = x + 0.5 + i * 1.18; const flick = reduced.matches ? 1 : 0.85 + 0.15 * Math.sin(t / 700 + i * 1.7);
      const a = P(wx, y + d, z + 0.8), b = P(wx + 0.8, y + d, z + 0.8), c = P(wx + 0.8, y + d, z + 2.0), e = P(wx, y + d, z + 2.0);
      ctx.globalAlpha = dim('operate') * flick; poly([a, b, c, e], PAL.glow, 'rgba(29,27,23,.35)'); ctx.globalAlpha = dim('operate');
    }
    // Sawtooth roof.
    for (let i = 0; i < 5; i += 1) {
      const rx = x + 0.3 + i * 1.46;
      const p1 = P(rx, y + 0.3, z + h), p2 = P(rx, y + d - 0.3, z + h), p3 = P(rx + 1.2, y + d - 0.3, z + h), p4 = P(rx + 1.2, y + 0.3, z + h);
      const q1 = P(rx + 1.2, y + 0.3, z + h + 0.9), q2 = P(rx + 1.2, y + d - 0.3, z + h + 0.9);
      poly([p2, p3, q2], PAL.left, 'rgba(29,27,23,.3)'); poly([p1, p2, q2, q1], '#f7f3ec', 'rgba(29,27,23,.3)'); poly([p4, p3, q2, q1], 'rgba(143,212,212,.75)', 'rgba(29,27,23,.3)');
      pts.push(q1, q2);
    }
    // Utility stack + blinking light.
    pts.push(...box(x + w - 1.0, y - 0.4, z, 0.7, 0.7, h + 2.2, { top: PAL.steel, left: '#4a4740', right: '#2f2d29' }));
    const [lx, ly] = P(x + w - 0.65, y - 0.05, z + h + 2.4);
    ctx.fillStyle = (reduced.matches || Math.sin(t / 420) > 0) ? PAL.orange : '#7a3a20'; ctx.beginPath(); ctx.arc(lx, ly, Math.max(2, scale * 0.12), 0, Math.PI * 2); ctx.fill();
    register('operate', pts);
    ctx.globalAlpha = 1;
  }

  function drawLab(t) {
    ctx.globalAlpha = dim('validate');
    const z = lift.validate * 0.5;
    const pts = box(2.6, 2.4, z, 3.6, 3.0, 1.6, { top: '#f7f2ea' });
    pts.push(...box(3.4, 2.9, z + 1.6, 1.8, 1.8, 0.6));
    const [cx, cy] = P(4.3, 3.8, z + 2.2);
    const r = 0.95 * scale;
    ctx.beginPath(); ctx.ellipse(cx, cy, r, r * 0.5, 0, 0, Math.PI); ctx.arc(cx, cy, r, 0, Math.PI, true); ctx.closePath();
    const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy); g.addColorStop(0, '#fffdf8'); g.addColorStop(1, '#cdbfa8'); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = 'rgba(29,27,23,.35)'; ctx.stroke();
    // Slit in the dome, with a slow sweep: the instrument "observing".
    const ang = reduced.matches ? -0.6 : -Math.PI / 2 + Math.sin(t / 2600) * 0.6;
    ctx.strokeStyle = PAL.ink; ctx.lineWidth = Math.max(2, scale * 0.14); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * r * 0.95, cy + Math.sin(ang) * r * 0.95); ctx.stroke();
    pts.push([cx - r, cy], [cx + r, cy], [cx, cy - r]);
    // Data panel on the facade.
    const a = P(2.9, 5.4, z + 0.4), b = P(5.6, 5.4, z + 0.4), c = P(5.6, 5.4, z + 1.25), e = P(2.9, 5.4, z + 1.25);
    poly([a, b, c, e], PAL.ink);
    ctx.strokeStyle = PAL.orange; ctx.lineWidth = 1.4; ctx.beginPath();
    for (let i = 0; i <= 20; i += 1) { const k = i / 20; const [px, py] = P(3.0 + k * 2.5, 5.4, z + 0.8 + 0.25 * Math.sin(k * 9 + (reduced.matches ? 0 : t / 600))); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.stroke();
    register('validate', pts);
    ctx.globalAlpha = 1;
  }

  function drawReclaim(t) {
    ctx.globalAlpha = 1;
    cylinder(21.2, 12.4, 0, 0.8, 1.4, { fillLevel: 0.5, fillColor: PAL.reclaim });
    for (const [i, tx] of [17.4, 18.9].entries()) {
      const [bx, by] = P(tx, 14.4, 0); const [, ty] = P(tx, 14.4, 2.2); const rw = scale * 0.9;
      ctx.beginPath(); ctx.moveTo(bx - rw, by); ctx.quadraticCurveTo(bx - rw * 0.55, (by + ty) / 2, bx - rw * 0.7, ty); ctx.lineTo(bx + rw * 0.7, ty); ctx.quadraticCurveTo(bx + rw * 0.55, (by + ty) / 2, bx + rw, by); ctx.closePath();
      const g = ctx.createLinearGradient(bx - rw, 0, bx + rw, 0); g.addColorStop(0, '#f4eee4'); g.addColorStop(1, '#c9bba3'); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = 'rgba(29,27,23,.35)'; ctx.stroke();
      for (const s of steam.filter(item => item.tower === i)) {
        const k = reduced.matches ? s.k : (s.k + t / 9000) % 1;
        ctx.globalAlpha = 0.6 * (1 - k); ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(bx + Math.sin(k * 6 + i) * rw * 0.3 + k * rw * 0.8, ty - k * scale * 3.2, rw * (0.3 + k * 0.6), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.globalAlpha = 1;
  }

  function drawFlow(t, dt) {
    pipe(PIPE_PATH, PAL.water); pipe(RECLAIM_PATH, PAL.reclaim);
    pipe([[16.2, 6.4], [17, 6.4]], PAL.water, 0.18);
    const speed = reduced.matches ? 0 : dt / 9000;
    const drawDrop = (path, s, color) => {
      const [wx, wy] = along(path, s); const [px, py] = P(wx, wy, 0.2);
      const dx = px - mouse.x; const dy = py - mouse.y; const near = Math.max(0, 1 - Math.hypot(dx, dy) / (scale * 3));
      ctx.fillStyle = color; ctx.globalAlpha = 0.6 + near * 0.4; ctx.beginPath(); ctx.arc(px, py - near * scale * 0.35, Math.max(1.4, scale * (0.07 + near * 0.08)), 0, Math.PI * 2); ctx.fill();
      return near;
    };
    let excite = 0;
    for (const drop of drops) { drop.s = (drop.s + speed * (1 + excite)) % 1; excite = Math.max(excite * 0.92, drawDrop(PIPE_PATH, drop.s, '#e9fbfb')); }
    for (const drop of reclaimDrops) { drop.s = (drop.s + speed * 0.7) % 1; drawDrop(RECLAIM_PATH, drop.s, '#eef5e4'); }
    ctx.globalAlpha = 1;
  }

  function placePins() {
    for (const obj of OBJECTS) {
      const el = pins.querySelector(`[data-pin="${obj.id}"]`); if (!el) continue;
      const [x, y] = P(obj.anchor[0], obj.anchor[1], obj.anchor[2] + lift[obj.id] * 0.5);
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      el.classList.toggle('is-hover', hover === obj.id);
    }
  }

  let lastT = performance.now();
  function draw(now) {
    const t = now - t0; const dt = Math.min(64, now - lastT); lastT = now;
    const ease = reduced.matches ? 1 : 0.08;
    cam.x += (-mouse.nx * 12 - cam.x) * ease; cam.y += (-mouse.ny * 8 - cam.y) * ease;
    for (const obj of OBJECTS) lift[obj.id] += ((hover === obj.id ? 1 : 0) - lift[obj.id]) * (reduced.matches ? 1 : 0.15);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (zoom) {
      const k = Math.min(1, (now - zoom.start) / zoom.duration); const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      const s = 1 + e * 1.9; ctx.translate(zoom.x, zoom.y); ctx.scale(s, s); ctx.translate(-zoom.x, -zoom.y);
      if (k >= 1 && !zoom.done) { zoom.done = true; zoom.resolve(); }
    }
    hit.clear();
    drawGround();
    drawLab(t);
    drawFab(t);
    drawFlow(t, dt);
    drawReservoir(t);
    drawPlant();
    drawReclaim(t);
    if (hover) {
      // Wash the rest of the campus, then redraw the chosen place on top: focus without transparency artefacts.
      ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = 'rgba(243,236,224,.55)'; ctx.fillRect(0, 0, W, H); ctx.restore();
      ({ challenge: drawReservoir, discover: drawPlant, operate: drawFab, validate: drawLab })[hover]?.(t);
    }
    placePins();
  }

  function loop(now) { if (!alive) return; draw(now); raf = requestAnimationFrame(loop); }

  // isPointInPath uses the current transform; reset first.
  function pickAt(x, y) { ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.setTransform(1, 0, 0, 1, 0, 0); const scaled = new DOMMatrix([dpr, 0, 0, dpr, 0, 0]); let found = null; for (const obj of [...OBJECTS].reverse()) { const path = hit.get(obj.id); if (!path) continue; const p2 = new Path2D(); p2.addPath(path, scaled); if (ctx.isPointInPath(p2, x * dpr, y * dpr)) { found = obj.id; break; } } ctx.restore(); return found; }

  function setHover(id) { if (id === hover) return; hover = id; canvas.style.cursor = id ? 'pointer' : ''; onHover?.(id); }

  canvas.addEventListener('pointermove', event => {
    const r = canvas.getBoundingClientRect(); mouse.x = event.clientX - r.left; mouse.y = event.clientY - r.top;
    mouse.nx = (mouse.x / W - 0.5) * 2; mouse.ny = (mouse.y / H - 0.5) * 2;
    if (!zoom) setHover(pickAt(mouse.x, mouse.y));
  });
  canvas.addEventListener('pointerleave', () => { mouse = { x: -1e4, y: -1e4, nx: 0, ny: 0 }; setHover(null); });
  canvas.addEventListener('click', () => { if (hover) choose(hover); });

  function choose(id) {
    if (zoom) return;
    const obj = OBJECTS.find(o => o.id === id);
    if (!obj || reduced.matches) { onChoose(id); return; }
    const [x, y] = P(obj.anchor[0], obj.anchor[1], obj.anchor[2] * 0.6);
    hover = id;
    zoom = { x, y, start: performance.now(), duration: 650, done: false, resolve: () => { onChoose(id); setTimeout(() => { zoom = null; hover = null; }, 60); } };
  }

  const ro = new ResizeObserver(resize); ro.observe(stage); ro.observe(canvas);
  resize();
  raf = requestAnimationFrame(loop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelAnimationFrame(raf); else if (alive) raf = requestAnimationFrame(loop); });

  return {
    highlight: setHover,
    choose,
    pause() { alive = false; cancelAnimationFrame(raf); },
    resume() { if (!alive) { alive = true; zoom = null; hover = null; resize(); raf = requestAnimationFrame(loop); } },
  };
}
