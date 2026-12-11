pub mod collect;
pub mod guard;
pub mod lean4human;
pub mod live;
pub mod mathesis;
pub mod nebula;
pub mod reader;
use serde_json::Value;
pub fn text(v: &Value) -> &str {
    v.as_str().unwrap_or("")
}
pub fn rows(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or(&[])
}
pub fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}
pub fn token() -> String {
    std::env::var("GH_TOKEN")
        .or_else(|_| std::env::var("GITHUB_TOKEN"))
        .unwrap_or_default()
}

pub mod health;
pub mod maintenance;
pub mod publication;
