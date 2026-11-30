//! Prevent workflow drift back to a non-Rust automation core.
use std::{fs, path::Path};
fn files(root: &Path, out: &mut Vec<std::path::PathBuf>) {
    for entry in fs::read_dir(root).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            if path.file_name().unwrap() != "__pycache__" {
                files(&path, out);
            }
        } else {
            out.push(path);
        }
    }
}
#[test]
fn every_production_entry_point_delegates_to_rust() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut entries = vec![];
    for dir in [".github/workflows", "tools", "src", "api"] {
        files(&root.join(dir), &mut entries);
    }
    for p in entries {
        let source = fs::read_to_string(&p).unwrap();
        if p.extension().is_some_and(|s| s == "yml") {
            for forbidden in [
                "setup-python",
                "python3 ",
                "python ",
                "scripts/",
                "node api/",
                "api/live.mjs",
            ] {
                assert!(
                    !source.contains(forbidden),
                    "{} still invokes {forbidden}",
                    p.display()
                );
            }
            assert!(
                source.contains("observatory") || source.contains("tools/check.sh"),
                "{} has no Rust entry",
                p.display()
            );
        }
        if p.extension().is_some_and(|s| s == "sh") {
            assert!(!source.contains("python"));
        }
        assert_ne!(p.extension().and_then(|s| s.to_str()), Some("py"));
    }
    assert!(!root.join("api/live.mjs").exists());
    let mut foundation = vec![];
    files(&root.join("vendor/live-harness/src"), &mut foundation);
    assert!(
        foundation
            .iter()
            .all(|p| p.extension().is_some_and(|s| s == "rs"))
    );
}
#[test]
fn existing_schedules_concurrency_and_permission_boundaries_remain() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let live = fs::read_to_string(root.join(".github/workflows/live.yml")).unwrap();
    assert!(live.contains("1-59/5"));
    assert!(live.contains("continuous-public-observer"));
    assert!(live.contains("cancel-in-progress: false"));
    let pages = fs::read_to_string(root.join(".github/workflows/pages.yml")).unwrap();
    assert!(pages.contains("pages-exclusive-deploy"));
    assert!(pages.contains("--max-per-hour 10"));
    assert!(pages.contains("17 */2"));
    for name in [
        "live-health.yml",
        "live-repair.yml",
        "live-template-sync.yml",
    ] {
        let s = fs::read_to_string(root.join(".github/workflows").join(name)).unwrap();
        assert!(s.contains("persist-credentials: false"));
        if name == "live-health.yml" {
            let (before, handoff) = s.split_once("\n  handoff:\n").unwrap();
            let (handoff, after) = handoff.split_once("\n  report:\n").unwrap();
            assert!(!before.contains("actions: write") && !after.contains("actions: write"));
            assert_eq!(handoff.matches("actions: write").count(), 1);
            assert!(!handoff.contains("secrets."));
            assert!(handoff.contains("queue-display-repair --evidence"));
            assert!(handoff.contains("github.event.schedule == '30 2 * * *'"));
        } else {
            assert!(!s.contains("actions: write"));
        }
        assert!(!s.contains("self-hosted"));
    }
}
