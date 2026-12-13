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

  // Join only compiler-reported declarations to modules in this atlas release.
  function proofUses(data, modules) {
    const byProblem = new Map(), byNode = new Map();
    const reports = data?.first_solution_use?.reports || {};
    for (const [problem, report] of Object.entries(reports)) {
      const use = report.libraryUse;
      const pin = use?.libraries?.find(lib => lib.name === 'trureturing')?.revision;
      if (!pin) continue;
      const byModule = new Map();
      for (const declaration of use.declarations) {
        if (declaration.library !== 'trureturing') continue;
        const path = declaration.module.replaceAll('.', '/');
        const idx = modules?.[path];
        if (!Number.isInteger(idx)) continue;
        if (!byModule.has(idx)) {
          const edge = { problem, proofSha: report.proofSha, path, idx, revision: pin, declarations: [] };
          byModule.set(idx, edge);
          if (!byNode.has(idx)) byNode.set(idx, []);
          byNode.get(idx).push(edge);
        }
        byModule.get(idx).declarations.push(declaration.name);
      }
      if (byModule.size) byProblem.set(problem, [...byModule.values()]);
    }
    return { byProblem, byNode };
  }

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

  // Editorial pairings, never proof dependencies. The ledger owns all verdicts and credits.
  const expeditions = [
    ['Wigner 时间延迟', 'Wigner time delay',
      'L4H-20261209-034816-14A1-NovaesStrongAbsorptionCumulants', '强吸收下，时间延迟的累积量是否符合 Novaes 猜想？',
      'L4H-20261209-040958-3ABC-NovaesWeakAbsorptionCumulants', '通道数有限、吸收较弱时，累积量还满足猜想吗？'],
    ['对称符号矩阵', 'Symmetric sign matrices',
      'L4H-20261208-225428-F537-NikiforovRankSixSymmetricSignMatrices', 'Nikiforov 问题 2.20 中的秩六对称符号矩阵存在吗？',
      'L4H-20261208-232813-6C65-NikiforovProblem216SymmetricSignMatrixRanks', '非零奇异值全部相等时，对称符号矩阵能取哪些秩？'],
    ['量子信道收缩', 'Quantum channel contraction',
      'L4H-20261209-165342-E339-HiaiRuskaiCQContractionCoefficients', '量子比特 CQ 信道的黎曼收缩系数是否符合猜想 6.3？',
      'L4H-20261209-172549-7625-HiaiRuskaiCQCenterAllMetrics', '不保持单位元的量子比特 CQ 信道在所有单调度量下都以中心为最优点吗？'],
    ['Hankel 行列式', 'Hankel determinants',
      'L4H-20261209-112326-82B3-SobolewskiUlasConjecture57CyclotomicHankelZeros', 'Hankel 行列式的单位根零点是否满足猜想 5.7？',
      'L4H-20261209-153945-6F9D-SobolewskiUlasHankelQuestion64', '二进制数位构成的 Hankel 行列式有哪些有界次数的根？'],
    ['标准化矩', 'Standardized moments',
      'L4H-20261209-050235-1EAE-MeerWeeksOneSidedStandardizedFifthMoment', '单侧有界分布的标准化五阶矩是否满足 Meer–Weeks 猜想？',
      'L4H-20261209-045301-1505-MeerWeeksHigherStandardizedMomentExtrema', '两点分布能否给出更高阶标准化矩的极值界？'],
    ['图的手套数', 'Glove numbers',
      'L4H-20261210-061828-82E6-CompleteGraphGloveNumber', '完全图的手套数是否符合 Byrne 等人的猜想 2？',
      'L4H-20261208-040753-CA0C-CubicGloveLimsup', '三正则图的手套数在极限下如何变化？'],
    ['非对称空间', 'Asymmetric spaces',
      'L4H-20261209-010303-1DAB-AgyingiGaba87QHyperconvexAsymmetricNorm', '非对称赋范空间的 q-超凸性是否满足问题 8.7 的条件？',
      'L4H-20261209-010912-1DAD-AgyingiGabaProblem81', '最小元轨道与 Smyth 完备性之间有什么关系？']
  ];

  const surveyStops = {
    'Wigner time delay': [['强吸收下的累积量','Strong absorption'],['有限通道 · 弱吸收','Weak absorption · finite channels']],
    'Symmetric sign matrices': [['秩六矩阵的存在性','Rank-six existence'],['可取的矩阵秩','Possible ranks']],
    'Quantum channel contraction': [['黎曼收缩系数','Contraction coefficient'],['中心是否最优','Center optimality']],
    'Hankel determinants': [['单位根零点','Roots of unity'],['有界次数的根','Bounded-degree roots']],
    'Standardized moments': [['标准化五阶矩','Fifth moment'],['高阶矩的极值界','Higher-moment bounds']],
    'Glove numbers': [['完全图','Complete graphs'],['三正则图的极限','Cubic graph limits']],
    'Asymmetric spaces': [['q-超凸性','q-Hyperconvexity'],['Smyth 完备性','Smyth completeness']]
  };

  function surveyRoute(data) {
    const rows = data.problems.map(row);
    const byId = new Map(rows.map(p => [p.id, p]));
    const route = [];
    for (const [zh, en, first, question, second, next] of expeditions) {
      const a = byId.get(first), b = byId.get(second);
      if (!a?.status || !a.at || !b || a.cid !== b.cid) continue;
      const theme = { zh, en };
      const [firstStop, secondStop] = surveyStops[en];
      route.push({ ...a, theme, question, part: 1, stop: firstStop },
        { ...b, theme, question: next, part: 2, stop: secondStop });
    }
    if (route.length) return route;
    // If all featured records retire, retain a predictable field-by-field tour.
    return patrol(data).sort((a,b) => a.cid-b.cid || b.status-a.status);
  }

  // Sweep the published geometry. Sample ids stay aligned with the node reader.
  function surveySweep(atlas, origin, radius, mapPoint) {
    const nodes = new Map(), edges = [];
    const {nodes:raw,edges:pairs,stars} = atlas;
    const count = stars ? stars.length : raw.length / 5;
    for (let i=0; i<count; i++) {
      const s = stars ? stars[i] : raw;
      const k = stars ? 0 : i*5;
      const xyz = stars ? mapPoint(s[0]/1000,s[1]/1000,s[2]/1000,s[3])
        : mapPoint(s[k]/1000,s[k+1]/1000,s[k+2]/1000);
      const distance = Math.hypot(...xyz.map((v,k)=>v-origin[k]));
      if (distance <= radius) nodes.set(i,{id:i,xyz,distance,degree:0});
    }
    for (let i=0; i<pairs.length; i+=stars ? 1 : 2) {
      const a=nodes.get(stars ? pairs[i][0] : pairs[i]), b=nodes.get(stars ? pairs[i][1] : pairs[i+1]);
      if (!a || !b) continue;
      const length = Math.hypot(...a.xyz.map((v,k)=>v-b.xyz[k]));
      if (length > 1.35) continue;
      a.degree++;
      b.degree++;
      edges.push({a,b,distance:Math.max(a.distance,b.distance)});
    }
    const byDistance = (a,b) => a.distance-b.distance;
    return {nodes:[...nodes.values()].filter(n=>n.degree).sort(byDistance),edges:edges.sort(byDistance),radius};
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
  // The mothership is a honeycomb of truncated octahedra, the cell that fills space on the
  // body-centred cubic lattice. Every discoverer has one cell; a craft is one cell, and it docks
  // by taking the next place in the lattice. Cells are bevelled like the station's sculptures:
  // a titanium frame round each face, a recessed crystal panel (teal in the hexagons, violet in
  // the squares) and a lit port in each square face.
  // Lattice coordinates put a cell's square faces at distance 2 and its hexagons at √3; the
  // heading +X is the lattice's threefold axis, so the first six cells ring the first one.
  const CELL = 0.2;
  const AXES = [[1, 1, 1].map(x => x / Math.sqrt(3)), [1, -1, 0].map(x => x / Math.SQRT2), [1, 1, -2].map(x => x / Math.sqrt(6))];
  const toHull = p => AXES.map(e => CELL * (p[0] * e[0] + p[1] * e[1] + p[2] * e[2]));
  const CELL_FACES = (() => {
    const corners = [];
    for (const [i, j, k] of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      for (const a of [-1, 1]) for (const b of [-2, 2]) {
        const v = [0, 0, 0];
        v[j] = a; v[k] = b;
        corners.push(v);
      }
    }
    const normals = [];
    for (let i = 0; i < 3; i++) for (const sign of [-1, 1]) normals.push([0, 1, 2].map(j => (j === i ? 2 * sign : 0)));
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) normals.push([x, y, z]);
    return normals.map(centre => {
      const reach = centre[0] ** 2 + centre[1] ** 2 + centre[2] ** 2;
      const rim = corners.filter(v => Math.abs(v[0] * centre[0] + v[1] * centre[1] + v[2] * centre[2] - reach) < 1e-9);
      // Order the rim by angle about the face's normal.
      const u = rim[0].map((x, i) => x - centre[i]);
      const w = [centre[1] * u[2] - centre[2] * u[1], centre[2] * u[0] - centre[0] * u[2], centre[0] * u[1] - centre[1] * u[0]];
      const angle = v => Math.atan2((v[0] - centre[0]) * w[0] + (v[1] - centre[1]) * w[1] + (v[2] - centre[2]) * w[2],
        Math.sqrt(reach) * ((v[0] - centre[0]) * u[0] + (v[1] - centre[1]) * u[1] + (v[2] - centre[2]) * u[2]));
      rim.sort((p, q) => angle(p) - angle(q));
      return { centre, rim, normal: centre.map(x => x / Math.sqrt(reach)), square: rim.length === 4 };
    });
  })();
  // Places in the lattice in the order they are taken: nearest the first cell first, those
  // beside the heading before those on it, and each place followed by the one opposite.
  const berthCache = [];
  function berths(count) {
    for (let size = 2; berthCache.length < count; size++) {
      const pairs = [];
      for (let x = -size; x <= size; x++) for (let y = -size; y <= size; y++) for (let z = -size; z <= size; z++) {
        if ((x - y) % 2 || (x - z) % 2 || !(x || y || z)) continue;
        const p = [2 * x, 2 * y, 2 * z];
        const [axial, across, up] = AXES.map(e => p[0] * e[0] + p[1] * e[1] + p[2] * e[2]);
        const turn = Math.atan2(up, across);
        if (axial < -1e-9 || (Math.abs(axial) < 1e-9 && (turn < -1e-9 || turn > Math.PI - 1e-9))) continue;
        pairs.push({ p, far: Math.round(p[0] ** 2 + p[1] ** 2 + p[2] ** 2), axial: Math.round(axial * 1e6), turn });
      }
      // Only whole shells inside the cube searched are certain to be complete.
      const sure = pairs.filter(q => q.far <= 4 * size * size);
      sure.sort((q, r) => q.far - r.far || q.axial - r.axial || q.turn - r.turn);
      berthCache.length = 0;
      berthCache.push([0, 0, 0]);
      for (const { p } of sure) berthCache.push(p, p.map(x => -x));
    }
    return berthCache.slice(0, count);
  }
  const sameCell = (p, q) => p[0] === q[0] && p[1] === q[1] && p[2] === q[2];
  // Solid cells at `cells`, an open frame at `open` for the next craft, and a lamp in the
  // foremost hexagon on the heading.
  function honeycomb(cells, open) {
    const cyan = [], violet = [], amber = [], light = [], ports = [];
    const filled = p => cells.some(c => sameCell(c, p));
    // Before anyone has docked there is only the frame, and the lamp's place is inside it.
    let prow = cells[0] || [-1, -1, -1];
    for (const c of cells) if (c[0] === c[1] && c[1] === c[2] && c[0] > prow[0]) prow = c;
    const face = (cell, { centre, rim, normal }, inset, sink) => rim.map(v => toHull([0, 1, 2].map(i =>
      cell[i] + centre[i] + inset * (v[i] - centre[i]) - sink * normal[i])));
    const ringOf = (out, outer, inner, material) => {
      for (let i = 0; i < outer.length; i++) {
        const k = (i + 1) % outer.length;
        out.push([[outer[i], outer[k], inner[k], inner[i]], material]);
      }
    };
    for (const cell of cells) {
      for (const f of CELL_FACES) {
        if (filled(cell.map((x, i) => x + 2 * f.centre[i]))) continue;
        const lamp = cell === prow && f.centre.every(x => x === 1);
        ringOf(cyan, face(cell, f, 1, 0), face(cell, f, 0.90, 0), 2);
        ringOf(lamp ? amber : cyan, face(cell, f, 0.90, 0), face(cell, f, 0.81, 0.12), lamp ? 4 : 2);
        if (lamp) {
          light.push([face(cell, f, 0.81, 0.12), 3]);
        } else if (f.square) {
          // Square faces are violet, with an inlaid ring round the discoverer's lit port.
          ringOf(violet, face(cell, f, 0.81, 0.12), face(cell, f, 0.52, 0.12), 1);
          ringOf(violet, face(cell, f, 0.52, 0.12), face(cell, f, 0.44, 0.12), 4);
          ports.push([face(cell, f, 0.44, 0.12), 4]);
        } else {
          cyan.push([face(cell, f, 0.81, 0.12), 1]);
        }
      }
    }
    if (open) {
      for (const f of CELL_FACES) {
        if (filled(open.map((x, i) => x + 2 * f.centre[i]))) continue;
        ringOf(cyan, face(open, f, 1, 0), face(open, f, 0.86, 0), 2);
        ringOf(amber, face(open, f, 0.86, 0), face(open, f, 0.82, 0.07), 4);
      }
    }
    const lamp = toHull(prow.map(x => x + 1));
    const reach = Math.max(...cells.concat(open ? [open] : []).map(c => Math.hypot(...c))) + Math.sqrt(5);
    return { parts: { cyan, violet, amber }, light, berths: ports, lamp, nose: lamp[0], stern: CELL * reach };
  }

  // The mothership with `docked` discoverers aboard: their cells, and the frame the next craft
  // will fill. `dock` is the centre of that frame.
  function vessel(crew, docked) {
    const count = Math.max(0, Math.min(240, docked));
    const places = berths(count + 1);
    return { ...honeycomb(places.slice(0, count), places[count]), dock: toHull(places[count]), cells: count };
  }
  // The honeycomb gains a cell with every discoverer. Its cells are drawn a little smaller as
  // they multiply, so that the whole grows with the logarithm of the crew.
  function vesselScale(crew) {
    const count = Math.max(1, Math.min(240, crew));
    const reach = Math.max(...berths(count + 1).map(c => Math.hypot(...c))) + Math.sqrt(5);
    return (0.98 + 0.11 * Math.log2(1 + crew)) / (CELL * reach);
  }
  const tempo = crew => 1 + 0.035 * Math.min(crew, 60);

  // Launch tower on the station, y up, built like the station's sculptures. The shaft is a
  // faceted hyperboloid: hexagonal rings on the hyperboloid's profile, each turned 30° from the
  // one below, joined by triangles. Collars with an inlaid ring divide it into four tiers, one
  // for each act a proposition passes through on the way to an inscription, and a cup at the
  // top holds the craft standing by.
  const TOWER_TOP = 2.0;
  const TOWER_TIERS = 4;
  function tower() {
    const cyan = [], violet = [], amber = [], light = [];
    const turned = Math.PI / 6;
    revolve(cyan, upright, [[0, 0.74], [0.09, 0.64]], 6, 0, turned);
    revolve(cyan, upright, [[0.09, 0.64], [0.09, 0]], 6, 0, turned);
    revolve(cyan, upright, [[0.09, 0.54], [0.15, 0.50]], 6, 2, turned);
    revolve(cyan, upright, [[0.15, 0.50], [0.15, 0]], 6, 2, turned);
    const foot = 0.15, top = TOWER_TOP - 0.10, waistAt = 1.26, waist = 0.17;
    const slope = Math.sqrt(0.40 ** 2 - waist ** 2) / (waistAt - foot);
    const radius = y => Math.hypot(waist, slope * (y - waistAt));
    const bands = 2 * TOWER_TIERS, rise = (top - foot) / bands;
    const corner = (level, i) => at(upright, foot + level * rise, radius(foot + level * rise), (i + level / 2) * (TAU / 6));
    for (let level = 0; level < bands; level++) {
      for (let i = 0; i < 6; i++) {
        cyan.push([[corner(level, i), corner(level, i + 1), corner(level + 1, i)], 1]);
        violet.push([[corner(level + 1, i - 1), corner(level, i), corner(level + 1, i)], 1]);
      }
    }
    // A collar at the foot, between the tiers and at the top: titanium with a gold inlay.
    for (let tier = 0; tier <= TOWER_TIERS; tier++) {
      const y = foot + 2 * tier * rise, r = radius(y), twist = tier * (TAU / 6);
      revolve(cyan, upright, [[y - 0.045, r - 0.01], [y - 0.028, r + 0.045], [y - 0.009, r + 0.045]], 6, 2, twist);
      revolve(amber, upright, [[y - 0.009, r + 0.050], [y + 0.009, r + 0.050]], 6, 4, twist);
      revolve(cyan, upright, [[y + 0.009, r + 0.045], [y + 0.028, r + 0.045], [y + 0.045, r - 0.01]], 6, 2, twist);
    }
    // The cup: a titanium wall, a gold rim, a satin lining and a lit floor under the craft.
    const lip = radius(top) + 0.035, twist = TOWER_TIERS * (TAU / 6);
    revolve(cyan, upright, [[top + 0.045, lip], [TOWER_TOP + 0.10, lip + 0.13]], 6, 2, twist);
    revolve(amber, upright, [[TOWER_TOP + 0.10, lip + 0.13], [TOWER_TOP + 0.115, lip + 0.115], [TOWER_TOP + 0.10, lip + 0.10]], 6, 4, twist);
    revolve(violet, upright, [[TOWER_TOP - 0.02, lip - 0.06], [TOWER_TOP + 0.10, lip + 0.10]], 6, 5, twist);
    revolve(light, upright, [[TOWER_TOP - 0.02, 0], [TOWER_TOP - 0.02, lip - 0.06]], 6, 3, twist);
    return { parts: { cyan, violet, amber }, light, berths: [] };
  }

  // A discoverer's craft: one cell of the honeycomb, drawn at the mothership's scale.
  function craft() {
    return honeycomb([[0, 0, 0]], null);
  }

  const locale = lang => (lang === 'zh' ? 'zh' : 'en');
  const portalUrl = lang => `${PORTAL}/${locale(lang)}/`;
  // The portal's pages: `papers`, `problems`, `leaderboard`, `story` or `account`.
  const pageUrl = (lang, page) => `${PORTAL}/${locale(lang)}/${page}`;
  // The portal's instructions for handing a proposition to a coding agent.
  const agentUrl = lang => `${PORTAL}/${locale(lang)}/#agent-quickstart`;
  const problemUrl = (lang, id) => `${PORTAL}/${locale(lang)}/problems/${encodeURIComponent(id)}`;
  const contributorUrl = (lang, id) => `${PORTAL}/${locale(lang)}/contributors/${encodeURIComponent(id)}`;

  return {
    hash, row, place, stars, patrol, surveyRoute, surveySweep, profiles, form, figure, turn, constellation, proofUses,
    vessel, vesselScale, tempo, tower, craft, TOWER_TOP, TOWER_TIERS,
    portalUrl, pageUrl, agentUrl, problemUrl, contributorUrl
  };
})();
globalThis.Lean4HumanFrontier = Lean4HumanFrontier;
