//! Public reader and source freshness, independent of model credentials.
use chrono::{DateTime, Utc};
use serde_json::{Value, json};

pub fn incomplete_repositories(snapshot: &Value) -> Vec<Value> {
    snapshot["repositories"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|repo| {
            repo["available"] != true
                || !repo["errors"].as_array().is_some_and(Vec::is_empty)
                || !repo["coverage"].as_object().is_some_and(|coverage| {
                    !coverage.is_empty() && coverage.values().all(|v| v["unavailable"] != true)
                })
        })
        .map(|repo| repo["full_name"].clone())
        .collect()
}

pub fn assess(snapshot: &Value, reader: &Value, now: DateTime<Utc>) -> Value {
    let mut failures = Vec::new();
    let mut check = |ok: bool, code: &str| {
        if !ok {
            failures.push(code.to_owned())
        }
    };
    check(
        snapshot["schema"] == "trureturing-live.v1",
        "snapshot_schema",
    );
    check(snapshot["owner"] == "the-omega-institute", "snapshot_owner");
    check(
        snapshot["repositories"]
            .as_array()
            .is_some_and(|x| !x.is_empty()),
        "snapshot_repositories",
    );
    let incomplete_repositories = incomplete_repositories(snapshot);
    check(incomplete_repositories.is_empty(), "snapshot_source_errors");
    let age = |value: &Value| {
        value
            .as_str()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|t| now.signed_duration_since(t).num_seconds())
    };
    let snapshot_age = age(&snapshot["collected_at"]);
    check(
        snapshot_age.is_some_and(|a| (-300..=10800).contains(&a)),
        "snapshot_freshness",
    );
    check(
        reader["schema"] == "trureturing-live-stream.v1",
        "reader_schema",
    );
    let reader_age = age(&reader["observed_at"]);
    check(
        reader_age.is_some_and(|a| (-300..=180).contains(&a)),
        "reader_freshness",
    );
    check(
        reader["publication_sha"].as_str().is_some_and(|s| {
            s.len() == 40
                && s.bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        }),
        "reader_publication_identity",
    );
    check(reader["messages"].is_array(), "reader_messages");
    check(
        reader["coverage"]
            .as_object()
            .is_some_and(|m| !m.is_empty()),
        "reader_coverage",
    );
    check(
        reader["errors"].as_array().is_some_and(|a| a.is_empty()),
        "reader_source_errors",
    );
    if let Some(observer) = reader.get("observer") {
        check(
            observer["retained_entities"]
                .as_u64()
                .zip(observer["entity_limit"].as_u64())
                .is_some_and(|(used, limit)| {
                    limit > 0 && used.saturating_mul(10) < limit.saturating_mul(9)
                }),
            "observer_capacity",
        );
    }
    json!({"schema":"live.reader-health.v1","state":if failures.is_empty(){"healthy"}else{"unresolved"},"observed_at":now.to_rfc3339(),"snapshot_age_seconds":snapshot_age,"reader_age_seconds":reader_age,"publication_sha":reader["publication_sha"],"incomplete_repositories":incomplete_repositories,"observer":reader["observer"],"failures":failures})
}
pub fn inspect() -> anyhow::Result<Value> {
    use std::io::Read;
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .user_agent("trureturing-live-reader-health")
        .build()?;
    let read = |url: &str| -> anyhow::Result<Value> {
        let response = client.get(url).send()?.error_for_status()?;
        anyhow::ensure!(
            response.url().scheme() == "https",
            "non-HTTPS public response"
        );
        let mut bytes = Vec::new();
        response.take(8 * 1024 * 1024 + 1).read_to_end(&mut bytes)?;
        anyhow::ensure!(
            bytes.len() <= 8 * 1024 * 1024,
            "public response exceeds bound"
        );
        Ok(serde_json::from_slice(&bytes)?)
    };
    Ok(
        match (
            read("https://live.trureturing.org/data/snapshot.json"),
            read("https://trureturing-live-reader.vercel.app/api/live"),
        ) {
            (Ok(s), Ok(r)) => {
                let mut result = assess(&s, &r, Utc::now());
                result["snapshot"] = json!({"collected_at":s["collected_at"],"repositories":crate::rows(&s["repositories"]).len(),"requests_used":s["requests_used"],"request_budget":s["request_budget"]});
                result["reader_sources"] = json!({"total":crate::rows(&r["organization"]["sources"]).len(),"fresh":crate::rows(&r["organization"]["sources"]).iter().filter(|s| s["fresh"] == true).count()});
                result
            }
            _ => {
                json!({"schema":"live.reader-health.v1","state":"unresolved","failures":["public_read_unavailable"]})
            }
        },
    )
}
pub fn run(output: &std::path::Path) -> anyhow::Result<()> {
    let result = inspect()?;
    std::fs::write(output, serde_json::to_vec_pretty(&result)?)?;
    println!("{result}");
    anyhow::ensure!(
        result["state"] == "healthy",
        "continuous reader remains unhealthy"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixtures() -> (Value, Value, DateTime<Utc>) {
        (
            json!({"schema":"trureturing-live.v1","owner":"the-omega-institute","repositories":[{"full_name":"the-omega-institute/trureturing","available":true,"errors":[],"coverage":{"issues":{"returned":2}}}],"collected_at":"2026-12-01T00:00:00Z"}),
            json!({"schema":"trureturing-live-stream.v1","observed_at":"2026-12-01T00:00:00Z","publication_sha":"a".repeat(40),"messages":[],"errors":[],"coverage":{"source":{}}}),
            "2026-12-01T00:01:00Z".parse().unwrap(),
        )
    }
    #[test]
    fn fresh_snapshot_cannot_hide_dead_continuous_reader() {
        let (s, mut r, n) = fixtures();
        r["observed_at"] = "2026-11-30T23:00:00Z".into();
        assert_eq!(assess(&s, &r, n)["state"], "unresolved");
    }
    #[test]
    fn missing_publication_or_source_failure_is_unresolved() {
        let (s, mut r, n) = fixtures();
        r["publication_sha"] = Value::Null;
        assert_eq!(assess(&s, &r, n)["state"], "unresolved");
        r["publication_sha"] = "a".repeat(40).into();
        r["errors"] = json!([{"source":"unavailable"}]);
        assert_eq!(assess(&s, &r, n)["state"], "unresolved");
    }
    #[test]
    fn future_clock_and_wrong_owner_do_not_pass() {
        let (mut s, mut r, n) = fixtures();
        s["owner"] = "other".into();
        r["observed_at"] = "2026-12-01T01:00:00Z".into();
        assert_eq!(assess(&s, &r, n)["state"], "unresolved");
    }
    #[test]
    fn current_public_sources_pass() {
        let (s, r, n) = fixtures();
        assert_eq!(assess(&s, &r, n)["state"], "healthy");
    }
    #[test]
    fn fresh_snapshot_with_missing_sources_is_unhealthy() {
        let (mut s, r, n) = fixtures();
        s["repositories"][0]["errors"] = json!(["pulls: collection request budget reached"]);
        let verdict = assess(&s, &r, n);
        assert_eq!(verdict["state"], "unresolved");
        assert!(crate::guard::validate_probe_payload("snapshot_json", &s, n).is_err());
        assert_eq!(
            verdict["incomplete_repositories"][0],
            "the-omega-institute/trureturing"
        );
        s["repositories"][0]["errors"] = json!([]);
        s["repositories"][0]["coverage"]["pulls"] = json!({"unavailable":true});
        assert_eq!(assess(&s, &r, n)["state"], "unresolved");
        assert!(crate::guard::validate_probe_payload("snapshot_json", &s, n).is_err());
    }
    #[test]
    fn entity_pressure_is_visible_before_publication_stops() {
        let (s, mut r, n) = fixtures();
        r["observer"] = json!({"retained_entities":26999,"entity_limit":30000});
        assert_eq!(assess(&s, &r, n)["state"], "healthy");
        r["observer"]["retained_entities"] = 27000.into();
        assert_eq!(assess(&s, &r, n)["failures"], json!(["observer_capacity"]));
    }
}
