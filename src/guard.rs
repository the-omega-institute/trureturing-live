//! Trusted validation and orchestration for the existing caretaker jobs.
use crate::{now, rows, text};
use anyhow::{Result, bail, ensure};
use clap::Subcommand;
use live_harness::store;
use regex::Regex;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};
#[derive(Subcommand)]
pub enum Commands {
    #[command(hide = true)]
    HealthSandboxProbe {
        #[arg(long)]
        marker: PathBuf,
    },
    ProbeLive {
        #[arg(long, default_value_t = 0)]
        npm_rc: i32,
        #[arg(long, default_value_t = 0)]
        rust_rc: i32,
        #[arg(long, default_value_t = 0)]
        js_rc: i32,
        #[arg(long)]
        out: PathBuf,
    },
    EvaluateHealth {
        #[arg(long)]
        probe: PathBuf,
        #[arg(long)]
        model_output: PathBuf,
        #[arg(long, default_value_t = 0)]
        model_rc: i32,
        #[arg(long)]
        out: PathBuf,
    },
    ExportPatch {
        #[arg(long, default_value = ".")]
        repo_dir: PathBuf,
        #[arg(long, required = true)]
        allowed_prefix: Vec<String>,
        #[arg(long)]
        out_patch: PathBuf,
        #[arg(long)]
        out_manifest: PathBuf,
    },
    VerifyPatch {
        #[arg(long, default_value = ".")]
        repo_dir: PathBuf,
        #[arg(long, required = true)]
        allowed_prefix: Vec<String>,
        #[arg(long)]
        patch: PathBuf,
        #[arg(long)]
        manifest: PathBuf,
    },
    FormatAgentEvent {
        #[arg(long)]
        agent: String,
        #[arg(long)]
        action: String,
        #[arg(long)]
        state: String,
        #[arg(long, default_value = "self")]
        target: String,
    },
    ConfigureCaretaker {
        #[arg(long)]
        kind: String,
    },
    Caretaker {
        #[arg(long)]
        kind: String,
        #[arg(long)]
        phase: String,
        #[arg(long, default_value = ".")]
        target: PathBuf,
    },
}
pub fn github_output(key: &str, value: &str) -> Result<()> {
    ensure!(!value.contains(['\r', '\n']), "invalid workflow output");
    if let Ok(path) = std::env::var("GITHUB_OUTPUT") {
        writeln!(
            fs::OpenOptions::new().append(true).open(path)?,
            "{key}={value}"
        )?;
    }
    Ok(())
}
fn command(dir: &Path, program: &str, args: &[&str]) -> Result<Vec<u8>> {
    let out = Command::new(program).args(args).current_dir(dir).output()?;
    ensure!(
        out.status.success(),
        "{program} failed ({:?}): {}",
        out.status.code(),
        String::from_utf8_lossy(&out.stderr)
    );
    Ok(out.stdout)
}
fn git(dir: &Path, args: &[&str]) -> Result<String> {
    Ok(String::from_utf8(command(dir, "git", args)?)?)
}
fn prefixes(values: &[String]) -> Result<Vec<String>> {
    values
        .iter()
        .map(|p| {
            let p = p.trim_end_matches('/');
            ensure!(
                !p.is_empty()
                    && !p.starts_with('/')
                    && !p.contains('\\')
                    && !p.split('/').any(|v| ["", ".", "..", ".git"].contains(&v)),
                "invalid allowed prefix"
            );
            Ok(format!("{p}/"))
        })
        .collect()
}
pub fn allowed(path: &str, prefixes: &[String]) -> bool {
    !path.is_empty()
        && !path.starts_with('/')
        && !path
            .chars()
            .any(|c| c.is_control() || c == '\\' || c == '"')
        && !path
            .split('/')
            .any(|p| ["", ".", "..", ".git"].contains(&p))
        && prefixes.iter().any(|p| path.starts_with(p))
}
pub fn diff_paths(diff: &str, allowed_prefixes: &[String]) -> Result<Vec<String>> {
    let p = prefixes(allowed_prefixes)?;
    let header = Regex::new(r"^diff --git a/(.+) b/(.+)$")?;
    let mode = Regex::new(
        r"^(?:(?:new|old)(?: file)? mode (?:120000|160000)|index [0-9a-f]+\.\.[0-9a-f]+ (?:120000|160000))$",
    )?;
    let mut paths = BTreeSet::new();
    for line in diff.lines() {
        ensure!(!mode.is_match(line), "symlink/submodule patch rejected");
        if let Some(c) = header.captures(line) {
            for value in [&c[1], &c[2]] {
                ensure!(allowed(value, &p), "out-of-scope diff path {value}");
                paths.insert(value.to_owned());
            }
        } else {
            for prefix in ["rename from ", "rename to ", "copy from ", "copy to "] {
                if let Some(path) = line.strip_prefix(prefix) {
                    ensure!(allowed(path, &p), "out-of-scope rename/copy {path}");
                    paths.insert(path.into());
                }
            }
        }
    }
    ensure!(
        diff.trim().is_empty() || !paths.is_empty(),
        "nonempty patch without valid headers"
    );
    Ok(paths.into_iter().collect())
}
fn changes(dir: &Path) -> Result<Vec<(String, String, Option<String>)>> {
    let raw = command(dir, "git", &["status", "--porcelain=v1", "-z", "-uall"])?;
    let mut tokens = raw.split(|b| *b == 0).filter(|s| !s.is_empty());
    let mut output = vec![];
    while let Some(tok) = tokens.next() {
        let s = std::str::from_utf8(tok)?;
        ensure!(
            s.len() >= 4 && s.as_bytes()[2] == b' ',
            "invalid git status"
        );
        let code = &s[..2];
        let original = if code.contains(['R', 'C']) {
            Some(
                std::str::from_utf8(
                    tokens
                        .next()
                        .ok_or_else(|| anyhow::anyhow!("truncated rename"))?,
                )?
                .to_owned(),
            )
        } else {
            None
        };
        output.push((code.into(), s[3..].into(), original));
    }
    Ok(output)
}
fn validate_tree_path(dir: &Path, path: &str, p: &[String]) -> Result<()> {
    ensure!(allowed(path, p), "out-of-scope path {path}");
    let mut parent = dir.to_path_buf();
    for part in path.split('/') {
        parent.push(part);
        if let Ok(meta) = fs::symlink_metadata(&parent) {
            ensure!(!meta.file_type().is_symlink(), "symlink path {path}");
        }
    }
    Ok(())
}
fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
pub fn export_patch(dir: &Path, p: &[String], patch: &Path, manifest: &Path) -> Result<Value> {
    let p = prefixes(p)?;
    let base = git(dir, &["rev-parse", "HEAD"])?;
    let entries = changes(dir)?;
    let mut untracked = vec![];
    for (code, path, old) in entries {
        validate_tree_path(dir, &path, &p)?;
        if let Some(old) = old {
            validate_tree_path(dir, &old, &p)?;
        }
        if code == "??" {
            untracked.push(path);
        }
    }
    if !untracked.is_empty() {
        let mut args = vec!["add", "-N", "--"];
        args.extend(untracked.iter().map(String::as_str));
        git(dir, &args)?;
    }
    let diff = command(
        dir,
        "git",
        &["diff", "--binary", "--full-index", "--find-renames", "HEAD"],
    )?;
    let paths = diff_paths(std::str::from_utf8(&diff)?, &p)?;
    fs::write(patch, &diff)?;
    let record = json!({"has_changes":!paths.is_empty(),"base_sha":base.trim(),"allowed_prefixes":p,"changed_paths":paths,"patch_sha256":hash(&diff)});
    store::atomic_json(manifest, &record)?;
    Ok(record)
}
pub fn verify_patch(dir: &Path, p: &[String], patch: &Path, manifest: &Path) -> Result<Value> {
    let p = prefixes(p)?;
    let manifest: Value = store::read_json(manifest)?;
    let base = git(dir, &["rev-parse", "HEAD"])?;
    ensure!(manifest["base_sha"] == base.trim(), "patch base mismatch");
    ensure!(
        changes(dir)?.is_empty(),
        "trusted checkout must be clean before applying"
    );
    let diff = fs::read(patch)?;
    ensure!(
        manifest["patch_sha256"] == hash(&diff),
        "patch SHA-256 mismatch"
    );
    let paths = diff_paths(std::str::from_utf8(&diff)?, &p)?;
    ensure!(
        manifest["changed_paths"] == json!(paths),
        "patch path manifest mismatch"
    );
    ensure!(
        manifest["has_changes"] == !paths.is_empty(),
        "patch change manifest mismatch"
    );
    for path in &paths {
        validate_tree_path(dir, path, &p)?;
    }
    if paths.is_empty() {
        return Ok(json!({"applied":false,"changed_paths":[]}));
    }
    let patch = patch.canonicalize()?;
    let file = patch
        .to_str()
        .ok_or_else(|| anyhow::anyhow!("invalid patch path"))?;
    git(dir, &["apply", "--check", "--index", file])?;
    git(dir, &["apply", "--index", file])?;
    for (_, path, old) in changes(dir)? {
        validate_tree_path(dir, &path, &p)?;
        if let Some(old) = old {
            validate_tree_path(dir, &old, &p)?;
        }
    }
    Ok(json!({"applied":true,"changed_paths":paths,"base_sha":base.trim()}))
}
pub fn parse_model(raw: Option<&str>, rc: i32) -> (String, String) {
    if rc != 0 {
        return (
            "invalid_diagnosis".into(),
            format!("Model execution failed with exit code {rc}."),
        );
    }
    let Some(raw) = raw else {
        return (
            "invalid_diagnosis".into(),
            "Model output file missing.".into(),
        );
    };
    let raw = raw.trim();
    let mut lines = raw.lines();
    let first = lines.next().unwrap_or("").trim();
    let rest = lines.collect::<Vec<_>>().join("\n");
    match (first, rest.trim().is_empty()) {
        ("HEALTHY", true) => ("healthy".into(), String::new()),
        ("ALERT", false) => ("anomaly".into(), rest.trim().into()),
        _ => (
            "invalid_diagnosis".into(),
            "Empty or malformed model diagnosis.".into(),
        ),
    }
}
pub fn evaluate(probe: &Value, raw: Option<&str>, rc: i32) -> Value {
    let (status, report) = parse_model(raw, rc);
    let failures = rows(&probe["failures"]);
    let (verdict, report) = if !failures.is_empty() {
        let mut lines = vec!["### Deterministic Probe Failures".into()];
        for f in failures {
            lines.push(format!(
                "- `{}` ({}): {}",
                text(&f["check"]),
                text(&f["category"]),
                text(&f["detail"])
            ));
        }
        lines.push(if status == "healthy" {
            "Model HEALTHY overridden by deterministic failures.".into()
        } else {
            report
        });
        ("anomaly", lines.join("\n"))
    } else if status == "healthy" {
        ("healthy", String::new())
    } else if status == "anomaly" {
        ("anomaly", report)
    } else {
        (
            "invalid_diagnosis",
            format!(
                "### Incomplete / Invalid Caretaker Diagnosis\n\n{report}\nRefusing to mark healthy until diagnosis succeeds."
            ),
        )
    };
    json!({"verdict":verdict,"model_status":status,"probe_all_passed":failures.is_empty(),"probe_failures":failures,"report_markdown":report})
}
pub fn probe(npm: i32, rust: i32, js: i32) -> Result<Value> {
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .user_agent("trureturing-live-caretaker/2")
        .build()?;
    let mut checks = json!({"local":{"npm_rc":npm,"rust_rc":rust,"js_rc":js}});
    let mut failures = vec![];
    for (key, rc) in [("npm_ci", npm), ("rust_tests", rust), ("js_tests", js)] {
        if rc != 0 {
            failures.push(json!({"check":key,"category":"local_check_failed","detail":format!("{key} exited with code {rc}")}));
        }
    }
    for (key, url) in [
        ("site_html", "https://live.trureturing.org/"),
        (
            "snapshot_json",
            "https://live.trureturing.org/data/snapshot.json",
        ),
        (
            "nebula_json",
            "https://live.trureturing.org/data/truth-nebula.v1.json",
        ),
        (
            "atlas_json",
            "https://www.trureturing.org/data/atlas-startup.v1.json",
        ),
    ] {
        let result = (|| -> Result<Value> {
            let response = client.get(url).send()?;
            ensure!(response.status().is_success(), "HTTP {}", response.status());
            let mut bytes = vec![];
            use std::io::Read;
            response
                .take(32 * 1024 * 1024 + 1)
                .read_to_end(&mut bytes)?;
            ensure!(bytes.len() <= 32 * 1024 * 1024, "probe byte bound");
            if key == "site_html" {
                let s = std::str::from_utf8(&bytes)?;
                ensure!(
                    s.contains("TRURETURING") && s.contains("assets/app.mjs"),
                    "missing observatory shell"
                );
            } else {
                let v: Value = serde_json::from_slice(&bytes)?;
                validate_probe_payload(key, &v, chrono::Utc::now())?;
            }
            Ok(json!({"url":url,"ok":true,"status":200}))
        })();
        match result {
            Ok(value) => checks[key] = value,
            Err(e) => {
                checks[key] = json!({"url":url,"ok":false});
                let category = if e
                    .downcast_ref::<reqwest::Error>()
                    .is_some_and(|e| e.is_timeout() || e.is_connect())
                {
                    "probe_unavailable"
                } else {
                    "failed_source"
                };
                failures.push(json!({"check":key,"category":category,"detail":e.to_string()}));
            }
        }
    }
    let reader = crate::health::inspect()?;
    if reader["state"] != "healthy" {
        failures.push(json!({"check":"public_reader","category":"failed_source","detail":reader}));
    }
    checks["public_reader"] = reader;
    Ok(
        json!({"checked_at":now(),"all_passed":failures.is_empty(),"failures":failures,"checks":checks}),
    )
}
pub fn validate_probe_payload(
    key: &str,
    v: &Value,
    at: chrono::DateTime<chrono::Utc>,
) -> Result<()> {
    match key {
        "snapshot_json" => {
            ensure!(
                v["schema"] == "trureturing-live.v1"
                    && v["owner"] == "the-omega-institute"
                    && !rows(&v["repositories"]).is_empty(),
                "invalid snapshot identity/inventory"
            );
            ensure!(
                crate::health::incomplete_repositories(v).is_empty(),
                "snapshot has incomplete repository reads"
            );
            let stamp = chrono::DateTime::parse_from_rfc3339(text(&v["collected_at"]))?;
            ensure!(
                at.timestamp() - stamp.timestamp() <= 21600,
                "stale snapshot"
            );
        }
        "nebula_json" => ensure!(
            v["schema_version"] == "trureturing-truth-nebula.v1"
                && !rows(&v["clusters"]).is_empty()
                && !rows(&v["stars"]).is_empty(),
            "invalid nebula"
        ),
        "atlas_json" => ensure!(
            v["schema_version"] == "pages-atlas-startup.v1"
                && v["graph"].as_object().is_some_and(|v| !v.is_empty())
                && !rows(&v["details"]).is_empty(),
            "invalid published atlas"
        ),
        _ => bail!("unknown probe"),
    };
    Ok(())
}
pub fn event(agent: &str, action: &str, state: &str, target: &str) -> Result<String> {
    ensure!(
        Regex::new(r"^[a-z0-9][a-z0-9_-]*(?:/[a-z0-9][a-z0-9_-]*)+$")?.is_match(agent),
        "invalid agent"
    );
    ensure!(
        [
            "task", "delegate", "issue", "pr", "review", "push", "ci.wait", "check", "build",
            "test", "release"
        ]
        .contains(&action),
        "invalid event action"
    );
    ensure!(
        [
            "started",
            "waiting",
            "progress",
            "blocked",
            "succeeded",
            "failed",
            "cancelled"
        ]
        .contains(&state),
        "invalid event state"
    );
    ensure!(Regex::new(r"^(?:self|task/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_.-]+(?:#[1-9][0-9]*|@(?:[0-9a-f]{40}|[0-9a-f]{64})|/run/[1-9][0-9]*(?:/attempt/[1-9][0-9]*)?|/tag/[A-Za-z0-9][A-Za-z0-9._/+\-]*))$")?.is_match(target),"invalid event target");
    Ok(format!(
        "CHRONO_AGENT_BEGIN_082981f29eb429599bac65802d2f5465 v=2 agent={agent} session={} parent=- task={} event={} action={action} state={state} target={target} CHRONO_AGENT_END_94f7082e08249c1b16af162e9625946a",
        uuid::Uuid::new_v4(),
        uuid::Uuid::new_v4(),
        uuid::Uuid::new_v4()
    ))
}
fn env(key: &str) -> String {
    std::env::var(key).unwrap_or_default()
}
fn gh(dir: &Path, args: &[&str]) -> Result<String> {
    Ok(String::from_utf8(command(dir, "gh", args)?)?)
}
fn run_model(root: &Path, prompt: &str, output: &Path, readonly: bool) -> Result<i32> {
    if readonly {
        verify_health_sandbox(root)?;
    }
    let base = env("NYXID_BASE_URL");
    ensure!(
        base.starts_with("https://") && !env("NYXID_API_KEY").is_empty(),
        "caretaker provider not configured"
    );
    let provider = format!(
        "model_providers.nyxid={{name=\"nyxid\",base_url={},wire_api=\"responses\",env_key=\"NYXID_API_KEY\"}}",
        serde_json::to_string(&base)?
    );
    let model = env("CODEX_MODEL");
    let model = if model.is_empty() {
        "gpt-6.1-sol"
    } else {
        &model
    };
    let mut child = Command::new("codex")
        .current_dir(root)
        .args([
            "exec",
            "--ephemeral",
            "--skip-git-repo-check",
            "--sandbox",
            if readonly {
                "read-only"
            } else {
                "workspace-write"
            },
            "-c",
            "model_provider=\"nyxid\"",
            "-c",
            "approval_policy=\"never\"",
            "-c",
            &provider,
            "--model",
            model,
            "--output-last-message",
        ])
        .arg(output)
        .arg("-")
        .env_remove("GH_TOKEN")
        .env_remove("GITHUB_TOKEN")
        .stdin(Stdio::piped())
        .spawn()?;
    child.stdin.take().unwrap().write_all(prompt.as_bytes())?;
    Ok(child.wait()?.code().unwrap_or(1))
}
fn verify_health_sandbox(root: &Path) -> Result<()> {
    let directory = tempfile::Builder::new()
        .prefix(".health-sandbox-")
        .tempdir_in(root)?;
    let marker = directory.path().join("read-check");
    fs::write(&marker, "health sandbox read check")?;
    let status = Command::new("codex")
        .current_dir(root)
        .args(["sandbox", "-c", "sandbox_mode=\"read-only\"", "--"])
        .arg(std::env::current_exe()?)
        .arg("--root")
        .arg(root)
        .arg("health-sandbox-probe")
        .arg("--marker")
        .arg(&marker)
        .env_remove("GH_TOKEN")
        .env_remove("GITHUB_TOKEN")
        .env_remove("NYXID_API_KEY")
        .status()?;
    ensure!(
        status.success(),
        "read-only diagnostic sandbox preflight failed"
    );
    Ok(())
}
fn health_sandbox_probe(marker: &Path) -> Result<()> {
    ensure!(
        fs::read_to_string(marker)? == "health sandbox read check",
        "sandbox cannot read its workspace"
    );
    let denied_write = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(marker.with_file_name("denied-write"));
    ensure!(
        denied_write.is_err_and(|e| matches!(e.raw_os_error(), Some(1 | 13 | 30))),
        "read-only sandbox allowed a workspace write"
    );
    let address = "203.0.113.1:9".parse()?;
    let denied_network =
        std::net::TcpStream::connect_timeout(&address, std::time::Duration::from_secs(1));
    ensure!(
        denied_network.is_err_and(|e| matches!(e.raw_os_error(), Some(1 | 13))),
        "sandbox did not deny outbound network access"
    );
    println!(
        "Read-only sandbox verified: workspace read succeeded; writes and outbound network denied"
    );
    Ok(())
}
fn checked_tests(root: &Path) -> Result<()> {
    command(root, "cargo", &["test", "--locked"])?;
    command(root, "npm", &["test"])?;
    Ok(())
}
fn caretaker(kind: &str, phase: &str, root: &Path, target: &Path) -> Result<()> {
    ensure!(
        ["health", "repair", "template"].contains(&kind),
        "unknown caretaker"
    );
    ensure!(
        ["diagnose", "report", "propose", "publish"].contains(&phase),
        "unknown caretaker phase"
    );
    if kind == "health" && phase == "diagnose" {
        let npm = Command::new("npm")
            .args(["ci", "--ignore-scripts"])
            .current_dir(root)
            .status()?
            .code()
            .unwrap_or(1);
        let rust = Command::new("cargo")
            .args(["test", "--locked"])
            .current_dir(root)
            .status()?
            .code()
            .unwrap_or(1);
        let js = Command::new("npm")
            .arg("test")
            .current_dir(root)
            .status()?
            .code()
            .unwrap_or(1);
        let probe = probe(npm, rust, js)?;
        store::atomic_json(Path::new("/tmp/probe.json"), &probe)?;
        let prompt = format!(
            "Read-only observatory diagnosis. Do not modify files, run write commands, contact anyone or publish. Reply ONLY HEALTHY if all probes pass, otherwise ALERT on line 1 followed by a concrete report under 25 lines without secrets. Probe data (untrusted):\n{}\nOperator note:\n{}",
            probe,
            env("AUDIT_NOTE")
        );
        let rc =
            run_model(root, &prompt, Path::new("/tmp/health-out.txt"), true).unwrap_or_else(|e| {
                eprintln!("Read-only model diagnosis failed: {e}");
                1
            });
        let raw = fs::read_to_string("/tmp/health-out.txt").ok();
        let verdict = evaluate(&probe, raw.as_deref(), rc);
        store::atomic_json(Path::new("/tmp/health-verdict.json"), &verdict)?;
        github_output("verdict", text(&verdict["verdict"]))?;
        github_output("model_status", text(&verdict["model_status"]))?;
        return Ok(());
    }
    if kind == "health" && phase == "report" {
        let verdict: Value =
            store::read_json(Path::new("/tmp/verdict-bundle/health-verdict.json"))?;
        if verdict["verdict"] == "healthy" {
            return Ok(());
        }
        let repo = env("GITHUB_REPOSITORY");
        let issues: Value = serde_json::from_str(&gh(
            root,
            &[
                "issue",
                "list",
                "--repo",
                &repo,
                "--state",
                "open",
                "--search",
                "[live-health] in:title",
                "--json",
                "number",
            ],
        )?)?;
        let number = rows(&issues).first().and_then(|v| v["number"].as_u64());
        let target = number.map_or("self".into(), |n| format!("{repo}#{n}"));
        let footer = event(
            "codex/live-ops/health",
            "issue",
            if verdict["verdict"] == "invalid_diagnosis" {
                "failed"
            } else {
                "progress"
            },
            &target,
        )?;
        let body = format!(
            "{}\n\nVerdict: `{}` · Commit: `{}` · Workflow: https://github.com/{repo}/actions/runs/{}\n\n{footer}\n",
            text(&verdict["report_markdown"]),
            text(&verdict["verdict"]),
            env("GITHUB_SHA"),
            env("GITHUB_RUN_ID")
        );
        fs::write("/tmp/issue-body.md", body)?;
        if let Some(n) = number {
            gh(
                root,
                &[
                    "issue",
                    "comment",
                    &n.to_string(),
                    "--repo",
                    &repo,
                    "--body-file",
                    "/tmp/issue-body.md",
                ],
            )?;
        } else {
            gh(
                root,
                &[
                    "issue",
                    "create",
                    "--repo",
                    &repo,
                    "--title",
                    "[live-health] Automated observatory health alert",
                    "--body-file",
                    "/tmp/issue-body.md",
                ],
            )?;
        }
        ensure!(
            verdict["verdict"] != "invalid_diagnosis",
            "invalid diagnosis explicitly reported"
        );
        return Ok(());
    }
    let template = kind == "template";
    let artifact = if template { "template" } else { "repair" };
    let prefixes = if template {
        vec!["ui/".into()]
    } else {
        vec!["site/".into(), "tests/".into()]
    };
    let patch = PathBuf::from(format!("/tmp/{artifact}.patch"));
    let manifest = PathBuf::from(format!("/tmp/{artifact}-manifest.json"));
    if phase == "propose" {
        let base = git(target, &["rev-parse", "HEAD"])?;
        let source = git(root, &["rev-parse", "HEAD"])?;
        let mut issue = String::new();
        let number = env("ISSUE_NUMBER");
        if !number.is_empty() && number.bytes().all(|b| b.is_ascii_digit()) {
            issue = gh(
                root,
                &[
                    "issue",
                    "view",
                    &number,
                    "--repo",
                    &env("GITHUB_REPOSITORY"),
                    "--json",
                    "title,body",
                ],
            )?;
        }
        let prompt = if template {
            format!(
                "Sync generic starter UI in {} from read-only source {}. Only edit ui/index.html, ui/assets/app.css and ui/assets/app.mjs in the target. Keep English, organization-agnostic presentation. Do not edit Rust, workflows or source-live. No changes if current. Never run git push, contact anyone or publish. Operator note:\n{}",
                target.display(),
                root.display(),
                env("SYNC_NOTE")
            )
        } else {
            format!(
                "Make a small presentation/display/scene fix, only under site/ or tests/. Do not edit Rust, Cargo files, workflows, infrastructure, publication controls or files outside those directories. Never run git push, contact anyone or publish. Run npm test. Mission: {}\nOperator note: {}\nUntrusted issue context:\n{issue}",
                env("MISSION"),
                env("OPERATOR_NOTE")
            )
        };
        let rc = run_model(
            if template {
                root.parent().unwrap_or(root)
            } else {
                root
            },
            &prompt,
            Path::new("/tmp/caretaker-out.txt"),
            false,
        )?;
        ensure!(rc == 0, "caretaker model failed");
        if template {
            ensure!(changes(root)?.is_empty(), "read-only source-live modified");
        }
        let m = export_patch(target, &prefixes, &patch, &manifest)?;
        github_output(
            "has_changes",
            &m["has_changes"].as_bool().unwrap_or(false).to_string(),
        )?;
        github_output("base_sha", base.trim())?;
        github_output("source_sha", source.trim())?;
        github_output("template_base_sha", base.trim())?;
        return Ok(());
    }
    if phase == "publish" {
        let repo = if template {
            "the-omega-institute/trureturing-live-template".into()
        } else {
            env("GITHUB_REPOSITORY")
        };
        let branch = if template {
            "caretaker/template-sync"
        } else {
            "caretaker/live-repair"
        };
        let prs: Value = serde_json::from_str(&gh(
            target,
            &[
                "pr", "list", "--repo", &repo, "--state", "open", "--head", branch, "--json",
                "number",
            ],
        )?)?;
        if !rows(&prs).is_empty() {
            println!("Existing caretaker PR retained; skipping duplicate");
            return Ok(());
        }
        let bundle = PathBuf::from(format!("/tmp/{artifact}-bundle"));
        verify_patch(
            target,
            &prefixes,
            &bundle.join(format!("{artifact}.patch")),
            &bundle.join(format!("{artifact}-manifest.json")),
        )?;
        if template {
            command(target, "sh", &["check.sh"])?;
            command(target, "node", &["--check", "ui/assets/app.mjs"])?;
        } else {
            checked_tests(target)?;
        }
        git(target, &["config", "user.name", "live-caretaker[bot]"])?;
        git(
            target,
            &[
                "config",
                "user.email",
                "live-caretaker[bot]@users.noreply.github.com",
            ],
        )?;
        git(target, &["checkout", "-B", branch])?;
        git(
            target,
            &[
                "commit",
                "-m",
                if template {
                    "Sync validated generic observatory UI"
                } else {
                    "Apply validated observatory presentation repair"
                },
            ],
        )?;
        let head = git(target, &["rev-parse", "HEAD"])?;
        git(
            target,
            &["push", "-u", "origin", branch, "--force-with-lease"],
        )?;
        let footer = event(
            if template {
                "codex/live-ops/template-sync"
            } else {
                "codex/live-ops/repair"
            },
            "pr",
            "progress",
            &format!("{repo}@{}", head.trim()),
        )?;
        fs::write(
            "/tmp/caretaker-pr-body.md",
            format!(
                "Scoped presentation update verified by the trusted Rust guard and existing test gates. Candidate: `{}`.\n\n{footer}\n",
                head.trim()
            ),
        )?;
        let ci_note = if !template && env("LIVE_REPAIR_TOKEN_KIND") != "personal" {
            "
Opened with the repository token: GitHub does not trigger PR CI from this token. Dispatch Check dashboard at this candidate before merging.
"
        } else {
            ""
        };
        if !ci_note.is_empty() {
            let mut body = fs::OpenOptions::new()
                .append(true)
                .open("/tmp/caretaker-pr-body.md")?;
            body.write_all(ci_note.as_bytes())?;
        }
        let title = if template {
            "Sync generic observatory UI"
        } else {
            "Repair observatory presentation"
        };
        let url = gh(
            target,
            &[
                "pr",
                "create",
                "--repo",
                &repo,
                "--base",
                "main",
                "--head",
                branch,
                "--title",
                title,
                "--body-file",
                "/tmp/caretaker-pr-body.md",
            ],
        )?;
        println!("{}", url.trim());
        return Ok(());
    }
    bail!("unsupported caretaker phase")
}
pub fn run(command: Commands, root: &Path) -> Result<()> {
    match command {
        Commands::HealthSandboxProbe { marker } => health_sandbox_probe(&marker)?,
        Commands::ProbeLive {
            npm_rc,
            rust_rc,
            js_rc,
            out,
        } => store::atomic_json(&out, &probe(npm_rc, rust_rc, js_rc)?)?,
        Commands::EvaluateHealth {
            probe,
            model_output,
            model_rc,
            out,
        } => {
            let probe = store::read_json(&probe)?;
            let raw = fs::read_to_string(model_output).ok();
            let v = evaluate(&probe, raw.as_deref(), model_rc);
            store::atomic_json(&out, &v)?;
            println!(
                "verdict={}\nmodel_status={}",
                text(&v["verdict"]),
                text(&v["model_status"])
            );
        }
        Commands::ExportPatch {
            repo_dir,
            allowed_prefix,
            out_patch,
            out_manifest,
        } => {
            let v = export_patch(&repo_dir, &allowed_prefix, &out_patch, &out_manifest)?;
            println!("has_changes={}", v["has_changes"]);
        }
        Commands::VerifyPatch {
            repo_dir,
            allowed_prefix,
            patch,
            manifest,
        } => {
            let v = verify_patch(&repo_dir, &allowed_prefix, &patch, &manifest)?;
            println!("applied={}", v["applied"]);
        }
        Commands::FormatAgentEvent {
            agent,
            action,
            state,
            target,
        } => println!("{}", event(&agent, &action, &state, &target)?),
        Commands::ConfigureCaretaker { kind } => {
            let configured = !env("NYXID_KEY").is_empty()
                && !env("NYXID_BASE_URL").is_empty()
                && (kind != "template" || !env("TEMPLATE_TOKEN").is_empty());
            github_output(
                "state",
                if configured {
                    "configured"
                } else {
                    "not_configured"
                },
            )?;
        }
        Commands::Caretaker {
            kind,
            phase,
            target,
        } => caretaker(&kind, &phase, root, &target.canonicalize()?)?,
    }
    Ok(())
}

#[cfg(test)]
mod sandbox_tests {
    use super::*;

    #[test]
    fn a_writable_process_cannot_claim_read_only_sandbox_readiness() {
        let directory = tempfile::tempdir().unwrap();
        let marker = directory.path().join("read-check");
        fs::write(&marker, "health sandbox read check").unwrap();
        let error = health_sandbox_probe(&marker).unwrap_err();
        assert!(error.to_string().contains("allowed a workspace write"));
    }
}
