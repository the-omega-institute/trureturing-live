use serde_json::{Value, json};
use std::{io::Read, time::Duration};
fn run() -> Result<bool, Box<dyn std::error::Error>> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    if args.len() != 2 || args[0] != "--output" {
        return Err("usage: live-health --output FILE".into());
    }
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("mathesis-paper-factory-verification")
        .build()?;
    let read = |url: &str| -> Result<Value, Box<dyn std::error::Error>> {
        let response = client.get(url).send()?.error_for_status()?;
        if response.url().scheme() != "https" {
            return Err("non-HTTPS public response".into());
        }
        let mut bytes = Vec::new();
        response.take(8 * 1024 * 1024 + 1).read_to_end(&mut bytes)?;
        if bytes.len() > 8 * 1024 * 1024 {
            return Err("public response exceeds bound".into());
        }
        Ok(serde_json::from_slice(&bytes)?)
    };
    let result = match (
        read("https://live.trureturing.org/data/snapshot.json"),
        read("https://trureturing-live-reader.vercel.app/api/live"),
    ) {
        (Ok(s), Ok(r)) => live_health::assess(&s, &r, chrono::Utc::now()),
        _ => {
            json!({"schema":"live.reader-health.v1","state":"unresolved","failures":["public_read_unavailable"]})
        }
    };
    std::fs::write(&args[1], serde_json::to_vec_pretty(&result)?)?;
    println!("{result}");
    Ok(result["state"] == "healthy")
}
fn main() {
    match run() {
        Ok(true) => {}
        Ok(false) => std::process::exit(1),
        Err(e) => {
            eprintln!("live-health: {e}");
            std::process::exit(1)
        }
    }
}
