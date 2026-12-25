//! Native conversion of published atlas artifacts. Coordinates are presentation; edges retain source direction.
use crate::{rows, text};
use anyhow::{Context, Result, ensure};
use live_harness::{publication::GithubApi, store};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet, VecDeque},
    f64::consts::PI,
    io::Read,
    path::Path,
};
pub fn reuse_tier(n: i64) -> usize {
    match n {
        345.. => 4,
        64.. => 3,
        6.. => 2,
        1.. => 1,
        _ => 0,
    }
}
fn int(v: &Value) -> i64 {
    v.as_i64().unwrap_or(0)
}
fn round(v: f64) -> i64 {
    v.round_ties_even() as i64
}
fn dist(a: [f64; 3], b: [f64; 3]) -> f64 {
    a.into_iter()
        .zip(b)
        .map(|(x, y)| (x - y).powi(2))
        .sum::<f64>()
        .sqrt()
}
struct Graph<'a> {
    nodes: &'a [Value],
    positions: Vec<[f64; 3]>,
    truth: Vec<usize>,
    edges: Vec<(usize, usize)>,
    names: Vec<String>,
    cid: Vec<usize>,
    other: usize,
    degree: Vec<i64>,
    prereqs: Vec<Vec<usize>>,
    dependents: Vec<Vec<usize>>,
}
impl<'a> Graph<'a> {
    fn new(layout: &Value, graph: &'a Value) -> Result<Self> {
        let nodes = rows(&graph["nodes"]);
        let positions = rows(&layout["positions"]);
        ensure!(
            !nodes.is_empty() && nodes.len() == positions.len(),
            "layout/graph length mismatch"
        );
        let positions = positions
            .iter()
            .map(|p| {
                ensure!(rows(p).len() == 3, "invalid atlas position");
                let mut xyz = [0.; 3];
                for i in 0..3 {
                    xyz[i] = p[i]
                        .as_f64()
                        .ok_or_else(|| anyhow::anyhow!("non-numeric atlas position"))?;
                    ensure!(xyz[i].is_finite(), "non-finite atlas position");
                }
                Ok(xyz)
            })
            .collect::<Result<Vec<_>>>()?;
        let truth: Vec<_> = (0..nodes.len())
            .filter(|i| rows(&nodes[*i]).len() > 5 && nodes[*i][1] == "truth")
            .collect();
        ensure!(!truth.is_empty(), "no truth nodes");
        let set: BTreeSet<_> = truth.iter().copied().collect();
        let mut counts: Vec<(String, usize)> = vec![];
        for i in &truth {
            let d = if text(&nodes[*i][5]).is_empty() {
                "Other"
            } else {
                text(&nodes[*i][5])
            };
            if let Some(c) = counts.iter_mut().find(|c| c.0 == d) {
                c.1 += 1;
            } else {
                counts.push((d.into(), 1));
            }
        }
        counts.sort_by_key(|c| std::cmp::Reverse(c.1));
        let mut names: Vec<_> = counts.into_iter().take(7).map(|c| c.0).collect();
        let other = names.len();
        names.push("Other".into());
        let cid = (0..nodes.len())
            .map(|i| {
                names[..other]
                    .iter()
                    .position(|d| d == text(&nodes[i][5]))
                    .unwrap_or(other)
            })
            .collect::<Vec<_>>();
        let mut edges = vec![];
        let mut degree = vec![0; nodes.len()];
        let mut prereqs = vec![vec![]; nodes.len()];
        let mut dependents = prereqs.clone();
        for e in rows(&graph["edges"]) {
            if e[2] != "truth-dependency" {
                continue;
            }
            let (Some(u), Some(v)) = (e[0].as_u64(), e[1].as_u64()) else {
                continue;
            };
            let (u, v) = (u as usize, v as usize);
            if u != v && set.contains(&u) && set.contains(&v) {
                edges.push((u, v));
                degree[u] += 1;
                degree[v] += 1;
                prereqs[v].push(u);
                dependents[u].push(v);
            }
        }
        Ok(Self {
            nodes,
            positions,
            truth,
            edges,
            names,
            cid,
            other,
            degree,
            prereqs,
            dependents,
        })
    }
    fn reuse(&self, i: usize) -> i64 {
        int(&self.nodes[i][13])
    }
    fn layer(&self, i: usize) -> i64 {
        int(&self.nodes[i][12])
    }
    fn sort_hubs(&self, v: &mut [usize]) {
        v.sort_by_key(|i| (-self.reuse(*i), -self.degree[*i], *i));
    }
}
fn anchor(name: &str, cid: usize, n: usize) -> (i64, i64, i64, String, String) {
    let (x, y, z, zh, en) = match name {
        "Combinatorics" => (-475, 935, -150, "组合数学", "COMBINATORICS"),
        "Arith" => (475, 935, -150, "数论算术", "ARITH"),
        "ConceptDynamics" => (-825, 615, -120, "概念动力", "CONCEPT DYNAMICS"),
        "Weil" => (825, 615, -120, "Weil 理论", "WEIL"),
        "Quantum" => (-795, -755, -110, "量子结构", "QUANTUM"),
        "Analytic" => (795, -755, -110, "解析分析", "ANALYTIC"),
        "Observer" => (0, -830, -140, "观察者论", "OBSERVER"),
        "Other" => (0, 980, -240, "公理星带", "FOUNDATIONS"),
        _ => {
            let a = cid as f64 / n as f64 * PI * 2.;
            return (
                (a.cos() * 700.) as i64,
                (350. + a.sin() * 300.) as i64,
                -140,
                name.into(),
                name.to_uppercase(),
            );
        }
    };
    (x, y, z, zh.into(), en.into())
}
pub fn build(manifest: &Value, layout: &Value, graph: &Value) -> Result<(Value, Value, Value)> {
    build_for_modules(manifest, layout, graph, &BTreeSet::new())
}

