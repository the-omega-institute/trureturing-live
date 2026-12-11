//! Public Lean4Human ledger projected for the observatory's frontier layer.
use crate::{now, rows, text};
use anyhow::{Result, ensure};
use live_harness::{publication::GithubApi, store};
use serde_json::{Value, json};
use std::{collections::BTreeMap, path::Path};

const ORIGIN: &str = "https://lean4human.org";
const MAX_PAGES: usize = 400;
const PAGE_BYTES: u64 = 4 * 1024 * 1024;

/// Truth DAG galaxy that displays a proposition, from its first subject key.
pub fn galaxy(subject: &str) -> usize {
    let has = |words: &[&str]| words.iter().any(|w| subject.contains(w));
    if has(&["quantum", "physic", "mechanic"]) {
        1
    } else if has(&["number", "arithmetic", "field", "prime"]) {
        2
    } else if has(&[
        "combinator",
        "graph",
        "discrete-geometry",
        "finite-geometry",
        "order-theory",
        "coding",
    ]) {
        0
    } else if has(&["algebra", "group", "lie-", "ring"]) {
        5
    } else if has(&[
        "analysis",
        "inequalit",
        "probab",
        "polynomial",
        "differential",
        "power-series",
    ]) {
        4
    } else if has(&["topolog", "logic", "information", "computer", "set-theory"]) {
        6
    } else {
        3
    }
}

pub fn valid_problem_id(id: &str) -> bool {
    id.starts_with("L4H-")
        && id.len() <= 160
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn status_code(status: &str) -> Option<u8> {
    match status {
        "unproved" => Some(0),
        "proved" => Some(1),
        "disproved" => Some(2),
        _ => None,
    }
}

/// Reduce catalog pages to one compact row per proposition and one entry per inscribed discoverer.
pub fn project(overview: &Value, pages: &[Value], synced_at: &str) -> Result<Value> {
    // numeric GitHub id -> (login, works, first verified time)
    let mut people: BTreeMap<u64, (String, u64, String)> = BTreeMap::new();
    let mut staged = vec![];
    let mut seen = std::collections::BTreeSet::new();
    for page in pages {
        for p in rows(&page["problems"]) {
            let id = text(&p["problemId"]);
            ensure!(valid_problem_id(id), "unexpected problem identifier");
            if !seen.insert(id.to_owned()) {
                continue;
            }
            let Some(status) = status_code(text(&p["status"])) else {
                continue;
            };
            let subject = rows(&p["subjectKeys"]).first().map(text).unwrap_or("");
            let ins = &p["inscription"];
            let author = text(&ins["author"]["githubId"]).parse::<u64>().ok();
            let verified = text(&ins["verifiedAt"]);
            if let (true, Some(gid)) = (status != 0, author) {
                let entry = people.entry(gid).or_insert_with(|| {
                    (
                        text(&ins["author"]["login"]).to_owned(),
                        0,
                        verified.to_owned(),
                    )
                });
                entry.1 += 1;
                if !verified.is_empty() && (entry.2.is_empty() || verified < entry.2.as_str()) {
                    entry.2 = verified.to_owned();
                }
            }
            let origin = &p["literature"]["origin"];
            let proposers = rows(&origin["proposers"]);
            let proposer = match proposers.len() {
                0 => String::new(),
                1 => text(&proposers[0]).to_owned(),
                _ => format!("{} et al.", text(&proposers[0])),
            };
            let year = origin["year"]
                .as_i64()
                .or(origin["sourceYear"].as_i64())
                .unwrap_or(0);
            staged.push((
                id.to_owned(),
                status,
                galaxy(subject),
                text(&p["title"]).chars().take(180).collect::<String>(),
                if status == 0 { None } else { author },
                if status == 0 { "" } else { verified }.to_owned(),
                proposer,
                year,
            ));
        }
    }
    // Boarding order: earliest first inscription, then ascending numeric id.
    let mut order: Vec<_> = people.iter().collect();
    order.sort_by(|a, b| (a.1.2.as_str(), a.0).cmp(&(b.1.2.as_str(), b.0)));
    let index: BTreeMap<u64, usize> = order
        .iter()
        .enumerate()
        .map(|(i, (gid, _))| (**gid, i))
        .collect();
    let discoverers: Vec<Value> = order
        .iter()
        .map(|(gid, (login, works, first))| {
            json!({"id": gid.to_string(), "login": login, "works": works, "first_at": first})
        })
        .collect();
    let mut counts = [0usize; 3];
    let problems: Vec<Value> = staged
        .into_iter()
        .map(
            |(id, status, cid, title, author, verified, proposer, year)| {
                counts[status as usize] += 1;
                let who = author
                    .and_then(|g| index.get(&g))
                    .map(|i| *i as i64)
                    .unwrap_or(-1);
                json!([id, status, cid, title, who, verified, proposer, year])
            },
        )
        .collect();
    ensure!(!problems.is_empty(), "empty Lean4Human catalog");
    Ok(json!({
        "schema": "trureturing.lean4human-frontier.v1",
        "synced_at": synced_at,
        "source": format!("{ORIGIN}/api/v1/problems"),
        "portal": format!("{ORIGIN}/"),
        "overview": overview,
        "counts": {
            "problems": problems.len(),
            "unproved": counts[0],
            "proved": counts[1],
            "disproved": counts[2]
        },
        "discoverers": discoverers,
        "problems": problems
    }))
}

const FRONTIER_URL: &str = "https://live.trureturing.org/data/lean4human.v1.json";
// Production run 48770963057 first verified the Lean4Human libraryUse release at this time.
const REPORTS_VERIFIED_AFTER: &str = "2026-12-11T11:31:20Z";
const DETAIL_SOURCE: &str = "https://lean4human.org/api/v1/problems/{problemId}";

fn proof_sha(v: &Value) -> Result<&str> {
    let s = text(v);
    ensure!(
        s.len() == 40
            && s.bytes()
                .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()),
        "invalid inscription proofSha"
    );
    Ok(s)
}

