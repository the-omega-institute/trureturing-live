// Lean4Human layer: placement of ledger propositions inside the Truth DAG galaxies, the
// mothership's patrol over recorded inscriptions and open propositions, each discoverer's form,
// and the geometry of the mothership and its launch tower. Pure functions shared by the WebGL
// engine and the HUD.
'use strict';
const Lean4HumanFrontier = (() => {
  const TAU = Math.PI * 2;
  const PORTAL = 'https://lean4human.org';

  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  const unit = (h, salt) => (Math.imul(h ^ salt, 2654435761) >>> 0) / 4294967296;

  // Ledger rows are [id, status, galaxy, title, discovererIndex, verifiedAt, proposer, year].
  const row = (p, index) => ({
    index, id: p[0], status: p[1], cid: p[2], title: p[3], who: p[4], at: p[5], proposer: p[6], year: p[7]
  });

  // A proposition takes its place in its galaxy's own structure, beside one of the galaxy's
  // Truth DAG modules. Settled propositions gather round the modules more theorems depend on,
  // so the lit ledger follows the galaxy's dependency hubs. Open propositions lie past the
  // sparsely linked modules at the galaxy's edge. `anchors` is one galaxy's list of
  // [nx, ny, nz, tier] in nebula units, tier 0 (leaf) to 4 (hub).
  const LIT_WEIGHT = [1, 2, 4, 7, 10];
  const OPEN_WEIGHT = [6, 3, 1, 0.25, 0.1];
  function weighted(anchors, weights) {
    const sums = [];
    let total = 0;
    for (const a of anchors) sums.push(total += weights[a[3]] ?? 1);
    return u => {
      let lo = 0, hi = sums.length - 1;
      const want = u * total;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (sums[mid] < want) lo = mid + 1; else hi = mid;
      }
      return anchors[lo];
    };
  }
  function place(id, status, center, pick) {
    const h = hash(id);
    const c = center.map(v => v / 1000);
    const angle = unit(h, 0x9e37) * TAU;
    if (!pick) {
      // No module list: a loose disc, denser towards the middle.
      const radius = (status ? 0.03 + 0.21 * unit(h, 0x85eb) ** 0.8 : 0.22 + 0.10 * unit(h, 0x85eb));
      return [c[0] + Math.cos(angle) * radius, c[1] + (unit(h, 0xc2b2) - 0.5) * 0.05, c[2] + Math.sin(angle) * radius];
    }
    const anchor = pick(unit(h, 0x27d4));
    const drift = status ? 0.008 + 0.034 * unit(h, 0x85eb) : 0.012 + 0.034 * unit(h, 0x85eb);
    // Open propositions sit outward of their module, past the galaxy's own stars.
    const out = status ? 1 : 1.16 + 0.24 * unit(h, 0x1656);
    return [
      c[0] + (anchor[0] - c[0]) * out + Math.cos(angle) * drift,
      c[1] + (anchor[1] - c[1]) * out + (unit(h, 0xc2b2) - 0.5) * 0.016,
      c[2] + (anchor[2] - c[2]) * out + Math.sin(angle) * drift
    ];
  }

  // One entry per proposition, in ledger order: [nx, ny, nz, galaxy, status, recent].
  // `dag` is the Truth DAG star list, rows of [x, y, z, galaxy, generation, degree, tier].
  function stars(data, clusters, dag = null, recentCount = 24) {
    const centers = new Map((clusters || []).map(cl => [cl.id, cl.center]));
    const problems = Array.isArray(data?.problems) ? data.problems : [];
    const byGalaxy = new Map();
    for (const s of dag || []) {
      if (!centers.has(s[3])) continue;
      if (!byGalaxy.has(s[3])) byGalaxy.set(s[3], []);
      byGalaxy.get(s[3]).push([s[0] / 1000, s[1] / 1000, s[2] / 1000, Math.max(0, Math.min(4, s[6] | 0))]);
    }
    const picks = new Map([...byGalaxy].map(([cid, anchors]) => [cid, [null, weighted(anchors, LIT_WEIGHT), weighted(anchors, OPEN_WEIGHT)]]));
    const recent = new Set(problems
      .map((p, i) => [p[5], i])
      .filter(([at]) => at)
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .slice(0, recentCount)
      .map(([, i]) => i));
    return problems.map((p, i) => {
      const center = centers.get(p[2]);
      if (!center) return null;
      const pick = picks.get(p[2]);
      const [nx, ny, nz] = place(p[0], p[1], center, pick ? pick[p[1] ? 1 : 2] : null);
      return [nx, ny, nz, p[2], p[1], recent.has(i) ? 1 : 0];
    });
  }

  // The vessel alternates between the latest recorded inscriptions and open propositions,
  // the open ones drawn from different galaxies in turn.
  function patrol(data, each = 8) {
    const problems = Array.isArray(data?.problems) ? data.problems : [];
    const rows = problems.map(row);
    const settled = rows.filter(p => p.status && p.at)
      .sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, each);
    const byGalaxy = new Map();
    for (const p of rows.filter(p => !p.status).sort((a, b) => hash(a.id) - hash(b.id))) {
      if (!byGalaxy.has(p.cid)) byGalaxy.set(p.cid, []);
      byGalaxy.get(p.cid).push(p);
    }
    const open = [];
    for (let round = 0; open.length < each && round < each; round++) {
      for (const list of byGalaxy.values()) {
        if (list[round] && open.length < each) open.push(list[round]);
      }
    }
    const out = [];
    for (let i = 0; i < Math.max(settled.length, open.length); i++) {
      if (settled[i]) out.push(settled[i]);
      if (open[i]) out.push(open[i]);
    }
    return out;
  }

  // ---- Discoverers ------------------------------------------------------------------------
  // What the ledger records about each discoverer: verdicts, the galaxies their first solutions
  // fall in, and the provenance of the questions they answered.
  function profiles(data) {
    const problems = Array.isArray(data?.problems) ? data.problems : [];
    const people = (Array.isArray(data?.discoverers) ? data.discoverers : []).map((d, i) => ({
      ...d, order: i + 1, proved: 0, disproved: 0, byGalaxy: new Map(), oldest: 0, proposers: new Map(), solved: []
    }));
    problems.forEach((p, index) => {
      const who = people[p[4]];
      if (!who || !p[1]) return;
      if (p[1] === 2) who.disproved++; else who.proved++;
      who.byGalaxy.set(p[2], (who.byGalaxy.get(p[2]) || 0) + 1);
      const year = Number(p[7]) || 0;
      if (year && (!who.oldest || year < who.oldest)) who.oldest = year;
      if (p[6]) who.proposers.set(p[6], (who.proposers.get(p[6]) || 0) + 1);
      who.solved.push(index);
    });
    return people.map(who => {
      const galaxies = [...who.byGalaxy].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
      const proposers = [...who.proposers].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => name);
      // Solved propositions in the order they were inscribed.
      who.solved.sort((a, b) => (problems[a][5] < problems[b][5] ? -1 : problems[a][5] > problems[b][5] ? 1 : a - b));
      const out = { ...who, galaxies, proposers };
      delete out.byGalaxy;
      out.form = form(out);
      return out;
    });
  }

  // Each order of magnitude of first solutions has one family of forms, all from the books'
  // chapters on the Taiji Klein bottle and the Clifford–Hopf manifold:
  //   1–9       a Möbius band, the one-sided band a walker circles to come back reversed;
  //   10–99     the projective plane, a Möbius band closed by a disc, in Steiner's Roman
  //             surface and Apéry's deformation of it towards Boy's surface;
  //   100–999   the Klein bottle, two Möbius bands sewn along their common boundary circle;
  //   1000 on   Hopf fibres on nested tori of the three-sphere.
  // Inside a family the discoverer's own record sets the form: the leading digit counts beads,
  // the position within the decade bends the surface, and its lines are divided among the
  // galaxies they have solved in, dashed in proportion to disproofs.
  const KINDS = ['mobius', 'plane', 'klein', 'hopf'];
  function form(profile) {
    const works = Math.max(1, profile.works);
    const tier = Math.min(KINDS.length - 1, Math.floor(Math.log10(works)));
    const unitSize = 10 ** tier;
    const lead = Math.min(9, Math.floor(works / unitSize));
    const within = Math.min(1, (works - unitSize) / (9 * unitSize));
    const h = hash(String(profile.id));
    return {
      kind: KINDS[tier], tier, lead, unitSize, within,
      // Half-twists of the band: 1, 3 or 5. Its edge is then an unknot, a trefoil or a cinquefoil.
      twists: 1 + 2 * Math.min(2, Math.floor((works - 1) / 3)),
      tilt: 0.42 + unit(h, 0x1656) * 0.5,
      turn: unit(h, 0x7ed5) * TAU,
      shares: profile.galaxies.map(([cid, n]) => [cid, n / works]),
      refuted: profile.disproved / works
    };
  }
  // Divide `count` lines among the galaxies by share, at least one each, largest first.
  function allot(shares, count) {
    const out = [];
    const total = Math.max(count, shares.length);
    let given = 0;
    shares.forEach(([cid, share], i) => {
      const n = i === shares.length - 1 ? total - given : Math.max(1, Math.round(share * total));
      for (let k = 0; k < n && out.length < total; k++) out.push(cid);
      given += n;
    });
    while (out.length < total) out.push(shares[0][0]);
    // Interleave, so each galaxy's lines spread over the whole surface.
    const step = Math.max(1, Math.round(total * 0.381966));
    const spread = [];
    const used = new Set();
    for (let i = 0, at = 0; i < total; i++) {
      while (used.has(at)) at = (at + 1) % total;
      used.add(at);
      spread[at] = out[i];
      at = (at + step) % total;
    }
    return spread;
  }
  const MOBIUS_WIDTH = 0.46;
  const band = (twists, u, v) => {
    const w = 1 + (v * MOBIUS_WIDTH) * Math.cos((twists * u) / 2);
    return [w * Math.cos(u), v * MOBIUS_WIDTH * Math.sin((twists * u) / 2), w * Math.sin(u)];
  };
  // Apéry's family: alpha = 0 is Steiner's Roman surface, alpha = 1 is Boy's surface.
  const plane = (alpha, u, v) => {
    const d = 2 - alpha * Math.SQRT2 * Math.sin(3 * u) * Math.sin(2 * v);
    const c = Math.cos(v) ** 2;
    return [
      (Math.SQRT2 * c * Math.cos(2 * u) + Math.cos(u) * Math.sin(2 * v)) / d * 1.25,
      (3 * c / d - 0.9) * 1.25,
      (Math.SQRT2 * c * Math.sin(2 * u) - Math.sin(u) * Math.sin(2 * v)) / d * 1.25
    ];
  };
  // Figure-eight immersion of the Klein bottle. The halves 0 < v < π and π < v < 2π are the
  // two Möbius bands; they meet along the circle of radius r.
  const bottle = (r, u, v) => {
    const w = r + Math.cos(u / 2) * Math.sin(v) - Math.sin(u / 2) * Math.sin(2 * v);
    const k = 1 / (r + 1.15);
    return [w * Math.cos(u) * k, (Math.sin(u / 2) * Math.sin(v) + Math.cos(u / 2) * Math.sin(2 * v)) * k, w * Math.sin(u) * k];
  };
  // A Hopf fibre on the torus at latitude eta of S³, projected stereographically.
  const fibre = (eta, shift, t) => {
    const x1 = Math.cos(eta) * Math.cos(t + shift), x2 = Math.cos(eta) * Math.sin(t + shift);
    const x3 = Math.sin(eta) * Math.cos(t), x4 = Math.sin(eta) * Math.sin(t);
    const k = 0.42 / (1 - x4 * 0.97);
    return [x1 * k, x3 * k, x2 * k];
  };
  const sweep = (count, from, to, point) => Array.from({ length: count + 1 }, (_, i) => point(from + ((to - from) * i) / count));
  // The form as curves: { points, galaxy (or -1 for the form's own outline), dashed, bold }.
  // `detail` in (0, 1] thins the lines for small drawings.
  function trace(shape, detail) {
    const out = [];
    const line = (points, galaxy, dashed = false, bold = false) => out.push({ points, galaxy, dashed, bold });
    const lines = n => Math.max(shape.shares.length, Math.round(n * detail));
    const paint = n => {
      const galaxies = allot(shape.shares, n);
      const dashes = Math.round(shape.refuted * n);
      return galaxies.map((cid, i) => [cid, dashes > 0 && (i * dashes) % n < dashes && Math.floor((i * dashes) / n) !== Math.floor(((i - 1) * dashes) / n)]);
    };
    if (shape.kind === 'mobius') {
      const rungs = paint(lines(26));
      rungs.forEach(([cid, dashed], i) => {
        const u = (i / rungs.length) * TAU;
        line(sweep(6, -1, 1, v => band(shape.twists, u, v)), cid, dashed);
      });
      line(sweep(Math.round(180 * Math.max(0.5, detail)), 0, 2 * TAU, u => band(shape.twists, u, 1)), -1, false, true);
      line(sweep(90, 0, TAU, u => band(shape.twists, u, 0)), -1);
    } else if (shape.kind === 'plane') {
      const alpha = 0.15 + 0.85 * shape.within;
      const meridians = paint(lines(22));
      meridians.forEach(([cid, dashed], i) => {
        const u = -Math.PI / 2 + (i / meridians.length) * Math.PI;
        line(sweep(48, 0, Math.PI, v => plane(alpha, u, v)), cid, dashed);
      });
      for (let j = 1; j < 6; j++) line(sweep(96, -Math.PI / 2, Math.PI / 2, u => plane(alpha, u, (j / 6) * Math.PI)), -1, false, j === 3);
    } else if (shape.kind === 'klein') {
      const r = 2.1 + 0.9 * shape.within;
      const rungs = paint(lines(40));
      rungs.forEach(([cid, dashed], i) => {
        const u = (i / rungs.length) * TAU;
        // One rung on each Möbius band.
        line(sweep(14, 0.06, Math.PI - 0.06, v => bottle(r, u, v)), cid, dashed);
        line(sweep(14, Math.PI + 0.06, TAU - 0.06, v => bottle(r, u, v)), cid, dashed);
      });
      line(sweep(120, 0, TAU, u => bottle(r, u, 0)), -1, false, true);
      for (const v of [Math.PI / 2, (3 * Math.PI) / 2]) line(sweep(Math.round(160 * Math.max(0.5, detail)), 0, 2 * TAU, u => bottle(r, u, v)), -1);
    } else {
      const tori = Math.min(7, shape.lead + 2);
      for (let k = 0; k < tori; k++) {
        const eta = 0.42 + (0.72 * k) / (tori - 1);
        const fibres = paint(lines(Math.max(10, Math.round(26 / Math.sqrt(tori)))));
        fibres.forEach(([cid, dashed], i) => {
          line(sweep(72, 0, TAU, t => fibre(eta, (i / fibres.length) * TAU + k * 0.4, t)), cid, dashed);
        });
      }
      // The two linked core circles, the limits of the nested tori.
      line(sweep(90, 0, TAU, t => fibre(0.0001, 0, t)), -1, false, true);
    }
    return out;
  }
  // Where the leading-digit beads sit on the form.
  function beadsOn(shape) {
    return Array.from({ length: shape.lead }, (_, i) => {
      const s = ((i + 0.5) / shape.lead) * TAU;
      if (shape.kind === 'mobius') return band(shape.twists, s, 0);
      if (shape.kind === 'plane') return plane(0.15 + 0.85 * shape.within, -Math.PI / 2 + s / 2, Math.PI / 2);
      if (shape.kind === 'klein') return bottle(2.1 + 0.9 * shape.within, s, 0);
      return fibre(Math.PI / 4, 0, s);
    });
  }
  // The drawing of a form, centred and scaled into the unit ball: its curves and its beads.
  function figure(shape, detail = 1) {
    const lines = trace(shape, detail), beads = beadsOn(shape);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const l of lines) for (const p of l.points) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    const mid = lo.map((v, k) => (v + hi[k]) / 2);
    let reach = 0;
    for (const l of lines) for (const p of l.points) reach = Math.max(reach, Math.hypot(p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]));
    const fit = p => p.map((v, k) => (v - mid[k]) / reach);
    for (const l of lines) l.points = l.points.map(fit);
    return { lines, beads: beads.map(fit) };
  }
  // Rotation applied to a form before drawing: about the y axis, then tilted towards the viewer.
  function turn(point, angle, tilt) {
    const c = Math.cos(angle), s = Math.sin(angle), ct = Math.cos(tilt), st = Math.sin(tilt);
    const x = point[0] * c - point[2] * s, z = point[0] * s + point[2] * c;
    return [x, point[1] * ct - z * st, point[1] * st + z * ct];
  }

  // A discoverer's solved propositions joined into one tree: each is tied to the nearest one
  // they inscribed earlier. `positions[i]` is the sky position of solved[i], or null.
  function constellation(positions) {
    const edges = [];
    const placed = [];
    positions.forEach((p, i) => {
      if (!p) return;
      let best = -1, bestD = Infinity;
      for (const j of placed) {
        const q = positions[j];
        // Another galaxy counts as far away, so each galaxy's stars join among themselves first.
        const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 + (p[3] === q[3] ? 0 : 1);
        if (d < bestD) { bestD = d; best = j; }
      }
      if (best >= 0) edges.push([best, i]);
      placed.push(i);
    });
    return edges;
  }

  // ---- Geometry ---------------------------------------------------------------------------
  // Faces are [points, material] with outward winding. Materials follow the station:
  // 0 base, 1 crystal, 2 titanium, 3 luminous core, 4 inlaid light, 5 satin.
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const along = { o: [0, 0, 0], f: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] };
  const upright = { o: [0, 0, 0], f: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] };
  const at = (frame, t, r, angle) => frame.o.map((c, i) =>
    c + frame.f[i] * t + (frame.u[i] * Math.cos(angle) + frame.v[i] * Math.sin(angle)) * r);
  // Surface of revolution about the frame's axis through the profile [[t, r], ...], t increasing.
  function revolve(out, frame, profile, sides, mat, twist = 0) {
    for (let j = 0; j < profile.length - 1; j++) {
      const [t0, r0] = profile[j], [t1, r1] = profile[j + 1];
      for (let i = 0; i < sides; i++) {
        const a0 = twist + (i / sides) * TAU, a1 = twist + ((i + 1) / sides) * TAU;
        const face = [];
        face.push(at(frame, t0, r0, a0));
        if (r0 > 0) face.push(at(frame, t0, r0, a1));
        if (r1 > 0) face.push(at(frame, t1, r1, a1));
        face.push(at(frame, t1, r1, a0));
        out.push([face, Array.isArray(mat) ? mat[j] : mat]);
      }
    }
  }
  function ring(out, frame, t, radius, minor, segs, mat) {
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * TAU, a1 = ((i + 1) / segs) * TAU;
      for (let j = 0; j < 5; j++) {
        const v0 = (j / 5) * TAU, v1 = ((j + 1) / 5) * TAU;
        const p = (a, v) => at(frame, t + minor * Math.sin(v), radius + minor * Math.cos(v), a);
        out.push([[p(a0, v0), p(a1, v0), p(a1, v1), p(a0, v1)], mat]);
      }
    }
  }
  function strut(out, a, b, width, mat) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(d[0], d[1], d[2]) || 1;
    const f = d.map(x => x / len);
    const ref = Math.abs(f[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u0 = cross(f, ref), ul = Math.hypot(u0[0], u0[1], u0[2]);
    const u = u0.map(x => x / ul);
    revolve(out, { o: a, f, u, v: cross(f, u) }, [[0, width], [len, width]], 4, mat);
  }
  // Straight rulings of the one-sheeted hyperboloid r² = waist² + (slope·t)². Both families of
  // lines lie in the surface.
  function rulings(out, frame, waist, slope, t0, t1, count, width, mat) {
    for (const hand of [-1, 1]) {
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * TAU;
        const point = t => frame.o.map((c, k) => c + frame.f[k] * t
          + frame.u[k] * (waist * Math.cos(angle) - hand * slope * t * Math.sin(angle))
          + frame.v[k] * (waist * Math.sin(angle) + hand * slope * t * Math.cos(angle)));
        strut(out, point(t0), point(t1), width, mat);
      }
    }
  }
  // A flat plate: the planar polygon `points` given thickness along `normal`.
  function plate(out, points, normal, thick, faceMat, edgeMat) {
    const e1 = points[1].map((v, i) => v - points[0][i]), e2 = points[2].map((v, i) => v - points[0][i]);
    const n = cross(e1, e2);
    const loop = n[0] * normal[0] + n[1] * normal[1] + n[2] * normal[2] > 0 ? points : points.slice().reverse();
    const top = loop.map(p => p.map((v, i) => v + normal[i] * thick / 2));
    const bottom = loop.map(p => p.map((v, i) => v - normal[i] * thick / 2));
    out.push([top, faceMat], [bottom.slice().reverse(), faceMat]);
    for (let i = 0; i < loop.length; i++) {
      const j = (i + 1) % loop.length;
      out.push([[top[i], bottom[i], bottom[j], top[j]], edgeMat]);
    }
  }
  // An octahedral truss along the frame's axis: triangles of three nodes, each turned sixty
  // degrees from the one before and braced to it, so every bay is an octahedron.
  function truss(out, frame, t0, t1, radius, bays, width, mat) {
    const node = (k, i) => at(frame, t0 + ((t1 - t0) * k) / bays, radius, (i / 3) * TAU + (k * Math.PI) / 3);
    for (let k = 0; k <= bays; k++) {
      for (let i = 0; i < 3; i++) {
        strut(out, node(k, i), node(k, (i + 1) % 3), width, mat);
        if (k === bays) continue;
        strut(out, node(k, i), node(k + 1, i), width, mat);
        strut(out, node(k, i), node(k + 1, (i + 2) % 3), width, mat);
      }
    }
  }
  // The Fibonacci word over long (1) and short (0): the spacing of a one-dimensional Fibonacci
  // chain, long to short as the golden ratio.
  const PHI = (1 + Math.sqrt(5)) / 2;
  const GOLDEN_ANGLE = TAU * (1 - 1 / PHI);
  function fibonacciWord(count) {
    const word = [];
    for (let k = 1; word.length < count; k++) word.push(Math.floor((k + 1) / PHI) - Math.floor(k / PHI));
    return word;
  }
  // A swept delta sail in the plane through the axis at `angle`: root along the axis from
  // `front` back to `back`, rising to `span` at the trailing edge. It is cut across into panels
  // whose widths follow the Fibonacci word.
  function sail(out, frame, angle, front, back, root, span, panels, thick, faceMat, edgeMat) {
    const word = fibonacciWord(panels);
    const total = word.reduce((sum, long) => sum + (long ? PHI : 1), 0);
    const normal = frame.u.map((u, i) => -u * Math.sin(angle) + frame.v[i] * Math.cos(angle));
    const gap = 0.11 / panels;
    let run = 0;
    for (const long of word) {
      const u0 = run / total + gap;
      run += long ? PHI : 1;
      const u1 = run / total - gap;
      const corner = (u, high) => at(frame, front + (back - front) * u, high ? root + (span - root) * u : root, angle);
      plate(out, [corner(u0, false), corner(u1, false), corner(u1, true), corner(u0, true)], normal, thick, faceMat, edgeMat);
    }
  }

  // The mothership, nose along +X: an expedition ship. A lance carries the lamp ahead of a
  // faceted command module; behind it runs an octahedral truss to the engine. Three swept delta
  // sails turn slowly about the truss and three small foreplanes turn the other way about the
  // module, their panels spaced by the Fibonacci word. Every discoverer has a berth light on the
  // truss, placed by the golden angle. More discoverers lengthen the truss, add bays and panels,
  // widen the sails and scale the whole ship.
  const MODULE = 0.28;
  function vessel(crew, docked) {
    const hull = [], light = [], berths = [];
    const grow = Math.log2(1 + crew);
    const length = 1.25 + 0.11 * grow;
    const stern = MODULE - length;
    const girder = 0.12;
    revolve(hull, along, [[MODULE - 0.02, 0], [MODULE + 0.04, 0.18], [MODULE + 0.34, 0.18], [MODULE + 0.40, 0.12], [1.55, 0]], 6, [5, 1, 5, 1]);
    truss(hull, along, MODULE, stern, girder, Math.max(4, Math.round(length / (girder * Math.SQRT2))), 0.011, 2);
    revolve(hull, along, [[stern - 0.24, 0], [stern - 0.22, 0.23], [stern - 0.02, 0.13], [stern + 0.03, 0]], 6, [5, 2, 5]);
    revolve(light, along, [[1.49, 0], [1.56, 0.05], [1.66, 0]], 6, 3);
    revolve(light, along, [[stern - 0.36, 0], [stern - 0.26, 0.14], [stern - 0.245, 0]], 6, 3);
    const shown = Math.min(docked, 96);
    for (let k = 0; k < shown; k++) {
      const x = MODULE - 0.08 - ((k + 0.5) / Math.max(shown, 8)) * (length - 0.16);
      revolve(berths, { ...along, o: at(along, x, girder + 0.075, k * GOLDEN_ANGLE) }, [[-0.05, 0], [0, 0.04], [0.05, 0]], 4, 3);
    }
    const panels = crew >= 144 ? 21 : crew >= 21 ? 13 : 8;
    const span = 0.85 + 0.07 * grow;
    const sails = [], foreplanes = [];
    for (let i = 0; i < 3; i++) {
      sail(sails, along, (i / 3) * TAU, MODULE - 0.10, stern + 0.12, girder + 0.05, span, panels, 0.018, 1, 4);
      sail(foreplanes, along, (i / 3) * TAU + Math.PI / 3, MODULE + 0.36, MODULE + 0.06, 0.19, 0.50, 5, 0.016, 5, 4);
    }
    for (const x of [MODULE - 0.10, stern + 0.12]) ring(sails, along, x, girder + 0.045, 0.013, 6, 2);
    for (const x of [MODULE + 0.36, MODULE + 0.06]) ring(foreplanes, along, x, 0.188, 0.012, 6, 2);
    return {
      hull, light, berths, bands: [{ faces: sails }, { faces: foreplanes }],
      nose: 1.66, stern: 0.36 - stern, dock: MODULE - length / 2
    };
  }
  // Size of the mothership and pace of its patrol, both growing with the number of discoverers.
  const vesselScale = crew => 0.98 + 0.09 * Math.log2(1 + crew);
  const tempo = crew => 1 + 0.035 * Math.min(crew, 60);

  // Launch tower on the station, y up: the station's plinth, a hyperboloid lattice of straight
  // members, and a cradle ring that holds the next craft.
  const TOWER_TOP = 2.0;
  function tower() {
    const frame = [], light = [];
    revolve(frame, upright, [[0, 0.74], [0.09, 0.64]], 6, 0, Math.PI / 6);
    revolve(frame, upright, [[0.09, 0.64], [0.09, 0]], 6, 0, Math.PI / 6);
    revolve(frame, upright, [[0.09, 0.54], [0.15, 0.50]], 6, 2, Math.PI / 6);
    revolve(frame, upright, [[0.15, 0.50], [0.15, 0]], 6, 2, Math.PI / 6);
    const foot = 0.15, waistAt = 1.32, waist = 0.15, slope = Math.sqrt(0.40 ** 2 - waist ** 2) / (waistAt - foot);
    const lattice = { ...upright, o: [0, waistAt, 0] };
    rulings(frame, lattice, waist, slope, foot - waistAt, TOWER_TOP - waistAt, 10, 0.013, 2);
    const radius = y => Math.hypot(waist, slope * (y - waistAt));
    ring(frame, upright, foot + 0.01, 0.40, 0.018, 36, 2);
    ring(light, upright, waistAt, waist + 0.012, 0.010, 24, 4);
    ring(light, upright, TOWER_TOP, radius(TOWER_TOP) + 0.012, 0.014, 32, 4);
    // Three cradle arms above the top ring.
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * TAU;
      strut(frame, at(upright, TOWER_TOP, radius(TOWER_TOP), angle), at(upright, TOWER_TOP + 0.26, 0.09, angle), 0.012, 2);
    }
    return { frame, light };
  }
  // A discoverer's craft, nose along +X: the mothership's lance and module with three fixed fins.
  function craft() {
    const hull = [], light = [];
    revolve(hull, along, [[-0.30, 0], [-0.26, 0.085], [0.10, 0.085], [0.14, 0.06], [0.62, 0]], 6, [5, 1, 5, 1]);
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * TAU;
      const normal = [0, -Math.sin(angle), Math.cos(angle)];
      plate(hull, [at(along, -0.02, 0.085, angle), at(along, -0.30, 0.085, angle), at(along, -0.30, 0.30, angle)], normal, 0.016, 1, 4);
    }
    revolve(light, along, [[0.58, 0], [0.62, 0.035], [0.68, 0]], 6, 3);
    revolve(light, along, [[-0.40, 0], [-0.34, 0.05], [-0.30, 0]], 6, 3);
    return { hull, light };
  }

  const locale = lang => (lang === 'zh' ? 'zh' : 'en');
  const portalUrl = lang => `${PORTAL}/${locale(lang)}/`;
  const problemUrl = (lang, id) => `${PORTAL}/${locale(lang)}/problems/${encodeURIComponent(id)}`;
  const contributorUrl = (lang, id) => `${PORTAL}/${locale(lang)}/contributors/${encodeURIComponent(id)}`;

  return {
    hash, row, place, stars, patrol, profiles, form, figure, turn, constellation,
    vessel, vesselScale, tempo, tower, craft, TOWER_TOP,
    portalUrl, problemUrl, contributorUrl
  };
})();
globalThis.Lean4HumanFrontier = Lean4HumanFrontier;
