use anyhow::Result;
use clap::{Parser, Subcommand};
use live_harness::{
    publication::{Api, GithubApi},
    store,
};
use serde_json::{Value, json};
use std::path::PathBuf;
use trureturing_live::{collect, guard, lean4human, live, nebula, rows};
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
    QueueDisplayRepair {
        #[arg(long)]
        evidence: PathBuf,
    },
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
    SyncLean4human {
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
        #[arg(long, default_value_t = 10)]
        max_per_hour: usize,
    },
    #[command(flatten)]
    Guard(guard::Commands),
}
fn run() -> Result<()> {
    let cli = Cli::parse();
    let root = cli.root.canonicalize()?;
    match cli.command {
        Command::QueueDisplayRepair { evidence } => trureturing_live::maintenance::run(&evidence)?,
        Command::ReaderHealth { output } => trureturing_live::health::run(&output)?,
        Command::Collect { config, output } => {
            let config: Value = store::read_json(&config.unwrap_or(root.join("config.json")))?;
            let token = trureturing_live::token();
            let discovery = GithubApi::new(token.clone(), 5, None)?;
            let plan = collect::CollectionPlan::prepare(&discovery, &config)?;
            let budget = plan.request_budget();
            let api = GithubApi::new(token, budget, None)?;
            let mut snapshot = plan.collect(&api)?;
            snapshot["requests_used"] = json!(discovery.requests() + api.requests());
            snapshot["request_budget"] = json!(discovery.requests() + budget);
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
        Command::SyncLean4human { output } => {
            lean4human::sync(&output.unwrap_or(root.join("site/data")))?
        }
        Command::ProjectAtlas { input, output } => {
            let input: Value = store::read_json(&input)?;
            let (n, d, f) = nebula::build(&input["manifest"], &input["layout"], &input["graph"])?;
            store::atomic_json(&output, &json!({"nebula":n,"details":d,"full":f}))?;
        }
        Command::PagesRateGate { repo, max_per_hour } => {
            anyhow::ensure!(
                repo == trureturing_live::maintenance::REPO,
                "foreign Pages target"
            );
            anyhow::ensure!(
                (1..=10).contains(&max_per_hour),
                "Pages admission limit must be between one and ten"
            );
            let api = GithubApi::new(trureturing_live::token(), 5, None)?;
            let inventory = api.get(
                &format!("/repos/{repo}/deployments"),
                &[
                    ("environment", "github-pages".into()),
                    ("per_page", "100".into()),
                ],
            )?;
            let count = trureturing_live::publication::recent_creations(
                &inventory.value,
                chrono::Utc::now(),
            )?;
            let allow = count < max_per_hour;
            guard::github_output("allow_deploy", &allow.to_string())?;
            guard::github_output("recent_count", &count.to_string())?;
            println!(
                "Pages gate: {allow}; {count}/{max_per_hour} deployment creations in the last hour"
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
