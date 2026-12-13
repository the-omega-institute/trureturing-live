//! Native heartbeat, public recovery, cache projection, growth observation and publication.
use crate::{
    collect::{mention_names, references, run_record, session, truncate},
    rows, text,
};
use anyhow::{Result, ensure};
use live_harness::{
    github::{self, ReaderCache},
    model::*,
    publication::{Api, GithubApi, PointerPublisher, recovery, validate_public_checkpoint},
    store,
};
use regex::Regex;
use serde_json::{Value, json};

fn public_presence(row: &Value) -> Option<Value> {
    let count = |key: &str| u32::try_from(row[key].as_u64()?).ok();
    let (online, working, waiting) = (count("online")?, count("working")?, count("waiting")?);
    let at = chrono::DateTime::parse_from_rfc3339(row["observedAt"].as_str()?).ok()?;
    (working.checked_add(waiting)? == online).then(|| {
        json!({"online":online,"working":working,"waiting":waiting,"observed_at":at.to_rfc3339()})
    })
}

fn research_presence() -> Option<Value> {
    let data = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(4))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .ok()?
        .get("https://lean4human.org/api/v1/research/presence")
        .send()
        .ok()?
        .error_for_status()
        .ok()?
        .json()
        .ok()?;
    public_presence(&data)
}

