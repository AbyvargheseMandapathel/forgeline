//! Friendly random workspace names (`swift-otter`) and branch-safe slugs.

const ADJ: &[&str] = &[
    "amber", "brisk", "calm", "clever", "cosmic", "crisp", "daring", "eager", "fancy", "gentle",
    "golden", "happy", "iron", "jolly", "keen", "lively", "lucid", "mellow", "nimble", "noble",
    "olive", "plucky", "quiet", "rapid", "royal", "silver", "snappy", "steady", "sunny", "swift",
    "tidy", "vivid", "witty", "zesty",
];
const NOUN: &[&str] = &[
    "otter", "falcon", "badger", "comet", "dolphin", "ember", "fox", "gecko", "heron", "ibis",
    "jaguar", "koala", "lynx", "marten", "narwhal", "osprey", "panda", "quokka", "raven", "seal",
    "tiger", "urchin", "viper", "walrus", "yak", "zebra", "maple", "cedar", "river", "summit",
];

pub fn random_name() -> String {
    let n = fl_core::now_ms() as u64 ^ (std::process::id() as u64).rotate_left(17);
    let h = (n.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407)) >> 16;
    let a = ADJ[(h % ADJ.len() as u64) as usize];
    let b = NOUN[((h / 97) % NOUN.len() as u64) as usize];
    format!("{a}-{b}")
}

/// Turn arbitrary text into a git-branch-safe slug.
pub fn slug(input: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for ch in input.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            dash = false;
        } else if (ch == '/' || ch == '.' || ch == '_') && !out.is_empty() && !dash {
            out.push(if ch == '/' { '/' } else { '-' });
            dash = ch != '/';
        } else if !dash && !out.is_empty() {
            out.push('-');
            dash = true;
        }
    }
    let out = out.trim_matches(|c| c == '-' || c == '/').to_string();
    out.chars().take(60).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn slugs() {
        assert_eq!(slug("Fix the Bug!!  now"), "fix-the-bug-now");
        assert_eq!(slug("feat/Add Thing"), "feat/add-thing");
        assert_eq!(slug("  --x-- "), "x");
        assert_eq!(slug("v1.2"), "v1-2");
    }
    #[test]
    fn names() {
        assert!(random_name().contains('-'));
    }
}
