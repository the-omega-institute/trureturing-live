//! Deployment-specific public inventory and source-linked presentation records.
use crate::{now, rows, text};
use anyhow::{Result, bail, ensure};
use live_harness::publication::Api;
use regex::Regex;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::LazyLock,
};
static REFERENCE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"https://github\.com/([\w.-]+/[\w.-]+)/(issues|pull)/(\d+)(?:#[\w-]+)?|(?:^|[^\w/])([\w.-]+/[\w.-]+)#(\d+)").unwrap()
});
static SESSION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:\*\*)?(?:Session|会话)(?:\*\*)?\s*[:：·]\s*(?:\*\*)?\s*`?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})").unwrap()
});
pub fn truncate(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
pub fn session(body: &str) -> Option<String> {
    SESSION.captures(body).map(|c| c[1].to_owned())
}
pub fn references(body: &str, owner: &str) -> Vec<Value> {
    let mut found = Vec::new();
    for c in REFERENCE.captures_iter(body) {
        let repo = c.get(1).or(c.get(4)).unwrap().as_str();
        if !repo
            .split('/')
            .next()
            .unwrap_or("")
            .eq_ignore_ascii_case(owner)
        {
            continue;
        }
        let number = c
            .get(3)
            .or(c.get(5))
            .unwrap()
            .as_str()
            .parse::<u64>()
            .unwrap_or(0);
        let route = c.get(2).map_or("issues", |v| v.as_str());
        let record = json!({"repository":repo,"number":number,"url":format!("https://github.com/{repo}/{route}/{number}")});
        if let Some(i) = found
            .iter()
            .position(|r: &Value| r["repository"] == repo && r["number"] == number)
        {
            found[i] = record;
        } else {
            found.push(record);
        }
    }
    found.truncate(30);
    found
}
pub fn task_record(v: &Value, repo: &str, kind: &str, owner: &str) -> Value {
    let body = truncate(text(&v["body"]), 100000);
    let id = session(&body);
    json!({"id":format!("{repo}#{}",v["number"]),"repository":repo,"number":v["number"],"kind":kind,"title":truncate(text(&v["title"]),500),"state":v["state"],"url":v["html_url"],"created_at":v["created_at"],"updated_at":v["updated_at"],"draft":v["draft"].as_bool().unwrap_or(false),"author":v["user"]["login"],"assignees":rows(&v["assignees"]).iter().map(|r|r["login"].clone()).collect::<Vec<_>>(),"labels":rows(&v["labels"]).iter().map(|r|r["name"].clone()).collect::<Vec<_>>(),"head_sha":v["head"]["sha"],"references":references(&body,owner),"declared_session":id,"session_source_url":if id.is_some(){v["html_url"].clone()}else{Value::Null},"comments":v["comments"].as_u64().unwrap_or(0)})
}
pub fn run_record(v: &Value, repo: &str) -> Value {
    json!({"id":v["id"],"repository":repo,"name":v["name"].as_str().unwrap_or("Workflow"),"title":v["display_title"].as_str().or(v["name"].as_str()).unwrap_or("Workflow"),"status":v["status"],"conclusion":v["conclusion"],"event":v["event"],"branch":v["head_branch"],"head_sha":v["head_sha"],"url":v["html_url"],"actor":v["actor"]["login"],"attempt":v["run_attempt"].as_u64().unwrap_or(1),"created_at":v["created_at"],"updated_at":v["updated_at"],"started_at":v["run_started_at"],"pull_requests":rows(&v["pull_requests"]).iter().map(|r|r["number"].clone()).collect::<Vec<_>>()})
}
fn query(pairs: &[(&str, &str)]) -> Vec<(&'static str, String)> {
    pairs
        .iter()
        .map(|(k, v)| {
            let key = match *k {
                "per_page" => "per_page",
                "status" => "status",
                "state" => "state",
                "sort" => "sort",
                "direction" => "direction",
                "page" => "page",
                "type" => "type",
                _ => unreachable!(),
            };
            (key, (*v).into())
        })
        .collect()
}
pub fn collect_repository(
    api: &impl Api,
    owner: &str,
    spec: &Value,
    metadata: Option<&Value>,
) -> Value {
    let name = text(&spec["name"]);
    let repo = format!("{owner}/{name}");
    let base = format!("/repos/{repo}");
    let mut result = spec.clone();
    for (k,v) in json!({"full_name":repo,"url":format!("https://github.com/{repo}"),"observed_at":now(),"available":false,"runs":[],"tasks":[],"coverage":{},"errors":[]}).as_object().unwrap(){result[k]=v.clone();}
    let meta = match metadata
        .cloned()
        .map(Ok)
        .unwrap_or_else(|| api.get(&base, &[]).map(|r| r.value))
    {
        Ok(v) => v,
        Err(e) => {
            result["errors"]
                .as_array_mut()
                .unwrap()
                .push(json!(e.to_string()));
            return result;
        }
    };
    if meta["private"].as_bool().unwrap_or(false)
        || meta["visibility"].as_str().unwrap_or("public") != "public"
    {
        result["errors"] = json!(["not a public repository; excluded"]);
        return result;
    }
    result["available"] = json!(true);
    for field in ["default_branch", "archived"] {
        result[field] = meta[field].clone();
    }
    result["open_items_count"] = meta["open_issues_count"].clone();
    let mut runs = BTreeMap::new();
    let mut statuses = vec!["", "in_progress"];
    if ["trureturing", "trureturing-books"].contains(&name) {
        statuses.extend(["queued", "waiting"]);
    }
    for status in statuses {
        let key = if status.is_empty() {
            "recent_runs".into()
        } else {
            format!("runs_{status}")
        };
        let mut q = query(&[("per_page", if status.is_empty() { "50" } else { "100" })]);
        if !status.is_empty() {
            q.push(("status", status.into()));
        }
        match api.get(&format!("{base}/actions/runs"), &q) {
            Ok(r) => {
                for v in rows(&r.value["workflow_runs"]) {
                    runs.insert(v["id"].as_u64().unwrap_or(0), run_record(v, &repo));
                }
                result["coverage"][&key] = json!({"returned":rows(&r.value["workflow_runs"]).len(),"total":r.value["total_count"],"truncated":r.next});
            }
            Err(e) => {
                result["errors"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!(format!("{key}: {e}")));
                result["coverage"][&key] = json!({"unavailable":true});
            }
        }
    }
    let mut runs: Vec<_> = runs.into_values().collect();
    runs.sort_by(|a, b| text(&b["updated_at"]).cmp(text(&a["updated_at"])));
    result["runs"] = json!(runs);
    let mut tasks = vec![];
    for (endpoint, kind, limit) in [("issues", "issue", "60"), ("pulls", "pull", "30")] {
        if kind == "pull" && meta["open_issues_count"] == 0 {
            result["coverage"][endpoint] = json!({"returned":0,"scope":"public inventory reports zero open issues and pull requests"});
            continue;
        }
        match api.get(
            &format!("{base}/{endpoint}"),
            &query(&[
                ("state", if kind == "issue" { "all" } else { "open" }),
                ("sort", "updated"),
                ("direction", "desc"),
                ("per_page", limit),
            ]),
        ) {
            Ok(r) => {
                let records: Vec<_> = rows(&r.value)
                    .iter()
                    .filter(|v| kind == "pull" || v.get("pull_request").is_none())
                    .map(|v| task_record(v, &repo, kind, owner))
                    .collect();
                result["coverage"][endpoint] = json!({"returned":records.len(),"truncated":r.next,"scope":if kind=="issue"{"recently updated"}else{"open pull requests"}});
                tasks.extend(records);
            }
            Err(e) => {
                result["errors"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!(format!("{endpoint}: {e}")));
                result["coverage"][endpoint] = json!({"unavailable":true});
            }
        }
    }
    let comment_limit = match name {
        "trureturing-requests" => 4,
        "trureturing" => 2,
        _ => 0,
    };
    let mut indices: Vec<_> = (0..tasks.len())
        .filter(|i| tasks[*i]["kind"] == "issue" && tasks[*i]["comments"].as_u64().unwrap_or(0) > 0)
        .collect();
    indices.sort_by(|a, b| text(&tasks[*b]["updated_at"]).cmp(text(&tasks[*a]["updated_at"])));
    for i in indices.into_iter().take(comment_limit) {
        let task = &mut tasks[i];
        let q = vec![
            ("per_page", "100".into()),
            (
                "page",
                task["comments"]
                    .as_u64()
                    .unwrap_or(0)
                    .div_ceil(100)
                    .max(1)
                    .to_string(),
            ),
        ];
        match api.get(&format!("{base}/issues/{}/comments", task["number"]), &q) {
            Ok(r) => {
                let records = rows(&r.value);
                for v in records.iter().skip(records.len().saturating_sub(10)) {
                    let body = truncate(text(&v["body"]), 100000);
                    for mut reference in references(&body, owner) {
                        if !rows(&task["references"]).iter().any(|k| {
                            k["repository"] == reference["repository"]
                                && k["number"] == reference["number"]
                        }) {
                            reference["evidence_url"] = v["html_url"].clone();
                            task["references"].as_array_mut().unwrap().push(reference);
                        }
                    }
                    if let Some(id) = session(&body) {
                        task["declared_session"] = json!(id);
                        task["session_source_url"] = v["html_url"].clone();
                    }
                }
                task["comments_observed"] = json!(records.len().min(10));
            }
            Err(e) => result["errors"]
                .as_array_mut()
                .unwrap()
                .push(json!(format!("issue #{} comments: {e}", task["number"]))),
        }
    }
    result["tasks"] = json!(tasks);
    result["observed_at"] = json!(now());
    result
}
pub fn discover(api: &impl Api, config: &Value) -> Result<(Vec<Value>, BTreeMap<String, Value>)> {
    let owner = text(&config["owner"]);
    let policy = &config["discovery"];
    let mut meta: BTreeMap<String, Value> = BTreeMap::new();
    let mut complete = false;
    for page in 1..=5 {
        let r = api.get(
            &format!("/orgs/{owner}/repos"),
            &[
                ("type", "public".into()),
                ("per_page", "100".into()),
                ("page", page.to_string()),
            ],
        )?;
        for row in rows(&r.value) {
            let name = text(&row["name"]);
            if !row["private"].as_bool().unwrap_or(false)
                && row["visibility"].as_str().unwrap_or("public") == "public"
                && (rows(&policy["prefixes"])
                    .iter()
                    .any(|p| name.starts_with(text(p)))
                    || rows(&policy["include"]).iter().any(|p| text(p) == name))
            {
                meta.insert(name.into(), row.clone());
            }
        }
        if !r.next {
            complete = true;
            break;
        }
    }
    ensure!(
        complete,
        "public repository discovery exceeded bound; retain publication"
    );
    ensure!(!meta.is_empty(), "no related public repositories");
    let mut names: Vec<_> = meta.keys().collect();
    names.sort_by_key(|n| {
        (
            match n.as_str() {
                "trureturing" => 0,
                "trureturing-books" => 1,
                _ => 2,
            },
            n.as_str(),
        )
    });
    let specs=names.into_iter().map(|name|rows(&config["repositories"]).iter().find(|s|s["name"]==name.as_str()).cloned().unwrap_or_else(||json!({"name":name,"label":name.trim_start_matches("trureturing-").replace('-'," "),"short":"REPOSITORY","description":meta[name]["description"].as_str().unwrap_or("Public workflows, research and deliveries")}))).collect();
    Ok((specs, meta))
}
pub struct CollectionPlan {
    config: Value,
    specs: Vec<Value>,
    metadata: BTreeMap<String, Value>,
}
impl CollectionPlan {
    pub fn prepare(api: &impl Api, config: &Value) -> Result<Self> {
        let owner = text(&config["owner"]);
        ensure!(
            Regex::new(r"^[\w-]+$")?.is_match(owner),
            "invalid repository owner"
        );
        let (specs, meta) = if config["discovery"].is_object() {
            discover(api, config)?
        } else {
            (rows(&config["repositories"]).to_vec(), BTreeMap::new())
        };
        let name_pattern = Regex::new(r"^[\w.-]+$")?;
        ensure!(
            specs.len() <= 500,
            "public repository inventory exceeds bound"
        );
        for spec in &specs {
            ensure!(
                name_pattern.is_match(text(&spec["name"])),
                "invalid repository name"
            );
        }
        Ok(Self {
            config: config.clone(),
            specs,
            metadata: meta,
        })
    }
    /// Reserve every bounded endpoint, including optional comment reads, before
    /// workers start. Discovery uses its own five-request transport budget.
    pub fn request_budget(&self) -> usize {
        self.specs
            .iter()
            .map(|spec| {
                let name = text(&spec["name"]);
                let metadata = self.metadata.get(name);
                let run_reads = if ["trureturing", "trureturing-books"].contains(&name) {
                    4
                } else {
                    2
                };
                let comment_reads = match name {
                    "trureturing" => 2,
                    "trureturing-requests" => 4,
                    _ => 0,
                };
                usize::from(metadata.is_none())
                    + run_reads
                    + 1 // Recently updated issues.
                    + usize::from(metadata.is_none_or(|m| m["open_issues_count"] != 0))
                    + comment_reads
            })
            .sum()
    }
    pub fn collect(&self, api: &impl Api) -> Result<Value> {
        let config = &self.config;
        let owner = text(&config["owner"]);
        let specs = &self.specs;
        let meta = &self.metadata;
        // One shared queue preserves discovery priority: Core and Books start first.
        let queue = std::sync::Mutex::new(std::collections::VecDeque::from_iter(
            specs.iter().enumerate(),
        ));
        let mut repos = std::thread::scope(|scope| {
            let mut workers = vec![];
            for _ in 0..4 {
                let queue = &queue;
                workers.push(scope.spawn(move || {
                    let mut result = vec![];
                    loop {
                        let item = queue.lock().unwrap().pop_front();
                        let Some((index, spec)) = item else {
                            break;
                        };
                        result.push((
                            index,
                            collect_repository(api, owner, spec, meta.get(text(&spec["name"]))),
                        ));
                    }
                    result
                }));
            }
            workers
                .into_iter()
                .map(|w| {
                    w.join()
                        .map_err(|_| anyhow::anyhow!("inventory worker failed"))
                })
                .collect::<Result<Vec<_>>>()
        })
        .map(|v| v.into_iter().flatten().collect::<Vec<_>>())?;
        repos.sort_by_key(|(index, _)| *index);
        let repos: Vec<_> = repos.into_iter().map(|(_, repo)| repo).collect();
        if !repos.iter().any(|r| {
            r["available"] == true
                && (!rows(&r["runs"]).is_empty() || !rows(&r["tasks"]).is_empty())
        }) {
            bail!("no usable public source data; retain existing publication");
        }
        Ok(
            json!({"schema":"trureturing-live.v1","collected_at":now(),"refresh_interval_seconds":config["refresh_interval_seconds"],"owner":owner,"repositories":repos,"discovery":config["discovery"],"scope":"Public GitHub inventory. Tasks, runs and comments are bounded samples. Workflow success is an execution result, not mathematical attestation. No private session source is connected."}),
        )
    }
}
pub fn collect(api: &impl Api, config: &Value) -> Result<Value> {
    CollectionPlan::prepare(api, config)?.collect(api)
}
pub fn mention_names(body: &str) -> Vec<String> {
    let rx = Regex::new(r"(?:^|[^\w/])@([A-Za-z0-9][A-Za-z0-9-]{0,38})(?:$|[^\w.])").unwrap();
    rx.captures_iter(body)
        .map(|c| c[1].into())
        .collect::<BTreeSet<_>>()
        .into_iter()
        .take(8)
        .collect()
}