#[test]
fn presence_filters_and_checks_counts() {
    let mut row = json!({"online":0,"working":0,"waiting":0,"observedAt":"2026-12-01T00:00:00Z","families":[]});
    let empty = public_presence(&row).unwrap();
    assert_eq!(empty["online"], 0);
    assert!(empty.get("families").is_none());
    row["working"] = json!(1);
    assert!(public_presence(&row).is_none());
}
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
    time::{Duration, Instant},
};
pub const REPOSITORY: &str = "the-omega-institute/trureturing-live";
pub const BRANCH: &str = "live-data";
const PUBLICATION_GRACE: Duration = Duration::from_secs(180);
fn publication_stalled(elapsed: Duration, last_success: Option<Duration>) -> bool {
    elapsed.saturating_sub(last_success.unwrap_or_default()) >= PUBLICATION_GRACE
}
pub fn excerpt(body: &str) -> String {
    let mut s = body.to_owned();
    for (p, replacement) in [
        (r"(?s)```.*?(?:```|$)", " [code in source] "),
        (r"<[^>]+>", " "),
        (r"\[([^\]]+)\]\([^)]*\)", "$1"),
        (
            r"(?:gh[pousr]_[\w]+|github_pat_[\w]+|sk-[\w-]{16,})",
            "[credential-like text omitted]",
        ),
        (r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}", "[contact in source]"),
        (r"/(?:Users|home|tmp)/[^\s`]+", "[local path]"),
        (r"[*`#]+", ""),
    ] {
        s = Regex::new(p)
            .unwrap()
            .replace_all(&s, replacement)
            .into_owned();
    }
    truncate(&s.split_whitespace().collect::<Vec<_>>().join(" "), 900)
}
pub fn message_record(v: &Value, repo: &str, kind: &str, owner: &str) -> Result<Value> {
    let body = text(&v["body"]);
    let issue = v["issue_url"]
        .as_str()
        .or(v["pull_request_url"].as_str())
        .unwrap_or("");
    let number = issue
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or("")
        .parse::<u64>()?;
    Ok(
        json!({"id":format!("{repo}:{kind}:{}",v["id"]),"kind":kind,"repository":repo,"number":number,"thread":format!("{repo}#{number}"),"thread_url":format!("https://github.com/{repo}/issues/{number}"),"url":v["html_url"],"actor":v["user"]["login"].as_str().unwrap_or("unknown"),"session":session(body),"mentions":mention_names(body),"created_at":v["created_at"],"updated_at":v["updated_at"],"text":excerpt(body),"references":references(body,owner)}),
    )
}
pub fn frozen_module(path: &str) -> Option<&str> {
    path.strip_prefix("Golden/Frozen/state/")?
        .strip_suffix(".lean.json")
        .filter(|m| m.starts_with("D5/"))
}
pub fn advance_growth(saved: &Value, reading: &Value, comparison: Option<&Value>) -> Value {
    let mut next = saved.clone();
    let head = reading["commit"]["sha"].clone();
    let mut events = rows(&saved["events"]).to_vec();
    if let Some(diff) = comparison
        && diff["status"] == "ahead"
    {
        next["truncated"] = json!(
            rows(&diff["files"]).len() >= 300
                || diff["total_commits"].as_u64().unwrap_or(0)
                    > rows(&diff["commits"]).len() as u64
        );
        let mut known: BTreeSet<String> =
            events.iter().map(|e| text(&e["module"]).into()).collect();
        for file in rows(&diff["files"]) {
            if file["status"] == "added"
                && let Some(module) = frozen_module(text(&file["filename"]))
                && known.insert(module.into())
            {
                let parts: Vec<_> = module.split('/').collect();
                events.push(json!({"module":module,"domain":if parts.len()>3{parts[2]}else{"Other"},"stratum":parts.get(1).copied().unwrap_or(""),"at":reading["commit"]["commit"]["committer"]["date"],"commit":head}));
            }
        }
    }
    if events.len() > 120 {
        events.drain(..events.len() - 120);
    }
    next["head"] = head;
    next["events"] = json!(events);
    next
}
pub fn observe_growth(api: &impl Api, saved: &Value) -> Result<Value> {
    let repo = text(&saved["repository"]);
    let branch = text(&saved["branch"]);
    let reading = api
        .get(&format!("/repos/{repo}/branches/{branch}"), &[])?
        .value;
    let comparison = if saved["head"].is_string() && saved["head"] != reading["commit"]["sha"] {
        Some(
            api.get(
                &format!(
                    "/repos/{repo}/compare/{}...{}",
                    text(&saved["head"]),
                    text(&reading["commit"]["sha"])
                ),
                &[],
            )?
            .value,
        )
    } else {
        None
    };
    Ok(advance_growth(saved, &reading, comparison.as_ref()))
}
pub struct Observer {
    config: Config,
    cache: ReaderCache,
    messages: BTreeMap<String, Value>,
    coverage: Value,
    runs: Value,
    loaded: BTreeMap<String, Value>,
    growth: Value,
}
impl Observer {
    pub fn new(api: &impl Api, deployment: &Value, config: Config) -> Result<Self> {
        live_harness::validate_config(&config)?;
        ensure!(
            config.sources.iter().all(|s| s.runtime.is_none()
                && matches!(
                    s.kind,
                    SourceKind::GithubActions
                        | SourceKind::GithubIssues
                        | SourceKind::GithubPulls
                        | SourceKind::GithubComments
                        | SourceKind::GithubReviews
                )),
            "public observer accepts GitHub-only sources"
        );
        let saved = recovery(api, REPOSITORY, BRANCH, "live.json").unwrap_or(Value::Null);
        let saved = if saved["schema"] == "trureturing-live-stream.v1" {
            saved
        } else {
            Value::Null
        };
        let mut growth = Value::Null;
        if deployment["truth_growth"].is_object() {
            let target = &deployment["truth_growth"];
            ensure!(
                live_harness::repository(text(&target["repository"])),
                "invalid truth repository"
            );
            let branch = text(&target["branch"]);
            ensure!(
                !branch.is_empty() && !branch.contains(['?', '#', '\\']),
                "invalid truth branch"
            );
            growth = json!({"repository":target["repository"],"branch":branch,"head":null,"events":[],"truncated":false,"scope":"Newly added D5 frozen-state files on the declared integration branch; bounded comparison, not historical theorem publication attestation."});
            if saved["truth_growth"]["repository"] == target["repository"]
                && saved["truth_growth"]["branch"] == target["branch"]
            {
                growth = saved["truth_growth"].clone();
                let events = rows(&growth["events"]);
                growth["events"] = json!(
                    events
                        .iter()
                        .skip(events.len().saturating_sub(120))
                        .cloned()
                        .collect::<Vec<_>>()
                );
            }
        }
        Ok(Self {
            config,
            cache: BTreeMap::new(),
            messages: rows(&saved["messages"])
                .iter()
                .map(|m| (text(&m["id"]).into(), m.clone()))
                .collect(),
            coverage: if saved["coverage"].is_object() {
                saved["coverage"].clone()
            } else {
                json!({})
            },
            runs: if saved["focus_runs"].is_object() {
                saved["focus_runs"].clone()
            } else {
                json!({})
            },
            loaded: BTreeMap::new(),
            growth,
        })
    }
    pub fn restore_checkpoint(&self, api: &impl Api, path: &Path) -> Result<()> {
        match recovery(api, REPOSITORY, BRANCH, "organization-checkpoint.json") {
            Ok(value) => {
                let checkpoint: Checkpoint = serde_json::from_value(value)?;
                validate_public_checkpoint(&self.config, &checkpoint)?;
                store::atomic_json(path, &checkpoint)?;
                Ok(())
            }
            Err(live_harness::Error::Source(reason)) if reason == "GitHub HTTP 404" => Ok(()),
            Err(e) => Err(e.into()),
        }
    }
    fn cached_rows(&self, source: &Source) -> Option<Vec<Value>> {
        let repo = source.repository.as_ref()?;
        let paths: BTreeSet<String> = match source.kind {
            SourceKind::GithubComments => [format!("/repos/{repo}/issues/comments")].into(),
            SourceKind::GithubReviews => [format!("/repos/{repo}/pulls/comments")].into(),
            SourceKind::GithubActions => {
                if source.workflow_paths.is_empty() {
                    [format!("/repos/{repo}/actions/runs")].into()
                } else {
                    source
                        .workflow_paths
                        .iter()
                        .map(|p| {
                            format!(
                                "/repos/{repo}/actions/workflows/{}/runs",
                                p.rsplit('/').next().unwrap()
                            )
                        })
                        .collect()
                }
            }
            _ => return Some(vec![]),
        };
        let mut output = vec![];
        let mut found = false;
        for (key, entry) in &self.cache {
            if let Ok((path, _)) = serde_json::from_str::<(String, Value)>(key)
                && paths.contains(&path)
            {
                found = true;
                let value = &entry.value;
                output.extend(
                    if value.is_object() {
                        rows(&value["workflow_runs"])
                    } else {
                        rows(value)
                    }
                    .iter()
                    .cloned(),
                );
            }
        }
        found.then_some(output)
    }
    pub fn observe(
        &mut self,
        api: &GithubApi,
        state: &Path,
        output: &Path,
    ) -> Result<(Value, Checkpoint)> {
        let mut failures = vec![];
        let config = &self.config;
        let cache = &mut self.cache;
        let view = store::transaction(config, state, output, |previous| {
            let collection = github::collect(config, crate::token(), cache.clone(), previous)?;
            *cache = collection.cache;
            failures = collection.failures;
            Ok(collection.ingest)
        })?;
        let checkpoint: Checkpoint = store::read_json(state)?;
        validate_public_checkpoint(&self.config, &checkpoint)?;
        let allowed: BTreeSet<_> = self
            .config
            .sources
            .iter()
            .filter_map(|s| s.repository.as_deref())
            .collect();
        self.messages
            .retain(|_, m| allowed.contains(text(&m["repository"])));
        for source in &self.config.sources {
            let Some(reading) = view.sources.iter().find(|r| r.id == source.id) else {
                continue;
            };
            let at = serde_json::to_value(reading.observed_at)?;
            if at.is_null() || self.loaded.get(&source.id) == Some(&at) {
                continue;
            }
            let Some(records) = self.cached_rows(source) else {
                continue;
            };
            let Some(repo) = source.repository.as_deref() else {
                continue;
            };
            let owner = repo.split('/').next().unwrap_or("");
            if matches!(
                source.kind,
                SourceKind::GithubComments | SourceKind::GithubReviews
            ) {
                let kind = if source.kind == SourceKind::GithubComments {
                    "comment"
                } else {
                    "review_comment"
                };
                for row in &records {
                    let message = message_record(row, repo, kind, owner)?;
                    if !text(&message["text"]).is_empty() {
                        self.messages.insert(text(&message["id"]).into(), message);
                    }
                }
                if kind == "comment" {
                    self.coverage[repo] = json!({"observed_at":at,"comments_returned":records.len(),"truncated":!reading.complete});
                }
            } else if ["core-checks", "book-checks"].contains(&source.id.as_str()) {
                let mut runs: BTreeMap<u64, Value> = BTreeMap::new();
                for row in records {
                    let id = row["id"].as_u64().unwrap_or(0);
                    let rank = |r: &Value| {
                        (
                            r["run_attempt"].as_u64().unwrap_or(1),
                            text(&r["updated_at"]).to_owned(),
                            match text(&r["status"]) {
                                "completed" => 4,
                                "in_progress" => 3,
                                _ => 2,
                            },
                        )
                    };
                    if runs.get(&id).is_none_or(|p| rank(&row) > rank(p)) {
                        runs.insert(id, row);
                    }
                }
                self.runs[repo] = json!({"observed_at":at,"runs":runs.values().map(|r|run_record(r,repo)).collect::<Vec<_>>()});
            }
            self.loaded.insert(source.id.clone(), at);
        }
        let mut messages: Vec<_> = self.messages.values().cloned().collect();
        messages.sort_by(|a, b| text(&b["updated_at"]).cmp(text(&a["updated_at"])));
        messages.truncate(240);
        self.messages = messages
            .iter()
            .map(|m| (text(&m["id"]).into(), m.clone()))
            .collect();
        let mut errors: Vec<_> = failures
            .iter()
            .map(|f| format!("{}: {}", f.source, f.reason))
            .collect();
        if !self.growth.is_null() {
            match observe_growth(api, &self.growth) {
                Ok(next) => self.growth = next,
                Err(e) => errors.push(format!("truth-growth: {e}")),
            }
        }
        Ok((
            json!({"schema":"trureturing-live-stream.v1","observed_at":view.observed_at,"interval_seconds":25,"messages":messages,"focus_runs":self.runs,"coverage":self.coverage,"organization":view,"truth_growth":self.growth,"errors":errors,"observer":{"retained_entities":checkpoint.heads.len(),"entity_limit":self.config.max_entities},"scope":"Public GitHub collaboration and source-bound organization observations. Runtime sessions require an explicitly authorized producer."}),
            checkpoint,
        ))
    }
}
pub fn run(root: &Path, minutes: f64, once: bool, output: Option<&Path>) -> Result<()> {
    ensure!(
        minutes.is_finite() && (0.0..=60.0).contains(&minutes),
        "minutes must be finite and bounded by 60"
    );
    let deployment: Value = store::read_json(&root.join("config.json"))?;
    let config: Config = store::read_json(&root.join("organization.json"))?;
    let api = GithubApi::new(
        crate::token(),
        1600,
        output.is_none().then_some(REPOSITORY.into()),
    )?;
    let mut observer = Observer::new(&api, &deployment, config)?;
    let directory = tempfile::tempdir()?;
    let state = directory.path().join("checkpoint.json");
    let view = directory.path().join("view.json");
    observer.restore_checkpoint(&api, &state)?;
    let mut publisher = PointerPublisher::default();
    let started = Instant::now();
    let mut last_success = None;
    loop {
        let tick = Instant::now();
        let result = (|| -> Result<()> {
            let (mut snapshot, checkpoint) = observer.observe(&api, &state, &view)?;
            snapshot["lean4human_presence"] = research_presence().unwrap_or(Value::Null);
            if let Some(path) = output {
                store::atomic_json(path, &snapshot)?;
            } else {
                publisher.publish(&api,REPOSITORY,BRANCH,"Live data: ",&format!("Live data: {}",text(&snapshot["observed_at"])),&[("live.json",serde_json::to_string(&snapshot)?),("organization-checkpoint.json",serde_json::to_string(&checkpoint)?),("README.md","# Current public observation\n\nMachine-owned orphan pointer. Do not place source or human work here. Original sources retain their identity.\n".into())])?;
            }
            println!(
                "Published {}: {} public messages; {} source errors",
                snapshot["observed_at"],
                rows(&snapshot["messages"]).len(),
                rows(&snapshot["errors"]).len()
            );
            Ok(())
        })();
        match result {
            Ok(()) => last_success = Some(started.elapsed()),
            Err(error) => {
                let message = error.to_string();
                if once
                    || message.contains("pointer")
                    || message.contains("owned")
                    || message.contains("contract violation")
                    || publication_stalled(started.elapsed(), last_success)
                {
                    return Err(error);
                }
                eprintln!("Observation retained after source/publication failure: {message}");
            }
        }
        if once || started.elapsed().as_secs_f64() + 25.0 >= minutes * 60.0 {
            break;
        }
        std::thread::sleep(Duration::from_secs(25).saturating_sub(tick.elapsed()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn repeated_failures_cannot_leave_a_successful_observer_run() {
        assert!(!publication_stalled(Duration::from_secs(179), None));
        assert!(publication_stalled(Duration::from_secs(180), None));
        let success = Some(Duration::from_secs(500));
        assert!(!publication_stalled(Duration::from_secs(679), success));
        assert!(publication_stalled(Duration::from_secs(680), success));
        assert!(!publication_stalled(
            Duration::from_secs(1000),
            Some(Duration::from_secs(999))
        ));
    }
}
