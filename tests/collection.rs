use live_harness::{
    Error, Result,
    publication::{Api, Reading},
};
use serde_json::{Value, json};
use std::sync::Mutex;
use trureturing_live::{collect, guard, live, nebula};
struct Fake {
    paths: Mutex<Vec<String>>,
    private: bool,
    failed: bool,
}
impl Fake {
    fn new(private: bool, failed: bool) -> Self {
        Self {
            paths: Mutex::new(vec![]),
            private,
            failed,
        }
    }
}
const REPO: &str = "org/trureturing";
fn issue() -> Value {
    json!({"number":1,"title":"A question","state":"open","html_url":"https://github.com/org/trureturing/issues/1","body":"","created_at":"2026-12-01T00:00:00Z","updated_at":"2026-12-01T00:00:00Z","comments":1})
}
impl Api for Fake {
    fn get(&self, path: &str, _: &[(&str, String)]) -> Result<Reading> {
        self.paths.lock().unwrap().push(path.into());
        let value = if path == "/repos/org/trureturing" {
            json!({"private":self.private,"visibility":if self.private{"private"}else{"public"},"default_branch":"dev"})
        } else if self.failed {
            return Err(Error::Source("GitHub HTTP 403".into()));
        } else if path.ends_with("/actions/runs") {
            json!({"workflow_runs":[{"id":100,"name":"CI","status":"in_progress","head_sha":"abc","pull_requests":[{"number":2}]}],"total_count":201})
        } else if path.ends_with("/issues/1/comments") {
            json!([{"body":"See org/trureturing-books#8","html_url":"https://github.com/org/trureturing/issues/1#issuecomment-20"}])
        } else if path.ends_with("/issues") {
            let mut pr = issue();
            pr["number"] = json!(2);
            pr["pull_request"] = json!({});
            json!([issue(), pr])
        } else if path.ends_with("/pulls") {
            let mut pr = issue();
            pr["number"] = json!(2);
            pr["head"] = json!({"sha":"abc"});
            json!([pr])
        } else {
            panic!("unexpected path {path}")
        };
        Ok(Reading {
            value,
            next: path.ends_with("/actions/runs"),
        })
    }
}
#[test]
fn private_repositories_are_excluded_before_activity_reads() {
    let api = Fake::new(true, false);
    let r = collect::collect_repository(&api, "org", &json!({"name":"trureturing"}), None);
    assert_eq!(r["available"], false);
    assert_eq!(api.paths.lock().unwrap().len(), 1);
    assert!(r["tasks"].as_array().unwrap().is_empty());
}
#[test]
fn failed_sources_preserve_unknown_coverage() {
    let r = collect::collect_repository(
        &Fake::new(false, true),
        "org",
        &json!({"name":"trureturing"}),
        None,
    );
    assert_eq!(r["available"], true);
    assert_eq!(r["coverage"]["issues"]["unavailable"], true);
    assert_eq!(r["coverage"]["runs_in_progress"]["unavailable"], true);
}
#[test]
fn runs_deduplicate_and_comments_retain_exact_evidence() {
    let r = collect::collect_repository(
        &Fake::new(false, false),
        "org",
        &json!({"name":"trureturing"}),
        None,
    );
    assert_eq!(r["runs"].as_array().unwrap().len(), 1);
    assert_eq!(r["runs"][0]["pull_requests"], json!([2]));
    assert_eq!(r["tasks"].as_array().unwrap().len(), 2);
    assert_eq!(
        r["tasks"][0]["references"][0]["evidence_url"],
        "https://github.com/org/trureturing/issues/1#issuecomment-20"
    );
    assert!(r["tasks"][0].get("body").is_none());
    assert_eq!(r["coverage"]["recent_runs"]["truncated"], true);
}
#[test]
fn total_outage_retains_the_previous_publication() {
    assert!(
        collect::collect(
            &Fake::new(true, false),
            &json!({"owner":"org","repositories":[{"name":"trureturing"}]})
        )
        .is_err()
    );
}
#[test]
fn declared_sessions_do_not_imply_presence() {
    let mut row = issue();
    row["body"] = json!("**Session:** `01a206ca-b419-77e3-a0f9-3597329708f8`.");
    let r = collect::task_record(&row, REPO, "issue", "org");
    assert_eq!(
        r["declared_session"],
        "01a206ca-b419-77e3-a0f9-3597329708f8"
    );
    assert!(r.get("online").is_none());
}
#[test]
fn discussions_preserve_account_and_mentions_without_inventing_session() {
    let r=live::message_record(&json!({"id":7,"body":"@reviewer Please inspect org/books#9","issue_url":"https://api.github.com/repos/org/trureturing/issues/8","html_url":"https://github.com/org/trureturing/issues/8#issuecomment-7","user":{"login":"account"}}),REPO,"comment","org").unwrap();
    assert_eq!(r["number"], 8);
    assert_eq!(r["actor"], "account");
    assert_eq!(r["mentions"], json!(["reviewer"]));
    assert_eq!(r["session"], Value::Null);
}
#[test]
fn all_frozen_module_boundaries_are_checked() {
    for invalid in [
        "Golden/Frozen/state/Other/Thing.lean.json",
        "D5/S1/X.lean",
        "Golden/Frozen/state/D5/X.json",
    ] {
        assert!(live::frozen_module(invalid).is_none());
    }
    assert_eq!(
        live::frozen_module("Golden/Frozen/state/D5/S1/Arith/X.lean.json"),
        Some("D5/S1/Arith/X")
    );
}
#[test]
fn unobserved_growth_is_not_replayed_and_history_is_bounded() {
    let r = json!({"commit":{"sha":"new"}});
    let s = json!({"head":null,"events":[],"truncated":false});
    assert_eq!(live::advance_growth(&s, &r, None)["events"], json!([]));
    let events: Vec<_> = (0..150)
        .map(|i| json!({"module":format!("M{i}")}))
        .collect();
    let s = json!({"events":events});
    assert_eq!(
        live::advance_growth(&s, &r, None)["events"]
            .as_array()
            .unwrap()
            .len(),
        120
    );
}
#[test]
fn malformed_model_and_execution_failure_never_become_healthy() {
    assert_eq!(
        guard::evaluate(&json!({"failures":[]}), None, 0)["verdict"],
        "invalid_diagnosis"
    );
    assert_eq!(
        guard::evaluate(&json!({"failures":[]}), Some("HEALTHY"), 1)["verdict"],
        "invalid_diagnosis"
    );
    assert_eq!(
        guard::evaluate(&json!({"failures":[]}), Some("ALERT\nConcrete failure"), 0)["verdict"],
        "anomaly"
    );
}
#[test]
fn health_rejects_wrong_owner_and_stale_snapshots() {
    let at = chrono::DateTime::parse_from_rfc3339("2026-12-01T00:00:00Z")
        .unwrap()
        .to_utc();
    for v in [
        json!({"schema":"trureturing-live.v1","owner":"foreign","repositories":[{}],"collected_at":"2026-12-01T00:00:00Z"}),
        json!({"schema":"trureturing-live.v1","owner":"the-omega-institute","repositories":[{}],"collected_at":"2025-01-01T00:00:00Z"}),
    ] {
        assert!(guard::validate_probe_payload("snapshot_json", &v, at).is_err());
    }
}
#[test]
fn mode_changes_and_path_traversal_are_rejected() {
    for p in [
        "site/../secret",
        "site/.git/config",
        "/site/a",
        "site//a",
        "site/a\nsecret",
        "site\\a",
    ] {
        assert!(!guard::allowed(p, &["site/".into()]));
    }
    assert!(
        guard::diff_paths(
            "diff --git a/site/a b/site/a\nold mode 100644\nnew mode 120000\n",
            &["site/".into()]
        )
        .is_err()
    );
}
#[test]
fn event_footer_has_distinct_uuid_fields_and_validated_target() {
    let s = guard::event("codex/live-ops/health", "issue", "progress", "org/repo#7").unwrap();
    let rx = regex::Regex::new(r"(?:session|task|event)=([0-9a-f-]{36})").unwrap();
    let ids: std::collections::BTreeSet<_> =
        rx.captures_iter(&s).map(|c| c[1].to_owned()).collect();
    assert_eq!(ids.len(), 3);
    assert!(guard::event("invalid", "issue", "progress", "self").is_err());
    assert!(guard::event("codex/health", "issue", "progress", "https://elsewhere").is_err());
}
#[test]
fn reuse_tiers_match_the_published_contract() {
    for (v, t) in [
        (0, 0),
        (1, 1),
        (5, 1),
        (6, 2),
        (63, 2),
        (64, 3),
        (344, 3),
        (345, 4),
    ] {
        assert_eq!(nebula::reuse_tier(v), t);
    }
}

