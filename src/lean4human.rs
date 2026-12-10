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

pub fn sync(output: &Path) -> Result<()> {
    let api = GithubApi::new(String::new(), 0, None)?;
    let read = |url: &str| -> Result<Value> {
        Ok(serde_json::from_slice(&api.public_bytes(url, PAGE_BYTES)?)?)
    };
    let overview = read(&format!("{ORIGIN}/api/v1/problems/overview")).unwrap_or(Value::Null);
    // The catalog lists one status per query; read all three with their own cursors.
    let mut pages = vec![];
    for status in ["unproved", "proved", "disproved"] {
        let mut cursor = String::new();
        for _ in 0..MAX_PAGES {
            let url = if cursor.is_empty() {
                format!("{ORIGIN}/api/v1/problems?status={status}")
            } else {
                format!("{ORIGIN}/api/v1/problems?status={status}&before={cursor}")
            };
            let page = read(&url)?;
            let next = text(&page["nextBefore"]).to_owned();
            pages.push(page);
            if next.is_empty() {
                break;
            }
            ensure!(valid_problem_id(&next), "unexpected catalog cursor");
            ensure!(next != cursor, "catalog cursor did not advance");
            cursor = next;
        }
    }
    let view = project(&overview, &pages, &now())?;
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
