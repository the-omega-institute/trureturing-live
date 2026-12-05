//! Fixed read-only public relay, including all URL selection, validation and cache state.
use anyhow::{Result, ensure};
use regex::Regex;
use serde_json::Value;

use std::sync::{LazyLock, Mutex};
static COMMIT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"Grit::Commit/([a-f0-9]{40})(?:[^a-f0-9]|$)").unwrap());
static CACHE: Mutex<Option<(String, Value)>> = Mutex::new(None);
/// The branch URL the public page polls (GitHub raw, CORS-enabled, CDN cached).
pub const PUBLIC_LIVE: &str =
    "https://raw.githubusercontent.com/the-omega-institute/trureturing-live/live-data/live.json";
pub const FEED: &str =
    "https://github.com/the-omega-institute/trureturing-live/commits/live-data.atom";
pub fn publication_sha(atom: &str) -> Result<String> {
    COMMIT
        .captures(atom)
        .map(|c| c[1].into())
        .ok_or_else(|| anyhow::anyhow!("public feed has no valid observation commit"))
}
pub fn immutable_url(sha: &str) -> Result<String> {
    ensure!(
        sha.len() == 40
            && sha
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()),
        "invalid observation commit"
    );
    Ok(format!(
        "https://raw.githubusercontent.com/the-omega-institute/trureturing-live/{sha}/live.json"
    ))
}
pub fn validate(mut data: Value, sha: &str) -> Result<Value> {
    ensure!(
        data["schema"] == "trureturing-live-stream.v1"
            && data["observed_at"]
                .as_str()
                .is_some_and(|s| chrono::DateTime::parse_from_rfc3339(s).is_ok())
            && data["messages"].is_array()
            && data["errors"].is_array()
            && data["coverage"].is_object(),
        "invalid observation"
    );
    data["publication_sha"] = Value::String(sha.into());
    Ok(data)
}
pub fn read() -> Result<Value> {
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("trureturing-live-reader/2")
        .build()?;
    let fetch = |url: &str, limit: u64| -> Result<Vec<u8>> {
        use std::io::Read;
        let response = client.get(url).send()?;
        ensure!(
            response.status().is_success(),
            "public observation unavailable"
        );
        let mut bytes = vec![];
        response.take(limit + 1).read_to_end(&mut bytes)?;
        ensure!(bytes.len() as u64 <= limit, "reader response byte bound");
        Ok(bytes)
    };
    let atom = fetch(FEED, 2 * 1024 * 1024)?;
    let sha = publication_sha(std::str::from_utf8(&atom)?)?;
    if let Some((old, value)) = CACHE
        .lock()
        .map_err(|_| anyhow::anyhow!("relay cache poisoned"))?
        .as_ref()
        && old == &sha
    {
        return Ok(value.clone());
    }
    let bytes = fetch(&immutable_url(&sha)?, 32 * 1024 * 1024)?;
    let value = validate(serde_json::from_slice(&bytes)?, &sha)?;
    *CACHE
        .lock()
        .map_err(|_| anyhow::anyhow!("relay cache poisoned"))? = Some((sha, value.clone()));
    Ok(value)
}
