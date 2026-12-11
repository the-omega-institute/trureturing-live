//! Versioned paper membership and original delivery bindings from the public Mathesis API.
use crate::{rows, text};
use anyhow::{Result, ensure};
use chrono::DateTime;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

pub const ORIGIN: &str = "https://mathesis-omega-research.apps.chrono-ai.fun";
pub const CATALOG: &str =
    "https://mathesis-omega-research.apps.chrono-ai.fun/api/v1/collected-papers";
const SOURCE_PREFIX: &str = "https://github.com/the-omega-institute/trureturing/blob/";

fn hex(value: &str, length: usize) -> bool {
    value.len() == length
        && value
            .bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}

fn source(lean: &Value) -> Option<Value> {
    let url = lean["url"].as_str()?;
    let revision = lean["revision"].as_str()?;
    let (pin, path) = url.strip_prefix(SOURCE_PREFIX)?.split_once('/')?;
    let (file, _) = path.split_once('#').unwrap_or((path, ""));
    let module = percent_encoding::percent_decode_str(file.strip_suffix(".lean")?)
        .decode_utf8()
        .ok()?;
    if !hex(pin, 40)
        || pin != revision
        || module.split('/').any(|part| {
            part.is_empty()
                || part == "."
                || part == ".."
                || part.contains(['?', '#', '\\'])
                || part.chars().any(char::is_control)
        })
    {
        return None;
    }
    Some(json!({"module":module.as_ref(),"url":url,"revision":pin}))
}

fn safe_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 160
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
}

fn bind(paper: &Value, progress: &Value, topics: &BTreeSet<&str>) -> Result<Value> {
    let work = text(&paper["id"]);
    let version: u64 = text(&paper["revision"]).parse()?;
    let archive = text(&paper["source"]["sha256"]);
    ensure!(hex(archive, 64), "invalid Mathesis paper source digest");
    let mut targets = BTreeMap::new();
    for row in progress
        .as_array()
        .ok_or_else(|| anyhow::anyhow!("invalid Mathesis progress page"))?
    {
        let observation = &row["observation"];
        let origin = &observation["origin"];
        let receiver = &observation["receiver"];
        let problem = text(&receiver["problem_id"]);
        if !topics.contains(problem) {
            continue;
        }
        let identity = text(&origin["identity"]);
        ensure!(
            origin["work"] == work
                && origin["version"] == version
                && origin["archive_sha256"] == archive
                && !identity.is_empty()
                && hex(text(&row["observation_sha256"]), 64)
                && receiver["repository_url"] == format!("https://github.com/lean4human/{problem}")
                && !text(&receiver["repository_id"]).is_empty()
                && !text(&receiver["target_id"]).is_empty()
                && hex(text(&receiver["target_sha256"]), 64)
                && hex(text(&receiver["baseline_sha"]), 40),
            "inconsistent Mathesis delivery binding for {problem}"
        );
        let target = json!({"problem":problem,"identity":identity,"target":receiver["target_id"],"digest":receiver["target_sha256"],
            "baseline":receiver["baseline_sha"],"repository_id":receiver["repository_id"],"observation":row["observation_sha256"],"last_read_state":row["last_read_state"],"last_checked_at":row["last_checked_at"]});
        ensure!(
            targets.insert(problem, target).is_none(),
            "ambiguous Mathesis delivery for {problem}"
        );
    }
    Ok(
        json!({"work":work,"version":version,"title":paper["title"],"published_on":paper["published_on"],"archive_sha256":archive,
        "paper_url":format!("{ORIGIN}/papers/{work}?version={version}"),"source":source(&paper["lean"]),"targets":targets.into_values().collect::<Vec<_>>() }),
    )
}

