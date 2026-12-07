// ============================================================
// web/scene.js — the live picture of the server
//
//   [ Clients ] ---> [ file d'attente FIFO ] ---> [ serveur 1 ]
//                                                 [ serveur 2 ]
//
// The picture is redrawn from the simulator's state at every screen refresh
// (the state is the truth). Small moving dots ("particles") are decoration
// that show each event: a request arriving, being rejected, or leaving.
// ============================================================

const C = {
  lime: '#B9FF66', white: '#FFFFFF', muted: '#B7B9C6', dark: '#191A23',
  line: 'rgba(255,255,255,0.32)', slot: 'rgba(255,255,255,0.08)', bad: '#FF8A8F',
};
const font = (size, weight = 500) => `${weight} ${size}px "Space Grotesk", system-ui, sans-serif`;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const lerp = (a, b, t) => a + (b - a) * t;

export function createScene(canvas) {
  const ctx = canvas.getContext('2d');
  let layout = null;     // positions of everything, recomputed at every draw
  let particles = [];

  // ---------- Where is everything? ----------
  function computeLayout(params) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 640;
    const h = Math.round(w < 640 ? Math.max(310, w * 0.66) : w * 0.4);
    canvas.style.height = h + 'px';
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pad = 16;
    const srcW = Math.max(68, Math.min(120, w * 0.13));
    const srvW = Math.max(92, Math.min(170, w * 0.2));
    const srvX = w - pad - srvW;
    const srcX = pad;
    const gap = Math.max(22, w * 0.04);
    const qx0 = srcX + srcW + gap;
    const qx1 = srvX - gap;

    const slot = 28;
    const slotGap = 6;
    const fit = Math.max(1, Math.floor((qx1 - qx0 + slotGap) / (slot + slotGap)));
    const waitCap = Number.isFinite(params.K) ? params.K - params.c : Infinity;   // places in the queue
    const nShow = Math.max(0, Math.min(waitCap, fit));

    const top = 56;
    const bottom = h - pad;
    const c = params.c;
    const srvGap = 8;
    const boxH = Math.max(20, Math.min(54, (bottom - top - (c - 1) * srvGap) / c));
    const stackH = c * boxH + (c - 1) * srvGap;
    const srvY0 = top + (bottom - top - stackH) / 2;
    const cy = srvY0 + stackH / 2;

    return { w, h, pad, srcX, srcW, srvX, srvW, qx0, qx1, slot, slotGap, nShow, waitCap, boxH, srvGap, srvY0, cy, c };
  }

  const slotX = (L, i) => L.qx1 - (i + 1) * L.slot - i * L.slotGap;           // i = 0 is the front of the queue
  const serverY = (L, i) => L.srvY0 + i * (L.boxH + L.srvGap) + L.boxH / 2;

  // ---------- Drawing ----------
  function draw(state, params) {
    const L = (layout = computeLayout(params));
    ctx.clearRect(0, 0, L.w, L.h);
    ctx.textBaseline = 'middle';

    // Column titles
    ctx.fillStyle = C.muted;
    ctx.font = font(13);
    ctx.textAlign = 'left';
    ctx.fillText('Arrivées', L.srcX, 24);
    ctx.fillText('File d\'attente (FIFO)', L.qx0, 24);
    ctx.fillText(L.c > 1 ? `${L.c} serveurs` : '1 serveur', L.srvX, 24);

    // Connecting lines
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(L.srcX + L.srcW, L.cy); ctx.lineTo(L.qx0 - 4, L.cy);
    ctx.moveTo(L.qx1 + 4, L.cy); ctx.lineTo(L.srvX, L.cy);
    ctx.stroke();

    // Source of requests
    ctx.fillStyle = C.white;
    roundRect(ctx, L.srcX, L.cy - 34, L.srcW, 68, 14);
    ctx.fill();
    ctx.fillStyle = C.dark;
    ctx.textAlign = 'center';
    ctx.font = font(13);
    ctx.fillText('Clients', L.srcX + L.srcW / 2, L.cy - 12);
    ctx.font = font(17, 700);
    ctx.fillText(`λ = ${params.lambda.toLocaleString('fr-FR')}`, L.srcX + L.srcW / 2, L.cy + 10);

    // Queue
    const q = state.queueLength;
    if (L.waitCap === 0) {
      ctx.fillStyle = C.muted;
      ctx.font = font(14);
      ctx.textAlign = 'center';
      ctx.fillText('Pas de file : K = c', (L.qx0 + L.qx1) / 2, L.cy);
    } else {
      for (let i = 0; i < L.nShow; i++) {
        const x = slotX(L, i);
        roundRect(ctx, x, L.cy - L.slot / 2, L.slot, L.slot, 7);
        ctx.fillStyle = i < q ? C.lime : C.slot;
        ctx.fill();
        if (i >= q) { ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.stroke(); }
      }
      ctx.textAlign = 'left';
      ctx.font = font(13);
      ctx.fillStyle = q > L.nShow ? C.lime : C.muted;
      const places = Number.isFinite(L.waitCap) ? L.waitCap : '∞';
      ctx.fillText(`${q} en attente sur ${places} places`, L.qx0, L.cy + L.slot / 2 + 22);
      if (!Number.isFinite(L.waitCap)) {
        ctx.textAlign = 'right';
        ctx.fillStyle = C.muted;
        ctx.fillText('…', slotX(L, L.nShow - 1) - 8, L.cy);
      }
      if (q > L.nShow) {                          // more clients than slots on screen
        ctx.textAlign = 'left';
        ctx.fillStyle = C.lime;
        ctx.font = font(15, 700);
        ctx.fillText(`+${q - L.nShow}`, L.qx0, L.cy - L.slot / 2 - 14);
      }
    }

    // Servers
    for (let i = 0; i < L.c; i++) {
      const y = L.srvY0 + i * (L.boxH + L.srvGap);
      const busy = state.servers[i];
      roundRect(ctx, L.srvX, y, L.srvW, L.boxH, 12);
      if (busy) { ctx.fillStyle = C.lime; ctx.fill(); }
      else { ctx.strokeStyle = C.line; ctx.lineWidth = 1.5; ctx.stroke(); }
      ctx.textAlign = 'left';
      ctx.fillStyle = busy ? C.dark : C.muted;
      ctx.font = font(L.boxH < 30 ? 12 : 14, 700);
      ctx.fillText(`S${i + 1}`, L.srvX + 12, y + L.boxH / 2);
      ctx.font = font(L.boxH < 30 ? 12 : 14);
      ctx.textAlign = 'right';
      ctx.fillText(busy ? 'occupé' : 'libre', L.srvX + L.srvW - 12, y + L.boxH / 2);
    }

    drawParticles();
  }

  // ---------- Moving dots ----------
  function spawn(ev, state) {
    if (!layout) return;
    const L = layout;
    const now = performance.now();
    if (ev.type === 'arrival') {
      const x0 = L.srcX + L.srcW;
      if (ev.outcome === 'rejected') {
        particles.push({ kind: 'reject', t0: now, dur: 650, x0, y0: L.cy, x1: L.qx0 - 10, y1: L.cy });
      } else if (ev.outcome === 'queued') {
        const index = Math.min(Math.max(0, state.queueLength - 1), Math.max(0, L.nShow - 1));
        particles.push({ kind: 'in', t0: now, dur: 380, x0, y0: L.cy, x1: slotX(L, index) + L.slot / 2, y1: L.cy });
      } else {
        particles.push({ kind: 'in', t0: now, dur: 380, x0, y0: L.cy, x1: L.srvX, y1: serverY(L, ev.server) });
      }
    } else {
      const y = serverY(L, ev.server);
      particles.push({ kind: 'out', t0: now, dur: 520, x0: L.srvX + L.srvW, y0: y, x1: L.w - 4, y1: y });
    }
    if (particles.length > 90) particles.splice(0, particles.length - 90);
  }

  function drawParticles() {
    const now = performance.now();
    particles = particles.filter((p) => now - p.t0 < p.dur);
    for (const p of particles) {
      const t = (now - p.t0) / p.dur;
      ctx.globalAlpha = 1;
      if (p.kind === 'in') {
        const e = easeOut(t);
        ctx.fillStyle = C.white;
        ctx.beginPath(); ctx.arc(lerp(p.x0, p.x1, e), lerp(p.y0, p.y1, e), 6, 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === 'out') {
        ctx.globalAlpha = 1 - t;
        ctx.fillStyle = C.lime;
        ctx.beginPath(); ctx.arc(lerp(p.x0, p.x1, easeOut(t)), p.y0, 6, 0, Math.PI * 2); ctx.fill();
      } else {                                   // rejected: runs to the queue entrance, then flies up as a cross
        const approach = Math.min(1, t / 0.55);
        const rise = Math.max(0, (t - 0.55) / 0.45);
        const x = lerp(p.x0, p.x1, easeOut(approach));
        const y = p.y0 - rise * 44;
        ctx.globalAlpha = 1 - rise;
        ctx.fillStyle = C.bad;
        if (rise === 0) { ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill(); }
        else { ctx.font = font(20, 700); ctx.textAlign = 'center'; ctx.fillText('✕', x, y); }
      }
    }
    ctx.globalAlpha = 1;
  }

  return { draw, spawn, clear: () => { particles = []; } };
}