#[test]
fn public_recovery_rejects_foreign_sources_and_runtime_attribution() {
    use live_harness::{model::*, publication::validate_public_checkpoint};
    let config: Config = serde_json::from_str(include_str!("../organization.json")).unwrap();
    let mut checkpoint = Checkpoint {
        schema: STATE_SCHEMA.into(),
        organization: config.organization.id.clone(),
        as_of: chrono::Utc::now(),
        bindings: Default::default(),
        heads: Default::default(),
        sources: Default::default(),
        recent: vec![],
    };
    validate_public_checkpoint(&config, &checkpoint).unwrap();
    let mut event = Event {
        schema: EVENT_SCHEMA.into(),
        id: "sample".into(),
        source: config.sources[0].id.clone(),
        subject: "sample".into(),
        generation: 1,
        sequence: 1,
        at: chrono::Utc::now(),
        kind: ActivityKind::Task,
        status: Status::Open,
        label: "A public question".into(),
        actor: None,
        url: None,
        task: None,
        references: vec![],
    };
    checkpoint.recent.push(event.clone());
    validate_public_checkpoint(&config, &checkpoint).unwrap();
    event.source = "foreign".into();
    checkpoint.recent = vec![event.clone()];
    assert!(validate_public_checkpoint(&config, &checkpoint).is_err());
    event.source = config.sources[0].id.clone();
    event.kind = ActivityKind::Session;
    checkpoint.recent = vec![event.clone()];
    assert!(validate_public_checkpoint(&config, &checkpoint).is_err());
    event.kind = ActivityKind::Task;
    event.actor = Some(Actor {
        id: "agent".into(),
        label: "Agent".into(),
        kind: ActorKind::Agent,
        tool: Some("Codex".into()),
    });
    checkpoint.recent = vec![event];
    assert!(validate_public_checkpoint(&config, &checkpoint).is_err());
}