fn build_for_modules(
    manifest: &Value,
    layout: &Value,
    graph: &Value,
    modules: &BTreeSet<String>,
) -> Result<(Value, Value, Value)> {
    let g = Graph::new(layout, graph)?;
    let n = g.nodes.len();
    let mut pools: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for i in &g.truth {
        pools.entry(g.cid[*i]).or_default().push(*i);
    }
    let mut inter: BTreeMap<(usize, usize), usize> = BTreeMap::new();
    let mut order = vec![];
    for (u, v) in &g.edges {
        let k = (g.cid[*u], g.cid[*v]);
        if k.0 != k.1 {
            if !inter.contains_key(&k) {
                order.push(k);
            }
            *inter.entry(k).or_default() += 1;
        }
    }
    order.sort_by_key(|p| std::cmp::Reverse(inter[p]));
    let mut pairs = BTreeSet::new();
    let mut links = vec![];
    for (u, v) in order.into_iter().take(40) {
        let count = inter[&(u, v)];
        if count < 22 || !pairs.insert((u.min(v), u.max(v))) {
            continue;
        }
        links.push(json!([
            u,
            v,
            count,
            inter.get(&(v, u)).copied().unwrap_or(0)
        ]));
        if links.len() == 16 {
            break;
        }
    }
    let mut stats = BTreeMap::new();
    let mut anchors = BTreeMap::new();
    let mut clusters = vec![];
    for (cid, name) in g.names.iter().enumerate() {
        let Some(pool) = pools.get(&cid) else {
            continue;
        };
        let mut center = [0.; 3];
        for i in pool {
            for (j, c) in center.iter_mut().enumerate() {
                *c += g.positions[*i][j] / pool.len() as f64;
            }
        }
        let mut radii: Vec<_> = pool.iter().map(|i| dist(g.positions[*i], center)).collect();
        radii.sort_by(f64::total_cmp);
        let r90 = radii[(pool.len() as f64 * 0.9) as usize].max(1.);
        stats.insert(cid, (center, r90));
        let (x, y, z, zh, en) = anchor(name, cid, g.names.len());
        let r = if name == "Other" {
            250.
        } else {
            (142. + (pool.len() as f64 / 500.).sqrt() * 34.).min(215.)
        };
        anchors.insert(cid, ([x as f64, y as f64, z as f64], r));
        clusters.push(json!({"id":cid,"name":name,"en":en,"zh":zh,"count":pool.len(),"center":[x,y,z],"radius":round(r)}));
    }
    let mut adjacent = vec![vec![]; n];
    for (u, v) in &g.edges {
        if g.cid[*u] == g.cid[*v] {
            adjacent[*u].push(*v);
            adjacent[*v].push(*u);
        }
    }
    let mut selected = BTreeSet::new();
    for pool in pools.values() {
        let quota = 190.max(round(
            3000. * (0.28 / pools.len() as f64 + 0.72 * pool.len() as f64 / g.truth.len() as f64),
        ) as usize);
        let mut hubs = pool.clone();
        g.sort_hubs(&mut hubs);
        let mut picked = vec![];
        let mut seen = BTreeSet::new();
        for h in &hubs {
            if picked.len() >= (quota as f64 * 0.34) as usize {
                break;
            }
            if reuse_tier(g.reuse(*h)) >= 3 {
                seen.insert(*h);
                picked.push(*h);
            }
        }
        let target = (quota as f64 * 0.72) as usize;
        for root in hubs {
            if picked.len() >= target {
                break;
            }
            if seen.contains(&root) && adjacent[root].is_empty() {
                continue;
            }
            let mut queue = VecDeque::from([root]);
            while !queue.is_empty() && picked.len() < target {
                let cur = queue.pop_front().unwrap();
                if seen.insert(cur) {
                    picked.push(cur);
                }
                let mut neighbors = adjacent[cur].clone();
                g.sort_hubs(&mut neighbors);
                queue.extend(neighbors.into_iter().filter(|i| !seen.contains(i)).take(4));
            }
        }
        let remaining: Vec<_> = pool.iter().filter(|i| !seen.contains(i)).copied().collect();
        let need = quota.saturating_sub(picked.len());
        if !remaining.is_empty() && need > 0 {
            let step = (remaining.len() as f64 / need as f64).max(1.);
            let mut p = 0.;
            while picked.len() < quota && (p as usize) < remaining.len() {
                picked.push(remaining[p as usize]);
                p += step;
            }
        }
        selected.extend(picked);
    }
    let mut sampled: BTreeSet<_> = selected.into_iter().take(3000).collect();
    let cited: Vec<_> = g
        .truth
        .iter()
        .copied()
        .filter(|i| modules.contains(text(&g.nodes[*i][0])))
        .collect();
    sampled.extend(&cited);
    let selected: Vec<_> = sampled.into_iter().collect();
    let index: BTreeMap<_, _> = selected.iter().enumerate().map(|(j, i)| (*i, j)).collect();
    let max_layer = selected
        .iter()
        .map(|i| g.layer(*i))
        .max()
        .unwrap_or(10)
        .max(1) as f64;
    let shells = [
        (0.84, 0.54),
        (0.68, 0.50),
        (0.50, 0.46),
        (0.30, 0.42),
        (0.10, 0.34),
    ];
    let mut stars: Vec<Vec<i64>> = vec![];
    let mut tiers = [0; 5];
    for i in &selected {
        let cid = g.cid[*i];
        let (center, r90) = stats[&cid];
        let (a, gal_r) = anchors[&cid];
        let [dx, dy, dz] = std::array::from_fn(|j| (g.positions[*i][j] - center[j]) / r90);
        let reuse = g.reuse(*i);
        let tier = reuse_tier(reuse);
        tiers[tier] += 1;
        let r_raw = (dx * dx + dy * dy + dz * dz).sqrt();
        let r_norm = (r_raw / 1.35).min(1.);
        let (xyz, r_loc) = if cid == g.other {
            let angle = dy.atan2(dx);
            let halo = 0.86 + 0.32 * r_norm;
            (
                [
                    round(angle.cos() * 920. * halo),
                    round(angle.sin() * 860. * halo),
                    round(-220. + dz.clamp(-1.1, 1.1) * 85.),
                ],
                halo,
            )
        } else {
            let (base, span) = shells[tier];
            let jitter = (((*i as u64 * 2654435761) & 0xffff) as f64) / 65535.;
            let r_target = base + span * (0.65 * r_norm.powf(0.78) + 0.35 * jitter);
            let r = 0.30 * r_raw.min(1.38) + 0.70 * r_target;
            let phi0 = if dx.abs() + dz.abs() > 1e-4 {
                dz.atan2(dx)
            } else {
                jitter * PI * 2.
            };
            let phi = phi0 - 0.30 * (2. * phi0).sin() + 1.38 * r.powf(0.85);
            let y = (dy / r_raw.max(0.35)).clamp(-1.2, 1.2) * (0.38 * (-r * 1.45).exp() + 0.12);
            (
                [
                    round(a[0] + phi.cos() * r * gal_r * 1.04),
                    round(a[1] + y * gal_r * 0.95),
                    round(a[2] + phi.sin() * r * gal_r * 1.04),
                ],
                r,
            )
        };
        let generation = round(
            ((0.58 * (r_loc / 1.25).min(1.) + 0.42 * (g.layer(*i) as f64 / max_layer).min(1.))
                * 100.)
                .clamp(0., 100.),
        );
        let weight = round(((reuse + g.degree[*i]) as f64).ln_1p() * 1.45).min(10);
        stars.push(vec![
            xyz[0],
            xyz[1],
            xyz[2],
            cid as i64,
            generation,
            weight,
            tier as i64,
        ]);
    }
    let mut intra: BTreeMap<usize, Vec<(i64, usize, usize)>> = BTreeMap::new();
    let mut cross = vec![];
    let mut seen = BTreeSet::new();
    for (u, v) in &g.edges {
        let (Some(su), Some(sv)) = (index.get(u), index.get(v)) else {
            continue;
        };
        if !seen.insert((su.min(sv), su.max(sv))) {
            continue;
        }
        let score = g.reuse(*u) + g.reuse(*v) + (g.degree[*u] + g.degree[*v]) * 4;
        let cid = stars[*su][3] as usize;
        if cid == stars[*sv][3] as usize {
            let d = dist(
                std::array::from_fn(|i| stars[*su][i] as f64),
                std::array::from_fn(|i| stars[*sv][i] as f64),
            );
            if (cid != g.other && d > 12. && d < 285.) || (cid == g.other && d > 20. && d < 210.) {
                intra.entry(cid).or_default().push((score, *su, *sv));
            }
        } else {
            cross.push((score, *su, *sv));
        }
    }
    let mut edges = vec![];
    let sort = |v: &mut Vec<(i64, usize, usize)>| v.sort_by_key(|(s, u, v)| (-*s, *u, *v));
    for candidates in intra.values_mut() {
        sort(candidates);
        let mut degrees = vec![0; stars.len()];
        let mut added = 0;
        for (_, u, v) in candidates {
            if degrees[*u] >= 4 || degrees[*v] >= 4 {
                continue;
            }
            degrees[*u] += 1;
            degrees[*v] += 1;
            edges.push(json!([u, v, 0]));
            added += 1;
            if added >= 220.max(1950 / clusters.len().max(1)) {
                break;
            }
        }
    }
    sort(&mut cross);
    edges.extend(cross.iter().take(260).map(|(_, u, v)| json!([u, v, 1])));
    let source = graph["source_snapshot"]["source_commit"].clone();
    let release = manifest["truth_release_digest"].clone();
    let details = selected
        .iter()
        .map(|i| {
            let node = &g.nodes[*i];
            let mut summary = crate::collect::truncate(text(&node[4]), 240);
            if text(&node[4]).chars().count() > 240 {
                summary = summary.trim_end().to_owned() + "…";
            }
            let sampled = |list: &[usize]| {
                let mut out: Vec<_> = list.iter().filter_map(|i| index.get(i).copied()).collect();
                out.sort_by_key(|k| (-g.degree[selected[*k]], *k));
                out.truncate(10);
                out
            };
            json!([
                node[0],
                node[3],
                summary,
                node[10],
                g.layer(*i),
                node[16]["theorem_count"].as_u64().unwrap_or(0),
                g.prereqs[*i].len(),
                g.dependents[*i].len(),
                sampled(&g.prereqs[*i]),
                sampled(&g.dependents[*i])
            ])
        })
        .collect::<Vec<_>>();
    let mut nebula = json!({"schema_version":"trureturing-truth-nebula.v1","source_commit":source,"truth_release_digest":release,"counts":{"total_nodes":n,"truth_nodes":g.truth.len(),"truth_edges":g.edges.len(),"sampled_stars":stars.len(),"sampled_edges":edges.len(),"cluster_links":links.len(),"tiers":tiers},"clusters":clusters,"cluster_links":links,"stars":stars,"edges":edges});
    if !modules.is_empty() {
        let module_stars: BTreeMap<_, _> = cited
            .iter()
            .map(|i| (text(&g.nodes[*i][0]), index[i]))
            .collect();
        nebula["proof_modules"] = json!(module_stars);
    }
    let details = json!({"schema_version":"trureturing-truth-nebula-details.v1","source_commit":source,"truth_release_digest":release,"stars":details});
    let mut axes: [Vec<f64>; 3] =
        std::array::from_fn(|j| g.truth.iter().map(|i| g.positions[*i][j]).collect());
    for axis in &mut axes {
        axis.sort_by(f64::total_cmp);
    }
    let lo = (g.truth.len() as f64 * 0.03) as usize;
    let hi = ((g.truth.len() as f64 * 0.97) as usize).min(g.truth.len() - 1);
    let center: [f64; 3] = std::array::from_fn(|j| (axes[j][lo] + axes[j][hi]) * 0.5);
    let radius: [f64; 3] = std::array::from_fn(|j| ((axes[j][hi] - axes[j][lo]) * 0.5).max(1.));
    let span = radius[0].max(radius[1] * 1.15).max(radius[2] * 1.15);
    let max_layer = g
        .truth
        .iter()
        .map(|i| g.layer(*i))
        .max()
        .unwrap_or(10)
        .max(1);
    let mut ordered = g.truth.clone();
    ordered.sort_by_key(|i| (reuse_tier(g.reuse(*i)), g.layer(*i), *i));
    let atlas_index: BTreeMap<_, _> = ordered.iter().enumerate().map(|(j, i)| (*i, j)).collect();
    let mut flat = vec![];
    let mut coords = vec![];
    let mut sums: BTreeMap<usize, [f64; 4]> = BTreeMap::new();
    let mut full_tiers = [0; 5];
    for i in ordered {
        let xyz: [i64; 3] = std::array::from_fn(|j| {
            round((g.positions[i][j] - center[j]) / span * 1000.).clamp(
                if j == 0 { -1350 } else { -1100 },
                if j == 0 { 1350 } else { 1100 },
            )
        });
        let tier = reuse_tier(g.reuse(i));
        full_tiers[tier] += 1;
        let generation = round(
            (g.layer(i) as f64 / max_layer as f64)
                .clamp(0., 1.)
                .powf(0.55)
                * 99.,
        )
        .clamp(0, 99);
        flat.extend([
            xyz[0],
            xyz[1],
            xyz[2],
            g.cid[i] as i64,
            tier as i64 * 100 + generation,
        ]);
        coords.push(xyz.map(|n| n as f64));
        let s = sums.entry(g.cid[i]).or_default();
        for j in 0..3 {
            s[j] += xyz[j] as f64;
        }
        s[3] += 1.;
    }
    let centers: BTreeMap<_, _> = sums
        .iter()
        .filter(|(cid, _)| **cid < g.other)
        .map(|(cid, s)| {
            (
                cid.to_string(),
                [round(s[0] / s[3]), round(s[1] / s[3]), round(s[2] / s[3])],
            )
        })
        .collect();
    let mut candidates = vec![];
    let mut seen = BTreeSet::new();
    for (u, v) in &g.edges {
        let au = atlas_index[u];
        let av = atlas_index[v];
        if !seen.insert((au.min(av), au.max(av))) {
            continue;
        }
        let distance = dist(coords[au], coords[av]);
        if distance > 980. {
            continue;
        }
        candidates.push((
            g.reuse(*u) + g.reuse(*v) + if distance < 320. { 180 } else { 0 },
            au,
            av,
        ));
    }
    sort(&mut candidates);
    let flat_edges: Vec<_> = candidates
        .iter()
        .take(16000)
        .flat_map(|(_, u, v)| [*u, *v])
        .collect();
    let full = json!({"schema_version":"trureturing-truth-atlas-full.v1","layout_profile":layout["layout_profile"].as_str().or(manifest["layout_profile"].as_str()).unwrap_or("atlas-branched-dag-v5"),"source_commit":source,"truth_release_digest":release,"counts":{"truth_nodes":g.truth.len(),"rendered_edges":flat_edges.len()/2,"max_layer":max_layer,"tiers":full_tiers},"centers":centers,"nodes":flat,"edges":flat_edges});
    Ok((nebula, details, full))
}
pub fn safe_subpath(path: &str) -> Result<&str> {
    let p = path.trim_start_matches('/');
    ensure!(
        p.starts_with("data/atlas-startup/")
            && !p.contains(['\\', '?', '#', '%'])
            && !p.contains("..")
            && !p.contains("://"),
        "unexpected atlas artifact path"
    );
    Ok(p)
}
// Pages publishes each immutable atlas object through its registered archive location.
fn atlas_bytes(
    entry: &Value,
    locations: &Value,
    read: &impl Fn(&str, u64) -> Result<Vec<u8>>,
) -> Result<Vec<u8>> {
    const REPOSITORY: &str = "the-omega-institute/trureturing-pages";
    ensure!(
        locations["schema_version"] == "pages-archive-locations.v1"
            && locations["repository"] == REPOSITORY,
        "invalid atlas location map"
    );
    let path = safe_subpath(text(&entry["path"]))?;
    let sha = text(&entry["digest"])
        .strip_prefix("sha256:")
        .ok_or_else(|| anyhow::anyhow!("missing atlas digest"))?;
    let hex = |value: &str, len: usize| {
        value.len() == len
            && value
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    };
    ensure!(
        hex(sha, 64) && path == format!("data/atlas-startup/{sha}.json.gz"),
        "atlas coordinate does not match digest"
    );
    let item = &locations["objects"][path];
    let commit = text(&item["commit"]);
    let bytes = entry["bytes"].as_u64().unwrap_or(0);
    ensure!(
        hex(commit, 40)
            && (1..=64 * 1024 * 1024).contains(&bytes)
            && item["bytes"] == bytes
            && item["digest"] == entry["digest"],
        "invalid published atlas binding for {path}"
    );
    let url = format!("https://raw.githubusercontent.com/{REPOSITORY}/{commit}/{path}");
    let raw = read(&url, bytes)?;
    ensure!(
        raw.len() as u64 == bytes && format!("{:x}", Sha256::digest(&raw)) == sha,
        "atlas bytes differ from {path}"
    );
    Ok(raw)
}