pub fn collect(
    pages: &[Value],
    cutoff: &str,
    checked: &str,
    read: &impl Fn(&str) -> Result<Value>,
) -> Result<Value> {
    let after = DateTime::parse_from_rfc3339(cutoff)?;
    let mut topics = BTreeSet::new();
    for topic in pages.iter().flat_map(|page| rows(&page["problems"])) {
        if let Some(published) = topic["publishedAt"].as_str()
            && DateTime::parse_from_rfc3339(published)? > after
        {
            topics.insert(text(&topic["problemId"]));
        }
    }
    let mut papers = Vec::new();
    if !topics.is_empty() {
        let mut url = format!("{CATALOG}?limit=50");
        let mut cursors = BTreeSet::new();
        loop {
            let page = read(&url)?;
            let items = page["items"]
                .as_array()
                .ok_or_else(|| anyhow::anyhow!("invalid Mathesis paper list"))?;
            let mut reached_boundary = false;
            for paper in items {
                if DateTime::parse_from_rfc3339(text(&paper["published_on"]))? <= after {
                    reached_boundary = true;
                    continue;
                }
                let work = text(&paper["id"]);
                let version: u64 = text(&paper["revision"]).parse()?;
                ensure!(
                    safe_id(work) && version > 0,
                    "invalid Mathesis paper version"
                );
                let progress = read(&format!(
                    "{ORIGIN}/api/v1/prepared-targets/sources/{work}/external-progress?version={version}"
                ))?;
                if progress.is_null() {
                    continue;
                } // The source gate returns 404 for an ineligible edition.
                let record = bind(paper, &progress, &topics)?;
                if !rows(&record["targets"]).is_empty() {
                    papers.push(record);
                }
            }
            let Some(before) = page["next_before"].as_str() else {
                break;
            };
            if reached_boundary {
                break;
            }
            ensure!(
                safe_id(before) && cursors.insert(before.to_owned()) && cursors.len() < 400,
                "Mathesis paper pagination did not finish"
            );
            url = format!("{CATALOG}?limit=50&before={before}");
        }
    }
    Ok(json!({"published_after":cutoff,"checked_at":checked,"catalog":CATALOG,"papers":papers}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_papers_join_by_original_delivery_and_pinned_module() {
        let sha = "a".repeat(40);
        let digest = "b".repeat(64);
        let new = "L4H-20261211-120000-D0D0-Topic";
        let old = "L4H-20261210-100000-A0A0-Topic";
        let page = json!({"problems":[{"problemId":new,"publishedAt":"2026-12-11T12:00:00Z"},{"problemId":old,"publishedAt":"2026-12-10T10:00:00Z"}]});
        let paper = json!({"id":"exact-work","revision":"2","source":{"sha256":digest},"title":"Same title","published_on":"2026-12-11T11:58:00Z",
            "lean":{"url":format!("{SOURCE_PREFIX}{sha}/D1/Alpha.lean"),"revision":sha}});
        let observation = |id: &str| {
            json!({"observation_sha256":digest,"observation":{"origin":{"identity":"signed-source-id","work":"exact-work","version":2,"archive_sha256":digest},
            "receiver":{"problem_id":id,"repository_id":"32","repository_url":format!("https://github.com/lean4human/{id}"),"target_id":"x","target_sha256":digest,"baseline_sha":sha}}})
        };
        let mut historical = paper.clone();
        historical["published_on"] = json!("2026-12-10T10:00:00Z");
        historical["id"] = json!("historical");
        let data = collect(&[page], "2026-12-11T11:31:20Z", "now", &|url| {
            if url == format!("{CATALOG}?limit=50") { return Ok(json!({"items":[paper,historical],"next_before":"older"})); }
            assert_eq!(url, format!("{ORIGIN}/api/v1/prepared-targets/sources/exact-work/external-progress?version=2"));
            Ok(json!([observation(new),observation(old)]))
        }).unwrap();
        let row = &data["papers"][0];
        assert_eq!(row["source"]["module"], "D1/Alpha");
        assert_eq!(row["targets"].as_array().unwrap().len(), 1);
        assert_eq!(row["targets"][0]["problem"], new);
        let mut wrong = observation(new);
        wrong["observation"]["origin"]["version"] = json!(1);
        assert!(bind(&paper, &json!([wrong]), &BTreeSet::from([new])).is_err());
        let mut mismatched = paper["lean"].clone();
        mismatched["revision"] = json!("c".repeat(40));
        assert!(source(&mismatched).is_none());
    }
}
