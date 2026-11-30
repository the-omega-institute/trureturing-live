//! Count actual deployment creations, including failed and unfinished attempts.
use anyhow::{Result, ensure};
use chrono::{DateTime, Duration, Utc};
use serde_json::Value;

pub fn recent_creations(value: &Value, now: DateTime<Utc>) -> Result<usize> {
    let rows = value
        .as_array()
        .ok_or_else(|| anyhow::anyhow!("invalid deployment inventory"))?;
    ensure!(rows.len() <= 100, "deployment inventory exceeds bound");
    let mut count = 0;
    for row in rows {
        ensure!(
            row["environment"] == "github-pages",
            "foreign deployment environment"
        );
        let date = DateTime::parse_from_rfc3339(
            row["created_at"]
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("missing deployment creation time"))?,
        )?
        .with_timezone(&Utc);
        ensure!(
            date <= now + Duration::minutes(5),
            "future deployment creation time"
        );
        if date > now - Duration::hours(1) {
            count += 1;
        }
    }
    Ok(count)
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn now() -> DateTime<Utc> {
        "2026-12-01T01:00:00Z".parse().unwrap()
    }
    #[test]
    fn unsuccessful_and_unfinished_deployments_consume_the_hourly_budget() {
        let row = json!({"environment":"github-pages","created_at":"2026-12-01T00:59:00Z","statuses_url":"not-read"});
        assert_eq!(recent_creations(&json!(vec![row; 10]), now()).unwrap(), 10);
    }
    #[test]
    fn old_hour_expires_at_the_rolling_boundary() {
        assert_eq!(
            recent_creations(
                &json!([{"environment":"github-pages","created_at":"2026-12-01T00:00:00Z"}]),
                now()
            )
            .unwrap(),
            0
        );
    }
    #[test]
    fn unknown_inventory_cannot_become_a_zero_count() {
        for v in [
            json!({}),
            json!([{}]),
            json!([{"environment":"other","created_at":"2026-12-01T00:59:00Z"}]),
            json!([{"environment":"github-pages","created_at":"2026-12-01T03:00:00Z"}]),
        ] {
            assert!(recent_creations(&v, now()).is_err());
        }
    }
}
