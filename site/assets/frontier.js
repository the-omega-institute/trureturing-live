// Lean4Human frontier layer: placement of ledger propositions around the Truth DAG galaxies,
// the vessel's patrol over recorded inscriptions and open propositions, and each discoverer's
// torus-knot signature. Pure functions shared by the WebGL engine and the HUD.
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

  // Radii in the galaxy disc, in nebula units (a galaxy's own stars reach about 0.24).
  // Settled propositions form the rim; open ones lie beyond it.
  const RIM = [0.262, 0.332];
  const BEYOND = [0.326, 0.398];
  function place(id, status, center) {
    const h = hash(id);
    const angle = unit(h, 0x9e37) * TAU;
    const [near, far] = status ? RIM : BEYOND;
    const radius = near + (far - near) * unit(h, 0x85eb);
    return [
      center[0] / 1000 + Math.cos(angle) * radius,
      center[1] / 1000 + (unit(h, 0xc2b2) - 0.5) * 0.03,
      center[2] / 1000 + Math.sin(angle) * radius
    ];
  }

  // One entry per proposition, in ledger order: [nx, ny, nz, galaxy, status, recent].
  function stars(data, clusters, recentCount = 24) {
    const centers = new Map((clusters || []).map(cl => [cl.id, cl.center]));
    const problems = Array.isArray(data?.problems) ? data.problems : [];
    const recent = new Set(problems
      .map((p, i) => [p[5], i])
      .filter(([at]) => at)
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .slice(0, recentCount)
      .map(([, i]) => i));
    return problems.map((p, i) => {
      const center = centers.get(p[2]);
      if (!center) return null;
      const [nx, ny, nz] = place(p[0], p[1], center);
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

  // ---- Personal galaxies ------------------------------------------------------------------
  // What the ledger records about each discoverer: verdicts, the galaxies their first solutions
  // fall in, and the provenance of the questions they answered.
  function profiles(data) {
    const problems = Array.isArray(data?.problems) ? data.problems : [];
    const people = (Array.isArray(data?.discoverers) ? data.discoverers : []).map((d, i) => ({
      ...d, order: i + 1, proved: 0, disproved: 0, byGalaxy: new Map(), oldest: 0, proposers: new Map(), latest: ''
    }));
    for (const p of problems) {
      const who = people[p[4]];
      if (!who || !p[1]) continue;
      if (p[1] === 2) who.disproved++; else who.proved++;
      who.byGalaxy.set(p[2], (who.byGalaxy.get(p[2]) || 0) + 1);
      const year = Number(p[7]) || 0;
      if (year && (!who.oldest || year < who.oldest)) who.oldest = year;
      if (p[6]) who.proposers.set(p[6], (who.proposers.get(p[6]) || 0) + 1);
      if (p[5] > who.latest) who.latest = p[5];
    }
    return people.map(who => {
      const galaxies = [...who.byGalaxy].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
      const proposers = [...who.proposers].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => name);
      const out = { ...who, galaxies, proposers, home: galaxies[0]?.[0] ?? 0 };
      delete out.byGalaxy;
      out.link = link(out.works, galaxies.length);
      return out;
    });
  }

  // Torus knots in order of crossing number. A discoverer climbs one step each time their count
  // of first solutions doubles; the first step is the unknot.
  const LADDER = [[1, 1], [2, 3], [2, 5], [2, 7], [3, 4], [2, 9], [3, 5], [2, 11], [3, 7], [4, 5], [3, 8], [4, 7], [5, 6], [5, 7]];
  // The torus link T(n·a, n·b): n components, one per galaxy the discoverer has solved in,
  // each a T(a, b) knot, every pair of components linked.
  function link(works, galaxies) {
    const n = Math.max(1, galaxies);
    const [a, b] = LADDER[Math.min(LADDER.length - 1, Math.floor(Math.log2(Math.max(1, works))))];
    return { n, a, b, crossings: n * b * (n * a - 1), radius: 0.30 + Math.min(1, Math.log10(1 + works) / 3.2) * 0.72 };
  }
  // Point of component k at parameter phi in [0, 2π), on a torus of major radius 1 about the y axis.
  // The meridian shift 2πk/(n·a) puts the n components on n distinct curves.
  const TUBE = 0.36;
  function strand(shape, k, phi) {
    const mer = shape.b * phi + (TAU * k) / (shape.n * shape.a);
    const w = 1 + TUBE * Math.cos(mer);
    return [w * Math.cos(shape.a * phi), TUBE * Math.sin(mer), w * Math.sin(shape.a * phi)];
  }
  // The k-th solved proposition sits at the k-th golden-ratio step, so any count spreads evenly.
  const bead = k => ((k * 0.6180339887498949) % 1) * TAU;
  // Each discoverer's galaxy orbits the Truth DAG galaxy they have solved most in, outside its rim.
  function orbit(profile, center, slot) {
    const h = hash(String(profile.id));
    const angle = 0.9 + profile.home * 1.7 + slot * 2.399963229728653;
    const radius = 0.47 + (slot % 3) * 0.04;
    return {
      at: [center[0] / 1000 + Math.cos(angle) * radius, center[1] / 1000 + 0.05, center[2] / 1000 + Math.sin(angle) * radius],
      tilt: 0.5 + unit(h, 0x1656) * 0.7,
      spin: unit(h, 0x7ed5) * TAU
    };
  }

  // ---- Geometry ---------------------------------------------------------------------------
  // Faces are [points, material] with outward winding. Materials follow the station:
  // 1 crystal, 2 titanium, 3 luminous core, 4 inlaid light.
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
        out.push([face, mat]);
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
    revolve(out, { o: a, f, u, v: cross(f, u) }, [[0, width], [len, width]], 3, mat);
  }
  // Straight rulings of the one-sheeted hyperboloid r² = waist² + (slope·t)². Both families of
  // lines lie in the surface; with slope 1 they are null lines of t² − x² − y², the light cone's metric.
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

  // The mothership, nose along +X, after the light-cone chapter of the books (rapidity-lightcone):
  // a worldline cut into intervals in golden ratio, each drawn as its causal diamond, the two null
  // cones through its end events; a hyperboloid drum woven from light rays; one docked craft per
  // discoverer. More discoverers add diamonds to the keel and rays to the drum.
  const PHI = (1 + Math.sqrt(5)) / 2;
  const STERN = -1.0, KEEL = 0.84;
  function vessel(crew, docked) {
    const hull = [], light = [];
    const diamonds = Math.min(11, 6 + Math.floor(Math.log2(1 + crew)));
    let x = STERN;
    for (let k = 0; k < diamonds; k++) {
      const length = KEEL / PHI ** k;
      revolve(hull, along, [[x, 0], [x + length / 2, length / 2], [x + length, 0]], 6, 1, (k * Math.PI) / 6);
      x += length;
      // One tick of proper time where two diamonds meet.
      if (k < 6) revolve(light, along, [[x - 0.03, 0], [x, 0.03], [x + 0.03, 0]], 4, 4);
    }
    const nose = x;
    revolve(light, along, [[nose - 0.02, 0], [nose + 0.035, 0.05], [nose + 0.09, 0]], 6, 3);

    const drum = { ...along, o: [STERN + KEEL / 2, 0, 0] };
    const waist = 0.47, half = 0.40, rim = Math.hypot(waist, half);
    rulings(hull, drum, waist, 1, -half, half, 12 + 2 * Math.min(crew, 12), 0.007, 2);
    ring(light, drum, -half, rim, 0.010, 48, 4);
    ring(light, drum, half, rim, 0.010, 48, 4);
    ring(hull, drum, 0, waist, 0.008, 40, 2);
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * TAU;
      strut(hull, at(drum, 0, KEEL / 2 - 0.01, angle), at(drum, 0, waist, angle), 0.010, 2);
    }
    // Bell nozzle: the same hyperboloid, opening astern from a narrow throat.
    const bell = [-0.24, -0.17, -0.11, -0.06, -0.02, 0].map(t => [STERN + t, Math.hypot(0.05, t)]);
    revolve(hull, along, bell, 12, 2);
    revolve(light, along, [[STERN - 0.20, 0], [STERN - 0.13, 0.06], [STERN - 0.06, 0]], 6, 3);
    // Docked craft, on the forward rim first and then the aft one, spaced by the golden angle.
    for (let k = 0; k < Math.min(docked, 72); k++) {
      const port = at(drum, k < 36 ? half : -half, rim + 0.045, k * 2.399963229728653);
      revolve(light, { ...along, o: port }, [[-0.075, 0], [0, 0.042], [0.075, 0]], 4, 3);
    }
    return { hull, light, nose: nose + 0.09, dock: STERN + KEEL / 2 };
  }
  // Size of the mothership and pace of its patrol, both growing with the number of discoverers.
  const vesselScale = crew => 1.15 + 0.11 * Math.log2(1 + crew);
  const tempo = crew => 1 + 0.035 * Math.min(crew, 60);

  // Launch tower on the station, y up: a hyperboloid lattice of straight members.
  const TOWER_TOP = 2.3;
  function tower() {
    const frame = [], light = [];
    const waistAt = 1.5, waist = 0.2, slope = Math.sqrt(0.42 ** 2 - waist ** 2) / waistAt;
    const lattice = { ...upright, o: [0, waistAt, 0] };
    rulings(frame, lattice, waist, slope, -waistAt, TOWER_TOP - waistAt, 12, 0.011, 2);
    const radius = y => Math.hypot(waist, slope * (y - waistAt));
    ring(frame, upright, 0.012, 0.42, 0.016, 36, 2);
    ring(frame, upright, 0.012, 0.60, 0.010, 6, 2);
    ring(frame, upright, waistAt, waist, 0.010, 24, 2);
    ring(light, upright, TOWER_TOP, radius(TOWER_TOP), 0.012, 28, 4);
    strut(frame, [0, 0, 0], [0, TOWER_TOP + 0.34, 0], 0.012, 2);
    revolve(light, upright, [[TOWER_TOP + 0.30, 0], [TOWER_TOP + 0.38, 0.05], [TOWER_TOP + 0.46, 0]], 6, 3);
    return { frame, light };
  }
  // A discoverer's craft, nose along +X: two golden diamonds and a bell.
  function craft() {
    const hull = [], light = [];
    revolve(hull, along, [[-0.5, 0], [-0.19, 0.31], [0.12, 0]], 6, 1);
    revolve(hull, along, [[0.12, 0], [0.31, 0.19], [0.5, 0]], 6, 1, Math.PI / 6);
    revolve(hull, along, [-0.22, -0.12, -0.05, 0].map(t => [-0.5 + t, Math.hypot(0.05, t)]), 8, 2);
    revolve(light, along, [[0.46, 0], [0.52, 0.06], [0.58, 0]], 4, 3);
    revolve(light, along, [[-0.66, 0], [-0.58, 0.07], [-0.5, 0]], 4, 3);
    return { hull, light };
  }

  const locale = lang => (lang === 'zh' ? 'zh' : 'en');
  const portalUrl = lang => `${PORTAL}/${locale(lang)}/`;
  const problemUrl = (lang, id) => `${PORTAL}/${locale(lang)}/problems/${encodeURIComponent(id)}`;
  const contributorUrl = (lang, id) => `${PORTAL}/${locale(lang)}/contributors/${encodeURIComponent(id)}`;

  return {
    hash, row, place, stars, patrol, profiles, link, strand, bead, orbit,
    vessel, vesselScale, tempo, tower, craft, TOWER_TOP, TUBE,
    portalUrl, problemUrl, contributorUrl
  };
})();
globalThis.Lean4HumanFrontier = Lean4HumanFrontier;
