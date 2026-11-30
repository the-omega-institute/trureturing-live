use serde_json::{Value, json};
use trureturing_live::{collect, guard, live, nebula, reader};
#[test]
fn rust_atlas_matches_previous_projection() {
    let fixture: Value = serde_json::from_str(include_str!("fixtures/atlas.json")).unwrap();
    let (n, d, f) =
        nebula::build(&fixture["manifest"], &fixture["layout"], &fixture["graph"]).unwrap();
    assert_eq!(d, fixture["details"]);
    assert_eq!(f, fixture["full"]);
    assert_eq!(n, fixture["nebula"]);
}
#[test]
fn graph_input_failures_cannot_become_empty_publications() {
    assert!(nebula::build(&json!({}), &json!({"positions":[]}), &json!({"nodes":[]})).is_err());
    for p in [
        "https://evil.test/data",
        "data/atlas-startup/../private",
        "data/atlas-startup/%2e%2e/x",
    ] {
        assert!(nebula::safe_subpath(p).is_err());
    }
}
#[test]
fn explicit_references_keep_source_and_reject_foreign_owner() {
    let r = collect::references(
        "https://github.com/org/repo/pull/2 org/repo#2 https://github.com/other/repo/issues/3",
        "org",
    );
    assert_eq!(r.len(), 1);
    assert_eq!(r[0]["number"], 2);
}
#[test]
fn public_excerpts_strip_sensitive_shapes() {
    let value = live::excerpt(
        "Progress. ```rust\nsecret()\n``` <b>Checked</b> a@example.com /Users/person/private ghp_abcdefghijklmnopqrstuvw",
    );
    for s in ["secret()", "a@example.com", "/Users/", "ghp_"] {
        assert!(!value.contains(s));
    }
    assert!(value.contains("Progress."));
}
#[test]
fn growth_frontier_advances_only_for_added_frozen_d5_files() {
    let saved = json!({"head":"old","events":[],"truncated":false});
    let read =
        json!({"commit":{"sha":"new","commit":{"committer":{"date":"2026-12-01T00:00:00Z"}}}});
    let cmp = json!({"status":"ahead","total_commits":1,"commits":[{}],"files":[{"status":"added","filename":"Golden/Frozen/state/D5/S1/Combinatorics/M.lean.json"},{"status":"modified","filename":"Golden/Frozen/state/D5/S1/Combinatorics/Old.lean.json"},{"status":"added","filename":"D5/S1/Combinatorics/X.lean"}]});
    let result = live::advance_growth(&saved, &read, Some(&cmp));
    assert_eq!(result["events"].as_array().unwrap().len(), 1);
    assert_eq!(result["events"][0]["module"], "D5/S1/Combinatorics/M");
    let diverged = json!({"status":"diverged","files":cmp["files"]});
    assert!(
        live::advance_growth(&saved, &read, Some(&diverged))["events"]
            .as_array()
            .unwrap()
            .is_empty()
    );
}
#[test]
fn reader_pins_immutable_source_and_validates_payload() {
    let sha = "a".repeat(40);
    assert_eq!(
        reader::publication_sha(&format!("<id>Grit::Commit/{sha}</id>")).unwrap(),
        sha
    );
    assert!(reader::publication_sha("https://evil.test/private").is_err());
    assert!(reader::immutable_url("../../secret").is_err());
    assert!(reader::validate(json!({"schema":"foreign"}), &sha).is_err());
    let v=reader::validate(json!({"schema":"trureturing-live-stream.v1","observed_at":"2026-12-01T00:00:00Z","messages":[],"errors":[],"coverage":{}}),&sha).unwrap();
    assert_eq!(v["publication_sha"], sha);
}
#[test]
fn model_cannot_override_deterministic_failure() {
    for raw in [
        None,
        Some(""),
        Some("OK"),
        Some("HEALTHY\nextra"),
        Some("ALERT"),
    ] {
        assert_eq!(guard::parse_model(raw, 0).0, "invalid_diagnosis");
    }
    assert_eq!(
        guard::evaluate(
            &json!({"failures":[{"check":"live","category":"failed_source","detail":"stale"}]}),
            Some("HEALTHY"),
            0
        )["verdict"],
        "anomaly"
    );
}
#[test]
fn guard_checks_both_rename_paths_and_file_modes() {
    let allowed = vec!["site/".into()];
    for diff in [
        "diff --git a/.github/workflows/a.yml b/site/a\nrename from .github/workflows/a.yml\nrename to site/a\n",
        "diff --git a/site/a b/site/a\nnew file mode 120000\n",
        "diff --git a/site/a b/site/a\nindex abc..def 160000\n",
    ] {
        assert!(guard::diff_paths(diff, &allowed).is_err());
    }
    assert!(guard::diff_paths("diff --git a/site/a b/site/a\n", &allowed).is_ok());
}
#[test]
fn patch_round_trip_and_manifest_tampering() {
    use std::process::Command;
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path();
    let git = |args: &[&str]| {
        assert!(
            Command::new("git")
                .args(args)
                .current_dir(dir)
                .output()
                .unwrap()
                .status
                .success()
        );
    };
    git(&["init", "-q"]);
    git(&["config", "user.name", "Test"]);
    git(&["config", "user.email", "test@example.invalid"]);
    std::fs::create_dir(dir.join("site")).unwrap();
    std::fs::write(dir.join("site/a"), "before\n").unwrap();
    git(&["add", "."]);
    git(&["commit", "-qm", "base"]);
    std::fs::write(dir.join("site/a"), "after\n").unwrap();
    let files = tempfile::tempdir().unwrap();
    let patch = files.path().join("a.patch");
    let manifest = files.path().join("manifest.json");
    let allowed = vec!["site/".into()];
    guard::export_patch(dir, &allowed, &patch, &manifest).unwrap();
    git(&["restore", "site/a"]);
    guard::verify_patch(dir, &allowed, &patch, &manifest).unwrap();
    assert_eq!(
        std::fs::read_to_string(dir.join("site/a")).unwrap(),
        "after\n"
    );
    git(&["reset", "--hard", "HEAD"]);
    std::fs::write(&patch, "corrupt").unwrap();
    assert!(guard::verify_patch(dir, &allowed, &patch, &manifest).is_err());
}