fn new_report(
    id: &str,
    entry: &Value,
    status: &str,
    read: &impl Fn(&str) -> Result<Value>,
) -> Result<Value> {
    let sha = proof_sha(&entry["proofSha"])?;
    let (bucket, cursor, parameter) = if status == "proved" {
        ("proofs", "nextProofBefore", "proofBefore")
    } else {
        ("disproofs", "nextDisproofBefore", "disproofBefore")
    };
    let base = format!("{ORIGIN}/api/v1/problems/{id}");
    let mut url = base.clone();
    let mut before = String::new();
    loop {
        let page = read(&url)?;
        ensure!(page["problemId"] == id, "mismatched detail for {id}");
        if let Some(proof) = rows(&page[bucket]).iter().find(|p| p["proofSha"] == sha) {
            let report = &proof["libraryUse"];
            if !report.is_null() {
                ensure!(
                    report["libraries"].is_array()
                        && report["declarations"].is_array()
                        && report["total"].is_u64()
                        && report["complete"].is_boolean(),
                    "invalid libraryUse for {id}"
                );
            }
            return Ok(
                json!({"proofSha":sha,"verifiedAt":entry["verifiedAt"],"libraryUse":report}),
            );
        }
        let next = proof_sha(&page[cursor])?;
        ensure!(
            next > sha && (before.is_empty() || next < before.as_str()),
            "catalog inscription missing from {id} details"
        );
        before = next.to_string();
        url = format!("{base}?{parameter}={before}");
    }
}

fn project_reports(
    pages: &[Value],
    previous: &Value,
    start: &str,
    read: &impl Fn(&str) -> Result<Value>,
) -> Result<Value> {
    let start_at = chrono::DateTime::parse_from_rfc3339(start)?;
    let mut reports = BTreeMap::new();
    for p in pages.iter().flat_map(|page| rows(&page["problems"])) {
        let entry = &p["inscription"];
        let Some(verified) = entry["verifiedAt"].as_str() else {
            continue;
        };
        if chrono::DateTime::parse_from_rfc3339(verified)? <= start_at {
            continue;
        }
        let id = text(&p["problemId"]);
        ensure!(valid_problem_id(id), "unexpected problem identifier");
        let sha = proof_sha(&entry["proofSha"])?;
        let status = text(&p["status"]);
        if !matches!(status, "proved" | "disproved") || reports.contains_key(id) {
            continue;
        }
        let old = &previous["reports"][id];
        let report = if old["proofSha"] == sha
            && old["verifiedAt"] == verified
            && old.get("libraryUse").is_some()
        {
            old.clone()
        } else {
            new_report(id, entry, status, read)?
        };
        reports.insert(id, report);
    }
    let edges: usize = reports
        .values()
        .map(|r| {
            rows(&r["libraryUse"]["declarations"])
                .iter()
                .filter(|d| d["library"] == "trureturing")
                .count()
        })
        .sum();
    Ok(
        json!({"verified_after":start,"source":DETAIL_SOURCE,"declaration_edges":edges,"reports":reports}),
    )
}