fn archive_locations(read: impl FnOnce(&str, u64) -> Result<Vec<u8>>) -> Result<Value> {
    // Match MAP_CAP in trureturing-pages/tools/publication-control/src/archive_store.rs.
    const MAP_CAP: u64 = 8 * 1024 * 1024;
    let bytes = read(
        "https://www.trureturing.org/data/pages-archive-locations.v1.json",
        MAP_CAP,
    )
    .context("reading the Pages archive location map")?;
    serde_json::from_slice(&bytes).context("parsing the Pages archive location map")
}

pub fn sync(output: &Path) -> Result<()> {
    let api = GithubApi::new(String::new(), 0, None)?;
    let manifest: Value = serde_json::from_slice(&api.public_bytes(
        "https://www.trureturing.org/data/atlas-startup.v1.json",
        8 * 1024 * 1024,
    )?)?;
    let locations = archive_locations(|url, limit| Ok(api.public_bytes(url, limit)?))?;
    let read = |kind: &str| -> Result<Value> {
        let compressed = atlas_bytes(&manifest["fast"][kind], &locations, &|url, limit| {
            Ok(api.public_bytes(url, limit)?)
        })?;
        let mut bytes = vec![];
        flate2::read::GzDecoder::new(compressed.as_slice())
            .take(128 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)?;
        ensure!(
            bytes.len() <= 128 * 1024 * 1024,
            "atlas decompression bound"
        );
        Ok(serde_json::from_slice(&bytes)?)
    };
    let layout = read("layout")?;
    let graph = read("graph")?;
    let ledger: Value = store::read_json(&output.join("lean4human.v1.json"))?;
    let modules = ledger["first_solution_use"]["reports"]
        .as_object()
        .into_iter()
        .flat_map(|r| r.values())
        .flat_map(|r| rows(&r["libraryUse"]["declarations"]))
        .filter(|d| d["library"] == "trureturing")
        .filter_map(|d| d["module"].as_str())
        .map(|m| m.replace('.', "/"))
        .chain(
            rows(&ledger["mathesis"]["papers"])
                .iter()
                .filter_map(|paper| {
                    let source = &paper["source"];
                    (source["revision"] == graph["source_snapshot"]["source_commit"])
                        .then(|| source["module"].as_str())
                        .flatten()
                        .map(str::to_owned)
                }),
        )
        .collect();
    let (nebula, details, full) = build_for_modules(&manifest, &layout, &graph, &modules)?;
    for (name, value) in [
        ("truth-nebula-details.v1.json", details),
        ("truth-nebula.v1.json", nebula),
        ("truth-atlas-full.v1.json", full),
    ] {
        store::atomic_json(&output.join(name), &value)?;
    }
    Ok(())
}

