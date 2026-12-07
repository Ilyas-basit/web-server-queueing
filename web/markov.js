// ============================================================
// web/markov.js — the Markov chain of the server, drawn as an SVG diagram
//
// The state is n = number of requests in the system (0, 1, 2, ... K).
//   n -> n+1 at rate lambda              (an arrival)
//   n -> n-1 at rate min(n, c) * mu      (a service ends)
// Circle = state. Top arrow = arrival rate. Bottom arrow = service rate.
// Under each circle: p(n) from the theory, and the share of time really
// spent in that state during the simulation. The current state is lime.
// ============================================================

import { fmt } from './format.js';

const SPACING = 104;     // distance between two circles
const RADIUS = 27;
const MID_Y = 100;

// Which states to draw? All of them when there are few, otherwise the first ones
// then "…" (then K when the queue is finite, because p(K) is the rejection probability).
function chooseNodes(K) {
  const nodes = [];
  if (Number.isFinite(K)) {
    if (K <= 8) {
      for (let n = 0; n <= K; n++) nodes.push({ n });
    } else {
      for (let n = 0; n <= 6; n++) nodes.push({ n });
      nodes.push({ gap: true });
      nodes.push({ n: K });
    }
  } else {
    for (let n = 0; n <= 8; n++) nodes.push({ n });
    nodes.push({ gap: true });
  }
  return nodes;
}

export function renderMarkov(container, { lambda, mu, c, K }, th) {
  const nodes = chooseNodes(K);
  const width = nodes.length * SPACING + 16;
  const cx = (i) => 8 + SPACING * i + SPACING / 2;

  let svg = `<svg class="mk-svg" viewBox="0 0 ${width} 214" width="${width}" height="214" role="img" aria-label="Chaîne de Markov : états et taux de transition">`;
  svg += `<defs><marker id="mk-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" class="mk-arrowhead"/></marker></defs>`;

  nodes.forEach((node, i) => {
    const next = nodes[i + 1];
    const x = cx(i);

    // Arrows between this state and the next one
    if (next) {
      const xa = x + RADIUS + 3;
      const xb = cx(i + 1) - RADIUS - 3;
      if (!node.gap && !next.gap && next.n === node.n + 1) {
        const upRate = Math.min(next.n, c) * mu;
        svg += `<line class="mk-arrow" x1="${xa}" y1="${MID_Y - 9}" x2="${xb}" y2="${MID_Y - 9}" marker-end="url(#mk-head)"/>`;
        svg += `<text class="mk-rate" x="${(xa + xb) / 2}" y="${MID_Y - 18}" text-anchor="middle">${fmt(lambda, lambda % 1 ? 1 : 0)}</text>`;
        svg += `<line class="mk-arrow" x1="${xb}" y1="${MID_Y + 9}" x2="${xa}" y2="${MID_Y + 9}" marker-end="url(#mk-head)"/>`;
        svg += `<text class="mk-rate" x="${(xa + xb) / 2}" y="${MID_Y + 28}" text-anchor="middle">${fmt(upRate, upRate % 1 ? 1 : 0)}</text>`;
      } else {
        svg += `<line class="mk-arrow mk-dashed" x1="${xa}" y1="${MID_Y}" x2="${xb}" y2="${MID_Y}"/>`;
      }
    }

    // The state itself
    if (node.gap) {
      svg += `<text class="mk-gap" x="${x}" y="${MID_Y + 6}" text-anchor="middle">…</text>`;
    } else {
      const p = th ? th.p(node.n) : null;
      svg += `<circle class="mk-node" data-n="${node.n}" cx="${x}" cy="${MID_Y}" r="${RADIUS}"/>`;
      svg += `<text class="mk-n" x="${x}" y="${MID_Y + 6}" text-anchor="middle">${node.n}</text>`;
      svg += `<text class="mk-p" x="${x}" y="${MID_Y + RADIUS + 52}" text-anchor="middle">${p === null ? 'p = —' : 'p = ' + fmt(p, 3)}</text>`;
      svg += `<text class="mk-m" data-m="${node.n}" x="${x}" y="${MID_Y + RADIUS + 72}" text-anchor="middle">mesuré —</text>`;
      if (Number.isFinite(K) && node.n === K) {
        svg += `<text class="mk-reject" x="${x}" y="${MID_Y - RADIUS - 24}" text-anchor="middle">plein :</text>`;
        svg += `<text class="mk-reject" x="${x}" y="${MID_Y - RADIUS - 8}" text-anchor="middle">rejet ✕</text>`;
      }
    }
  });
  svg += '</svg>';
  container.innerHTML = svg;

  const circles = new Map();
  container.querySelectorAll('.mk-node').forEach((el) => circles.set(+el.dataset.n, el));
  const measures = new Map();
  container.querySelectorAll('.mk-m').forEach((el) => measures.set(+el.dataset.m, el));

  // Called a few times per second with the share of time spent in each state.
  return {
    update(stateFraction, current) {
      circles.forEach((el, n) => el.classList.toggle('active', n === current));
      measures.forEach((el, n) => {
        const f = stateFraction[n];
        el.textContent = 'mesuré ' + (f === undefined ? '0,000' : fmt(f, 3));
      });
    },
  };
}