fn collect(
    previous: &Value,
    started: &str,
    read: &impl Fn(&str) -> Result<Value>,
) -> Result<Value> {
    let overview = read(&format!("{ORIGIN}/api/v1/problems/overview"))?;
    // The catalog lists one status per query; read all three with their own cursors.
    let mut pages = vec![];
    for status in ["unproved", "proved", "disproved"] {
        let mut cursor = String::new();
        for page_index in 0..MAX_PAGES {
            let url = if cursor.is_empty() {
                format!("{ORIGIN}/api/v1/problems?status={status}&limit=50")
            } else {
                format!("{ORIGIN}/api/v1/problems?status={status}&limit=50&before={cursor}")
            };
            let page = read(&url)?;
            ensure!(
                page["problems"].is_array() && page.get("nextBefore").is_some(),
                "invalid catalog page"
            );
            let next = text(&page["nextBefore"]).to_owned();
            pages.push(page);
            if next.is_empty() {
                break;
            }
            ensure!(valid_problem_id(&next), "unexpected catalog cursor");
            ensure!(
                page_index + 1 < MAX_PAGES && (cursor.is_empty() || next < cursor),
                "catalog pagination did not finish"
            );
            cursor = next;
        }
    }
    let mut view = project(&overview, &pages, started)?;
    view["first_solution_use"] = project_reports(
        &pages,
        &previous["first_solution_use"],
        REPORTS_VERIFIED_AFTER,
        read,
    )?;
    match crate::mathesis::collect(&pages, REPORTS_VERIFIED_AFTER, started, read) {
        Ok(papers) => view["mathesis"] = papers,
        Err(error) => {
            eprintln!("Mathesis paper projection unavailable: {error:#}");
            if let Some(prior) = previous.get("mathesis") {
                view["mathesis"] = prior.clone();
            }
        }
    }
    Ok(view)
}

fn refresh(started: &str, read: &impl Fn(&str) -> Result<Value>) -> Result<Value> {
    // Rebuilds start from a fresh checkout. Only the last published frontier has the latest receipts.
    let previous = read(FRONTIER_URL)?;
    ensure!(
        previous["schema"] == "trureturing.lean4human-frontier.v1"
            && !rows(&previous["problems"]).is_empty(),
        "invalid published frontier"
    );
    match collect(&previous, started, read) {
        Ok(view) => Ok(view),
        Err(err) => {
            eprintln!(
                "Retaining published Lean4Human frontier from {}: {err:#}",
                previous["synced_at"]
            );
            Ok(previous)
        }
    }
}