#[test]
fn growing_inventory_collects_every_repository_with_a_reserved_endpoint_budget() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    struct Inventory {
        calls: AtomicUsize,
        limit: usize,
    }
    impl Api for Inventory {
        fn get(&self, path: &str, _: &[(&str, String)]) -> Result<Reading> {
            if self.calls.fetch_add(1, Ordering::Relaxed) >= self.limit {
                return Err(Error::Source("collection request budget reached".into()));
            }
            let value = if path == "/orgs/org/repos" {
                let mut names = vec![
                    "trureturing".to_owned(),
                    "trureturing-books".into(),
                    "trureturing-requests".into(),
                ];
                names.extend((0..21).map(|i| format!("trureturing-project-{i:02}")));
                json!(names.iter().map(|name| json!({"name":name,"private":false,"visibility":"public","open_issues_count":1})).collect::<Vec<_>>())
            } else if path.ends_with("/actions/runs") {
                json!({"workflow_runs":[{"id":1,"status":"in_progress"}],"total_count":1})
            } else if path.ends_with("/issues") {
                json!(
                    (1..=4)
                        .map(|number| {
                            let mut row = issue();
                            row["number"] = number.into();
                            row
                        })
                        .collect::<Vec<_>>()
                )
            } else if path.ends_with("/comments") {
                json!([])
            } else if path.ends_with("/pulls") {
                json!([issue()])
            } else {
                panic!("unexpected path {path}");
            };
            Ok(Reading { value, next: false })
        }
    }
    let config = json!({"owner":"org","discovery":{"prefixes":["trureturing"]}});
    let discovery = Inventory {
        calls: AtomicUsize::new(0),
        limit: 5,
    };
    let plan = collect::CollectionPlan::prepare(&discovery, &config).unwrap();
    let api = Inventory {
        calls: AtomicUsize::new(0),
        limit: plan.request_budget(),
    };
    assert!(api.limit > 75);
    let snapshot = plan.collect(&api).unwrap();
    let repos = snapshot["repositories"].as_array().unwrap();
    assert_eq!(repos.len(), 24);
    for repo in repos {
        assert_eq!(repo["available"], true);
        assert_eq!(repo["errors"], json!([]), "{}", repo["full_name"]);
        assert!(!repo["tasks"].as_array().unwrap().is_empty());
    }
    assert_eq!(api.calls.load(Ordering::Relaxed), api.limit);
    assert_eq!(discovery.calls.load(Ordering::Relaxed), 1);
}

#[test]
fn production_capacity_accepts_the_next_event_after_ten_thousand_retained_heads() {
    use live_harness::{model::*, reduce};
    let config: Config = serde_json::from_str(include_str!("../organization.json")).unwrap();
    let at = chrono::Utc::now();
    let event = |i: usize| Event {
        schema: EVENT_SCHEMA.into(),
        id: format!("issue-{i}"),
        source: "core-questions".into(),
        subject: i.to_string(),
        generation: 1,
        sequence: 1,
        at,
        kind: ActivityKind::Task,
        status: Status::Open,
        label: "A public research question".into(),
        actor: None,
        url: Some(format!(
            "https://github.com/the-omega-institute/trureturing/issues/{i}"
        )),
        task: None,
        references: vec![],
    };
    let previous = Checkpoint {
        schema: STATE_SCHEMA.into(),
        organization: config.organization.id.clone(),
        as_of: at,
        bindings: Default::default(),
        heads: (1..=10000)
            .map(|i| {
                (
                    format!("core-questions:{i}"),
                    Head {
                        event: event(i),
                        confirmed_at: at,
                    },
                )
            })
            .collect(),
        sources: [(
            "core-questions".into(),
            SourceCheckpoint {
                observed_at: at,
                cursor: 0,
                complete: false,
            },
        )]
        .into(),
        recent: vec![],
    };
    let ingest = Ingest {
        as_of: at,
        batches: vec![Batch {
            source: "core-questions".into(),
            observed_at: at,
            cursor: None,
            complete: false,
            events: vec![event(10001)],
        }],
    };
    let mut former = config.clone();
    former.max_entities = 10000;
    assert!(reduce(&former, Some(&previous), &ingest).is_err());
    let next = reduce(&config, Some(&previous), &ingest).unwrap();
    assert_eq!(next.heads.len(), 10001);
    live_harness::publication::validate_public_checkpoint(&config, &next).unwrap();
}
