use chrono::{DateTime, Local, TimeZone, Utc};
use cron::Schedule;
use fl_core::{Error, Result};
use std::str::FromStr;

/// Accepts standard 5-field cron (`min hour dom mon dow`); the cron crate wants seconds first.
pub fn parse(expr: &str) -> Result<Schedule> {
    let fields = expr.split_whitespace().count();
    let full = match fields {
        5 => format!("0 {expr}"),
        6 | 7 => expr.to_string(),
        _ => return Err(Error::Invalid("cron needs 5 fields: minute hour day month weekday".into())),
    };
    Schedule::from_str(&full).map_err(|e| Error::Invalid(format!("invalid cron: {e}")))
}

/// Next fire time (unix ms, local time zone) strictly after `after_ms`.
pub fn next_after(expr: &str, after_ms: i64) -> Result<Option<i64>> {
    let s = parse(expr)?;
    let after: DateTime<Local> = Utc.timestamp_millis_opt(after_ms).single().map(|d| d.with_timezone(&Local)).unwrap_or_else(Local::now);
    Ok(s.after(&after).next().map(|d| d.timestamp_millis()))
}

/// Human description for the common patterns, falling back to the raw expression.
pub fn describe(expr: &str) -> String {
    let f: Vec<&str> = expr.split_whitespace().collect();
    if f.len() != 5 {
        return expr.to_string();
    }
    match (f[0], f[1], f[2], f[3], f[4]) {
        ("*", "*", "*", "*", "*") => "Every minute".into(),
        (m, "*", "*", "*", "*") if m.starts_with("*/") => format!("Every {} minutes", &m[2..]),
        ("0", "*", "*", "*", "*") => "Every hour".into(),
        (m, h, "*", "*", "*") if m.parse::<u32>().is_ok() && h.parse::<u32>().is_ok() => format!("Daily at {:02}:{:02}", h.parse::<u32>().unwrap(), m.parse::<u32>().unwrap()),
        (m, h, "*", "*", "1-5") if m.parse::<u32>().is_ok() && h.parse::<u32>().is_ok() => format!("Weekdays at {:02}:{:02}", h.parse::<u32>().unwrap(), m.parse::<u32>().unwrap()),
        _ => expr.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn five_field() {
        assert!(parse("*/5 * * * *").is_ok());
        assert!(parse("0 9 * * 1-5").is_ok());
        assert!(parse("nonsense").is_err());
        assert!(parse("61 * * * *").is_err());
    }
    #[test]
    fn next_is_future() {
        let now = fl_core::now_ms();
        let n = next_after("* * * * *", now).unwrap().unwrap();
        assert!(n > now && n - now <= 60_000);
    }
    #[test]
    fn describes() {
        assert_eq!(describe("0 9 * * *"), "Daily at 09:00");
        assert_eq!(describe("*/15 * * * *"), "Every 15 minutes");
        assert_eq!(describe("0 9 * * 1-5"), "Weekdays at 09:00");
    }
}