pub fn sync(output: &Path) -> Result<()> {
    let api = GithubApi::new(String::new(), 0, None)?;
    let mathesis = reqwest::blocking::Client::builder()
        .user_agent("trureturing-live/Mathesis-links")
        .timeout(std::time::Duration::from_secs(30))
        .build()?;
    let view = refresh(&now(), &|url| {
        if url.starts_with(crate::mathesis::ORIGIN) {
            use std::io::Read;
            let response = mathesis.get(url).send()?;
            if response.status() == reqwest::StatusCode::NOT_FOUND
                && url.contains("/external-progress?")
            {
                return Ok(Value::Null);
            }
            let mut body = Vec::new();
            const MAX_RESPONSE: u64 = 32 * 1024 * 1024;
            response
                .error_for_status()?
                .take(MAX_RESPONSE + 1)
                .read_to_end(&mut body)?;
            ensure!(
                body.len() as u64 <= MAX_RESPONSE,
                "Mathesis response exceeds bound"
            );
            return Ok(serde_json::from_slice(&body)?);
        }
        Ok(serde_json::from_slice(&api.public_bytes(url, PAGE_BYTES)?)?)
    })?;
    store::atomic_json(&output.join("lean4human.v1.json"), &view)?;
    println!(
        "Lean4Human frontier: {} propositions, {} discoverers",
        rows(&view["problems"]).len(),
        rows(&view["discoverers"]).len()
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn problem(id: &str, status: &str, subject: &str, author: Option<(&str, &str, &str)>) -> Value {
        let mut p = json!({"problemId": id, "title": id, "status": status, "subjectKeys": [subject],
            "literature": {"origin": {"proposers": ["A", "B"], "sourceYear": 1957}}});
        if let Some((gid, login, at)) = author {
            p["inscription"] =
                json!({"verifiedAt": at, "author": {"githubId": gid, "login": login}});
        }
        p
    }

    #[test]
    fn new_first_solutions_read_the_matching_report_once_and_skip_old_inscriptions() {
        let sha = "1".repeat(40);
        let mut fresh = problem(
            "L4H-1-fresh",
            "disproved",
            "",
            Some(("7", "a", "2026-12-11T14:00:02Z")),
        );
        fresh["inscription"]["proofSha"] = json!(sha);
        let old = problem(
            "L4H-2-old",
            "proved",
            "",
            Some(("7", "a", "2026-12-11T14:00:00Z")),
        );
        let pages = [json!({"problems":[old,fresh]})];
        let report = json!({"libraries":[{"name":"trureturing","revision":"3".repeat(40)}],
            "declarations":[{"library":"trureturing","module":"D5.X","name":"D5.X.use"}],
            "total":7,"complete":false});
        let mut calls = std::cell::RefCell::new(Vec::new());
        let read = |url: &str| {
            calls.borrow_mut().push(url.to_owned());
            ensure!(url.ends_with("/L4H-1-fresh"), "unexpected detail");
            Ok(
                json!({"problemId":"L4H-1-fresh", "disproofs":[{"proofSha":"2".repeat(40)},{"proofSha":sha,"libraryUse":report}]}),
            )
        };
        let bound = "2026-12-11T14:00:00Z";
        let view = project_reports(&pages, &Value::Null, bound, &read).unwrap();
        assert_eq!(calls.get_mut().len(), 1);
        assert_eq!(view["declaration_edges"], 1);
        assert_eq!(view["reports"]["L4H-1-fresh"]["libraryUse"], report);
        let reused =
            project_reports(&pages, &view, bound, &|_| anyhow::bail!("duplicate detail")).unwrap();
        assert_eq!(view, reused);
        assert!(
            project_reports(&pages, &Value::Null, bound, &|_| anyhow::bail!(
                "upstream down"
            ))
            .is_err()
        );
    }

    #[test]
    fn source_outage_preserves_the_published_data_and_its_timestamp() {
        let original = json!({"schema":"trureturing.lean4human-frontier.v1","synced_at":"last success",
            "problems":[["L4H-1-fresh"]],"first_solution_use":{"reports":{},"declaration_edges":0}});
        let read = |url: &str| {
            ensure!(url == FRONTIER_URL, "catalog unavailable");
            Ok(original.clone())
        };
        assert_eq!(refresh("2026-12-11T14:00:01Z", &read).unwrap(), original);
        assert!(
            refresh("2026-12-11T14:00:01Z", &|_| anyhow::bail!(
                "last publication unavailable"
            ))
            .is_err()
        );
    }

    #[test]
    fn subjects_map_to_existing_galaxies() {
        assert_eq!(galaxy("algebraic-combinatorics"), 0);
        assert_eq!(galaxy("quantum-information-theory"), 1);
        assert_eq!(galaxy("number-theory"), 2);
        assert_eq!(galaxy("cellular-automata"), 3);
        assert_eq!(galaxy("complex-analysis"), 4);
        assert_eq!(galaxy("group-theory"), 5);
        assert_eq!(galaxy(""), 3);
    }

    #[test]
    fn projection_counts_and_orders_discoverers_by_first_inscription() {
        let pages = [
            json!({"problems": [
                problem("L4H-1-a", "proved", "number-theory", Some(("20", "late", "2026-12-09T00:00:00Z"))),
                problem("L4H-2-b", "unproved", "graph-theory", None),
            ]}),
            json!({"problems": [
                problem("L4H-3-c", "disproved", "analysis", Some(("7", "early", "2026-12-01T00:00:00Z"))),
                problem("L4H-4-d", "proved", "analysis", Some(("20", "late", "2026-12-10T00:00:00Z"))),
                problem("L4H-1-a", "proved", "number-theory", Some(("20", "late", "2026-12-09T00:00:00Z"))),
            ]}),
        ];
        let view = project(&Value::Null, &pages, "2026-12-11T00:00:00Z").unwrap();
        assert_eq!(
            view["counts"],
            json!({"problems": 4, "unproved": 1, "proved": 2, "disproved": 1})
        );
        assert_eq!(view["discoverers"][0]["login"], "early");
        assert_eq!(view["discoverers"][1]["works"], 2);
        assert_eq!(
            view["problems"][0],
            json!([
                "L4H-1-a",
                1,
                2,
                "L4H-1-a",
                1,
                "2026-12-09T00:00:00Z",
                "A et al.",
                1957
            ])
        );
        assert_eq!(view["problems"][1][4], -1);
    }

    #[test]
    fn foreign_identifiers_are_rejected() {
        let pages = [json!({"problems": [problem("../x", "proved", "", None)]})];
        assert!(project(&Value::Null, &pages, "t").is_err());
        assert!(!valid_problem_id("L4H-a?before=1"));
    }
}