#[cfg(test)]
mod archive_tests {
    use super::*;

    #[test]
    fn archive_map_reader_accepts_the_full_pages_budget() {
        let map = json!({
            "schema_version": "pages-archive-locations.v1",
            "repository": "the-omega-institute/trureturing-pages",
            "objects": {}
        });
        let read_map = |size| {
            archive_locations(|url, limit| {
                assert_eq!(
                    url,
                    "https://www.trureturing.org/data/pages-archive-locations.v1.json"
                );
                ensure!(size <= limit, "response exceeds byte bound");
                // JSON whitespace exercises the byte boundary without a large fixture.
                let mut bytes = serde_json::to_vec(&map)?;
                bytes.resize(size as usize, b' ');
                Ok(bytes)
            })
        };
        let pages_cap = 8 * 1024 * 1024;
        assert_eq!(read_map(pages_cap).unwrap(), map);
        let error = read_map(pages_cap + 1).unwrap_err();
        assert_eq!(
            error.root_cause().to_string(),
            "response exceeds byte bound"
        );
    }

    #[test]
    fn published_coordinates_bind_the_two_atlas_inputs_to_exact_bytes() {
        let raw = b"compressed atlas object";
        let sha = format!("{:x}", Sha256::digest(raw));
        let path = format!("data/atlas-startup/{sha}.json.gz");
        let entry = json!({"path":path,"digest":format!("sha256:{sha}"),"bytes":raw.len()});
        let pin = "a".repeat(40);
        let mut locations = json!({"schema_version":"pages-archive-locations.v1","repository":"the-omega-institute/trureturing-pages","objects":{(path.clone()):{"commit":pin,"bytes":raw.len(),"digest":entry["digest"]}}});
        let expected = format!(
            "https://raw.githubusercontent.com/the-omega-institute/trureturing-pages/{pin}/{path}"
        );
        let read = |url: &str, limit| {
            assert_eq!(url, expected);
            assert_eq!(limit, raw.len() as u64);
            Ok(raw.to_vec())
        };
        assert_eq!(atlas_bytes(&entry, &locations, &read).unwrap(), raw);
        assert!(atlas_bytes(&entry, &locations, &|_, _| Ok(vec![0; raw.len()])).is_err());
        locations["objects"][&path]["commit"] = json!("main");
        assert!(atlas_bytes(&entry, &locations, &|_, _| panic!("unbound transport")).is_err());
    }
}
