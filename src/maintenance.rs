//! The daily health run can wake the existing scoped repair, once per source run.
use anyhow::{Result, ensure};
use serde_json::{Value, json};
use std::{
    io::Write,
    path::Path,
    process::{Command, Stdio},
};

pub const REPO: &str = "the-omega-institute/trureturing-live";
pub trait RepairControl {
    fn has_open_repair(&mut self) -> Result<bool>;
    fn dispatch(&mut self, note: &str) -> Result<()>;
}
pub struct Source<'a> {
    pub repo: &'a str,
    pub reference: &'a str,
    pub event: &'a str,
    pub schedule: &'a str,
    pub attempt: &'a str,
    pub run: &'a str,
}
pub fn wake(
    source: &Source<'_>,
    reader: &Value,
    verdict: &Value,
    control: &mut dyn RepairControl,
) -> Result<&'static str> {
    ensure!(
        source.repo == REPO && source.reference == "refs/heads/main",
        "foreign maintenance source"
    );
    if source.event != "schedule" || source.schedule != "30 2 * * *" || source.attempt != "1" {
        return Ok("not_daily_first_attempt");
    }
    ensure!(
        !source.run.is_empty() && source.run.bytes().all(|b| b.is_ascii_digit()),
        "invalid source run"
    );
    ensure!(
        reader["schema"] == "live.reader-health.v1",
        "missing exact reader evidence"
    );
    let reader_failed = reader["state"] == "unresolved"
        && reader["failures"].as_array().is_some_and(|v| !v.is_empty());
    let anomaly = verdict["verdict"] == "anomaly"
        && verdict["report_markdown"]
            .as_str()
            .is_some_and(|s| !s.trim().is_empty());
    if !reader_failed && !anomaly {
        ensure!(reader["state"] == "healthy", "invalid reader outcome");
        return Ok("no_display_anomaly");
    }
    if control.has_open_repair()? {
        return Ok("waiting_pr");
    }
    let evidence = json!({"source_run":format!("https://github.com/{REPO}/actions/runs/{}",source.run),"reader":reader,"health":verdict});
    let note = serde_json::to_string(&evidence)?;
    ensure!(
        note.len() <= 24 * 1024,
        "health evidence exceeds repair input bound"
    );
    // No retry: if this POST has an uncertain response, retain the original
    // source run. A rerun cannot repeat this handoff or paid repair.
    control.dispatch(&note)?;
    Ok("dispatch_accepted")
}
struct Github;
fn gh(args: &[&str], body: Option<&Value>) -> Result<Vec<u8>> {
    let mut command = Command::new("gh");
    command
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if body.is_some() {
        command.stdin(Stdio::piped());
    }
    let mut child = command.spawn()?;
    if let Some(body) = body {
        child
            .stdin
            .take()
            .unwrap()
            .write_all(&serde_json::to_vec(body)?)?;
    }
    let output = child.wait_with_output()?;
    ensure!(
        output.status.success(),
        "maintenance GitHub operation failed; inspect original source run, do not replay an uncertain dispatch"
    );
    ensure!(
        output.stdout.len() <= 1024 * 1024,
        "maintenance response exceeds bound"
    );
    Ok(output.stdout)
}
impl RepairControl for Github {
    fn has_open_repair(&mut self) -> Result<bool> {
        let raw = gh(
            &[
                "api",
                &format!(
                    "repos/{REPO}/pulls?state=open&head=the-omega-institute:caretaker/live-repair&per_page=100"
                ),
            ],
            None,
        )?;
        let value: Value = serde_json::from_slice(&raw)?;
        let rows = value
            .as_array()
            .ok_or_else(|| anyhow::anyhow!("invalid PR inventory"))?;
        ensure!(rows.len() < 100, "incomplete PR inventory");
        Ok(!rows.is_empty())
    }
    fn dispatch(&mut self, note: &str) -> Result<()> {
        gh(
            &[
                "api",
                "--method",
                "POST",
                &format!("repos/{REPO}/actions/workflows/live-repair.yml/dispatches"),
                "--input",
                "-",
            ],
            Some(&json!({"ref":"main","inputs":{"mission":"repair-display","note":note}})),
        )?;
        Ok(())
    }
}
pub fn run(evidence: &Path) -> Result<()> {
    let env = |key| std::env::var(key).unwrap_or_default();
    let (repo, reference, event, schedule, attempt, run) = (
        env("GITHUB_REPOSITORY"),
        env("GITHUB_REF"),
        env("GITHUB_EVENT_NAME"),
        env("HEALTH_SCHEDULE"),
        env("GITHUB_RUN_ATTEMPT"),
        env("GITHUB_RUN_ID"),
    );
    let read = |name| -> Result<Value> {
        let bytes = std::fs::read(evidence.join(name))?;
        ensure!(bytes.len() <= 64 * 1024, "health artifact exceeds bound");
        Ok(serde_json::from_slice(&bytes)?)
    };
    let reader = read("reader-health.json")?;
    let verdict = if evidence.join("health-verdict.json").is_file() {
        read("health-verdict.json")?
    } else {
        Value::Null
    };
    let state = wake(
        &Source {
            repo: &repo,
            reference: &reference,
            event: &event,
            schedule: &schedule,
            attempt: &attempt,
            run: &run,
        },
        &reader,
        &verdict,
        &mut Github,
    )?;
    println!(
        "{}",
        json!({"schema":"live.repair-handoff.v1","state":state,"source_run":run})
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[derive(Default)]
    struct Fake {
        open: bool,
        posts: Vec<String>,
    }
    impl RepairControl for Fake {
        fn has_open_repair(&mut self) -> Result<bool> {
            Ok(self.open)
        }
        fn dispatch(&mut self, note: &str) -> Result<()> {
            self.posts.push(note.into());
            Ok(())
        }
    }
    fn source() -> Source<'static> {
        Source {
            repo: REPO,
            reference: "refs/heads/main",
            event: "schedule",
            schedule: "30 2 * * *",
            attempt: "1",
            run: "123",
        }
    }
    fn reader(state: &str) -> Value {
        json!({"schema":"live.reader-health.v1","state":state,"failures":if state=="healthy" {json!([])} else {json!(["reader_freshness"])}})
    }
    #[test]
    fn daily_anomaly_dispatches_exact_evidence_to_existing_repair() {
        let mut api = Fake::default();
        assert_eq!(
            wake(&source(), &reader("unresolved"), &Value::Null, &mut api).unwrap(),
            "dispatch_accepted"
        );
        let note: Value = serde_json::from_str(&api.posts[0]).unwrap();
        assert_eq!(note["reader"]["failures"][0], "reader_freshness");
        assert_eq!(
            note["source_run"],
            format!("https://github.com/{REPO}/actions/runs/123")
        );
    }
    #[test]
    fn healthy_and_invalid_model_diagnosis_do_not_spend_a_repair() {
        let mut api = Fake::default();
        assert_eq!(
            wake(
                &source(),
                &reader("healthy"),
                &json!({"verdict":"invalid_diagnosis"}),
                &mut api
            )
            .unwrap(),
            "no_display_anomaly"
        );
        assert!(api.posts.is_empty());
    }
    #[test]
    fn rerun_hourly_and_manual_runs_cannot_dispatch() {
        for (event, schedule, attempt) in [
            ("schedule", "30 2 * * *", "2"),
            ("schedule", "30 0,1,3-23 * * *", "1"),
            ("workflow_dispatch", "30 2 * * *", "1"),
        ] {
            let mut s = source();
            s.event = event;
            s.schedule = schedule;
            s.attempt = attempt;
            let mut api = Fake::default();
            assert_eq!(
                wake(&s, &reader("unresolved"), &Value::Null, &mut api).unwrap(),
                "not_daily_first_attempt"
            );
            assert!(api.posts.is_empty());
        }
    }
    #[test]
    fn existing_pr_and_missing_evidence_do_not_duplicate_work() {
        let mut api = Fake {
            open: true,
            ..Default::default()
        };
        assert_eq!(
            wake(&source(), &reader("unresolved"), &Value::Null, &mut api).unwrap(),
            "waiting_pr"
        );
        assert!(wake(&source(), &Value::Null, &Value::Null, &mut api).is_err());
        assert!(api.posts.is_empty());
    }
    #[test]
    fn uncertain_dispatch_is_submitted_once_and_a_rerun_cannot_repeat_it() {
        struct Uncertain(usize);
        impl RepairControl for Uncertain {
            fn has_open_repair(&mut self) -> Result<bool> {
                Ok(false)
            }
            fn dispatch(&mut self, _: &str) -> Result<()> {
                self.0 += 1;
                anyhow::bail!("response unknown")
            }
        }
        let mut api = Uncertain(0);
        assert!(wake(&source(), &reader("unresolved"), &Value::Null, &mut api).is_err());
        let mut retry = source();
        retry.attempt = "2";
        assert_eq!(
            wake(&retry, &reader("unresolved"), &Value::Null, &mut api).unwrap(),
            "not_daily_first_attempt"
        );
        assert_eq!(api.0, 1);
    }
    #[test]
    fn foreign_source_has_no_dispatch_authority() {
        let mut api = Fake::default();
        let mut foreign = source();
        foreign.repo = "the-omega-institute/trureturing";
        assert!(wake(&foreign, &reader("unresolved"), &Value::Null, &mut api).is_err());
        assert!(api.posts.is_empty());
    }
}
