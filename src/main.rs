use anyhow::Result;
use clap::{Parser, Subcommand};
use live_harness::{
    publication::{Api, GithubApi, recent_successes},
    store,
};
use serde_json::{Value, json};
use std::path::PathBuf;
use trureturing_live::{collect, guard, live, nebula, rows};
#[derive(Parser)]
#[command(
    version,
    about = "Rust observatory orchestration, source projection and publication controls"
)]
struct Cli {
    #[arg(long, default_value = ".", global = true)]
    root: PathBuf,
    #[command(subcommand)]
    command: Command,
}
#[derive(Subcommand)]
enum Command {
    ReaderHealth {
        #[arg(long)]
        output: PathBuf,
    },
    Collect {
        #[arg(long)]
        config: Option<PathBuf>,
        #[arg(long)]
        output: Option<PathBuf>,
    },
    Live {
        #[arg(long, default_value_t = 55.)]
        minutes: f64,
        #[arg(long)]
        once: bool,
        #[arg(long)]
        output: Option<PathBuf>,
    },
    SyncTruthNebula {
        #[arg(long)]
        output: Option<PathBuf>,
    },
    ProjectAtlas {
        #[arg(long)]
        input: PathBuf,
        #[arg(long)]
        output: PathBuf,
    },
    PagesRateGate {
        #[arg(long, default_value = "the-omega-institute/trureturing-live")]
        repo: String,
        #[arg(long, default_value = "pages.yml")]
        workflow: String,
        #[arg(long, default_value_t = 10)]
        max_per_hour: usize,
        #[arg(long)]
        force: bool,
    },
    #[command(flatten)]
    Guard(guard::Commands),
}
fn run() -> Result<()> {
    let cli = Cli::parse();
    let root = cli.root.canonicalize()?;
    match cli.command {
        Command::ReaderHealth { output } => trureturing_live::health::run(&output)?,
        Command::Collect { config, output } => {
            let config: Value = store::read_json(&config.unwrap_or(root.join("config.json")))?;
            let api = GithubApi::new(trureturing_live::token(), 75, None)?;
            let mut snapshot = collect::collect(&api, &config)?;
            snapshot["requests_used"] = json!(api.requests());
            snapshot["publications"] = api
                .public_bytes(
                    "https://www.trureturing.org/assets/publication-index.json",
                    16 * 1024 * 1024,
                )
                .ok()
                .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
                .map(|v| v["publications"].clone())
                .filter(Value::is_array)
                .unwrap_or(json!([]));
            snapshot["editorial"] = store::read_json(&root.join("editorial.json"))?;
            store::atomic_json(
                &output.unwrap_or(root.join("site/data/snapshot.json")),
                &snapshot,
            )?;
            println!(
                "Collected {} public repositories",
                rows(&snapshot["repositories"]).len()
            );
        }
        Command::Live {
            minutes,
            once,
            output,
        } => live::run(&root, minutes, once, output.as_deref())?,
        Command::SyncTruthNebula { output } => {
            nebula::sync(&output.unwrap_or(root.join("site/data")))?
        }
        Command::ProjectAtlas { input, output } => {
            let input: Value = store::read_json(&input)?;
            let (n, d, f) = nebula::build(&input["manifest"], &input["layout"], &input["graph"])?;
            store::atomic_json(&output, &json!({"nebula":n,"details":d,"full":f}))?;
        }
        Command::PagesRateGate {
            repo,
            workflow,
            max_per_hour,
            force,
        } => {
            let api = GithubApi::new(trureturing_live::token(), 5, None)?;
            let recent = api
                .get(
                    &format!("/repos/{repo}/actions/workflows/{workflow}/runs"),
                    &[("status", "completed".into()), ("per_page", "40".into())],
                )
                .map(|r| {
                    recent_successes(
                        rows(&r.value["workflow_runs"]),
                        chrono::Utc::now(),
                        std::env::var("GITHUB_RUN_ID")
                            .ok()
                            .and_then(|v| v.parse().ok()),
                    )
                });
            let count = match recent {
                Ok(n) => n,
                Err(e) => {
                    eprintln!(
                        "Pages rate check unavailable; retaining existing fail-open policy: {e}"
                    );
                    0
                }
            };
            let allow = force
                || std::env::var("FORCE_DEPLOY").is_ok_and(|v| v == "true")
                || count < max_per_hour;
            guard::github_output("allow_deploy", &allow.to_string())?;
            guard::github_output("recent_count", &count.to_string())?;
            println!(
                "Pages gate: {allow}; {count}/{max_per_hour} successful deploys in the last hour"
            );
        }
        Command::Guard(command) => guard::run(command, &root)?,
    }
    Ok(())
}
fn main() {
    if let Err(e) = run() {
        eprintln!("{e:#}");
        std::process::exit(1);
    }
}
