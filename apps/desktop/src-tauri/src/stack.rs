//! Runs the whole stack on this computer: the same deploy/compose.yml a server uses
//! (built into the app), with its settings file written for the person. Everything lives
//! in one folder in the app's data: compose.yml, .env and nothing else; Docker keeps the
//! data in its volumes.
//!
//! The settings file is the record of this copy. Secrets are made once and kept on every
//! later save: a new CONVEX_INSTANCE_SECRET or MASTRA_JWT_SECRET would lock the dashboard
//! out of its own backend. Only what the person typed (model key, addresses) is replaced.
//!
//! The toolkit runs here too, with its queue, on the storage bucket the person gives, so
//! the copy can work on videos by itself. It is lent to every team (HOSTED_TOOLKIT_URL),
//! so nobody connects a toolkit in the dashboard. A copy saved while the app left the
//! toolkit out (TOOLKIT_HERE=no) starts without it until its settings are saved again.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::NAME;

/// deploy/compose.yml at the version this app was built from.
pub const COMPOSE: &str = include_str!("../../../../deploy/compose.yml");

/// Made by the app, never typed, never replaced once there.
pub const SECRETS: [&str; 4] = [
    "CONVEX_INSTANCE_SECRET",
    "TOOLKIT_API_KEY",
    "AGENT_APP_SECRET",
    "MASTRA_JWT_SECRET",
];

/// The public address of each piece (see deploy/.env.example).
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Addresses {
    pub dashboard: String,
    pub api: String,
    pub site: String,
    pub agent: String,
    /// Only for a copy that still runs its toolkit here.
    #[serde(default)]
    pub toolkit: String,
}

/// The AI gateway the agent's model runs through: the gateways Mastra has built in
/// (packages/agent/src/lib/model-provider.ts, docs/self-hosting.md Model provider).
#[derive(Debug, Clone, Copy, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Gateway {
    #[default]
    OpenRouter,
    Vercel,
    Mastra,
    Requesty,
    MergeGateway,
    Netlify,
    Neon,
}

impl Gateway {
    pub const ALL: [Gateway; 7] = [
        Gateway::OpenRouter,
        Gateway::Vercel,
        Gateway::Mastra,
        Gateway::Requesty,
        Gateway::MergeGateway,
        Gateway::Netlify,
        Gateway::Neon,
    ];

    /// The setting the agent reads the key from, and what the person calls it.
    pub fn key(self) -> (&'static str, &'static str) {
        match self {
            Gateway::OpenRouter => ("OPENROUTER_API_KEY", "OpenRouter key"),
            Gateway::Vercel => ("AI_GATEWAY_API_KEY", "Vercel AI Gateway key"),
            Gateway::Mastra => ("MASTRA_GATEWAY_API_KEY", "Mastra Gateway key"),
            Gateway::Requesty => ("REQUESTY_API_KEY", "Requesty key"),
            Gateway::MergeGateway => ("MERGE_GATEWAY_API_KEY", "Merge Gateway key"),
            Gateway::Netlify => ("NETLIFY_TOKEN", "Netlify token"),
            Gateway::Neon => ("NEON_AI_GATEWAY_TOKEN", "Neon AI Gateway token"),
        }
    }

    /// The gateway a saved settings file holds a key for.
    pub fn saved(values: &BTreeMap<String, String>) -> Option<Gateway> {
        Gateway::ALL.into_iter().find(|gateway| {
            values
                .get(gateway.key().0)
                .is_some_and(|key| !key.is_empty())
        })
    }
}

/// The S3-compatible bucket the toolkit keeps files in. An empty field keeps what is
/// saved, so the keys need not be typed again to change something else.
#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Storage {
    pub endpoint: String,
    pub bucket: String,
    pub access_key: String,
    pub secret_key: String,
    pub region: String,
    pub public_url: String,
}

/// Where the dashboard reaches the toolkit running beside it, on Docker's network.
pub const TOOLKIT_HERE_URL: &str = "http://toolkit:8080";

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// The AI gateway the agent's model runs through, and its key.
    #[serde(default)]
    pub gateway: Gateway,
    pub model_key: String,
    /// Netlify's site, which its gateway needs beside the token.
    #[serde(default)]
    pub site_id: String,
    pub addresses: Addresses,
    /// The bucket the toolkit keeps files in.
    #[serde(default)]
    pub storage: Storage,
    /// Reached through the Cloudflare Tunnel the app made (tunnel.rs), rather than the
    /// person's own reverse proxy.
    #[serde(default)]
    pub tunnel: bool,
}

/// Whether a saved settings file runs a toolkit on this computer: every one the app
/// writes now, and older ones that have a bucket. Only a copy saved while the app left
/// the toolkit out (TOOLKIT_HERE=no) does not, until its settings are saved again.
pub fn runs_toolkit(values: &BTreeMap<String, String>) -> bool {
    values.get("TOOLKIT_HERE").map(String::as_str) != Some("no")
        && values
            .get("S3_ENDPOINT_URL")
            .is_some_and(|endpoint| !endpoint.is_empty())
}

/// compose.yml for a copy whose toolkit runs elsewhere: without the toolkit and its
/// Redis, whose required bucket settings Compose would otherwise ask for.
pub fn without_toolkit(compose: &str) -> String {
    const LEFT_OUT: [&str; 4] = ["  toolkit:", "  redis:", "  toolkit-work:", "  redis-data:"];
    let mut out = String::new();
    let mut skipping = false;
    for line in compose.lines() {
        // A service or volume starts at two spaces in; its settings sit deeper.
        let starts_entry = line.starts_with("  ") && !line.starts_with("   ");
        let top_level = !line.is_empty() && !line.starts_with(' ');
        if starts_entry || top_level {
            skipping = LEFT_OUT.contains(&line);
        }
        if !skipping {
            out.push_str(line);
            out.push('\n');
        }
    }
    out
}

/// How much of the machine the toolkit may take, leaving the rest for everything else.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Share {
    pub cpus: usize,
    pub memory_gb: u64,
}

pub fn share(cores: usize, docker_memory: Option<u64>) -> Share {
    let cpus = cores.saturating_sub(2).max(2).min(cores.max(1));
    // Convex, the agent and the web app need about 1 GB together, Redis a little.
    let memory_gb = docker_memory
        .map(|bytes| bytes / 1_000_000_000)
        .map_or(8, |gb| gb.saturating_sub(3).clamp(3, 64));
    Share { cpus, memory_gb }
}

/// Reads a .env file: NAME=value lines, comments and blanks skipped.
pub fn parse(text: &str) -> BTreeMap<String, String> {
    text.lines()
        .filter_map(|line| {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                return None;
            }
            let (name, value) = line.split_once('=')?;
            Some((name.trim().to_string(), value.trim().to_string()))
        })
        .collect()
}

fn address(label: &str, value: &str) -> Result<String, String> {
    let url = url::Url::parse(value.trim()).map_err(|_| {
        format!("The {label} address isn't a full address, such as https://app.example.com.")
    })?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err(format!("The {label} address must start with https://."));
    }
    Ok(url.as_str().trim_end_matches('/').to_string())
}

fn needed(label: &str, value: &str) -> Result<String, String> {
    let value = value.trim();
    if value.is_empty() {
        return Err(format!("Enter the {label}."));
    }
    // One line each, and nothing that would end the value early in the file.
    if value.contains(['\n', '\r', '#', '"', '\'', ' ']) {
        return Err(format!("The {label} has a character it can't hold."));
    }
    Ok(value.to_string())
}

/// The settings file for these settings, keeping every secret `existing` already has.
/// `make_secret` makes a new one (random in the app, fixed in tests).
pub fn render(
    settings: &Settings,
    share: Share,
    existing: &BTreeMap<String, String>,
    mut make_secret: impl FnMut() -> String,
) -> Result<String, String> {
    let addresses = &settings.addresses;
    let mut values: Vec<(&str, String)> = vec![
        ("CONVEX_URL", address("Convex API", &addresses.api)?),
        (
            "CONVEX_SITE_URL",
            address("Convex HTTP actions", &addresses.site)?,
        ),
        ("SITE_URL", address("dashboard", &addresses.dashboard)?),
        ("AGENT_URL", address("agent", &addresses.agent)?),
        ("CONVEX_INSTANCE_NAME", "takewon".into()),
        (
            settings.gateway.key().0,
            needed(settings.gateway.key().1, &settings.model_key)?,
        ),
        // Claude Sonnet, reached through the gateway, like the dashboard's own model picks.
        ("CHAT_MODEL", "anthropic/claude-sonnet-5-5".into()),
        ("SIGN_UPS", "invite-only".into()),
    ];
    let kept = |name: &str| existing.get(name).cloned().unwrap_or_default();
    let typed_or_kept = |typed: &str, name: &str| match typed.trim() {
        "" => kept(name),
        typed => typed.to_string(),
    };
    let storage = &settings.storage;
    let endpoint = needed(
        "bucket endpoint",
        &typed_or_kept(&storage.endpoint, "S3_ENDPOINT_URL"),
    )?;
    values.push(("S3_ENDPOINT_URL", address("bucket endpoint", &endpoint)?));
    values.push((
        "S3_BUCKET_NAME",
        needed(
            "bucket name",
            &typed_or_kept(&storage.bucket, "S3_BUCKET_NAME"),
        )?,
    ));
    values.push((
        "S3_ACCESS_KEY",
        needed(
            "access key",
            &typed_or_kept(&storage.access_key, "S3_ACCESS_KEY"),
        )?,
    ));
    values.push((
        "S3_SECRET_KEY",
        needed(
            "secret key",
            &typed_or_kept(&storage.secret_key, "S3_SECRET_KEY"),
        )?,
    ));
    let region = typed_or_kept(&storage.region, "S3_REGION");
    values.push((
        "S3_REGION",
        needed("region", if region.is_empty() { "auto" } else { &region })?,
    ));
    let public = typed_or_kept(&storage.public_url, "S3_PUBLIC_URL");
    values.push((
        "S3_PUBLIC_URL",
        if public.is_empty() {
            public
        } else {
            address("public address", &public)?
        },
    ));
    // New addresses (a tunnel made again) win over the toolkit's old one.
    values.push((
        "TOOLKIT_URL",
        if addresses.toolkit.trim().is_empty() {
            kept("TOOLKIT_URL")
        } else {
            address("toolkit", &addresses.toolkit)?
        },
    ));
    values.push(("TOOLKIT_CPUS", share.cpus.to_string()));
    values.push(("TOOLKIT_MEMORY", format!("{}g", share.memory_gb)));
    values.push(("TOOLKIT_HERE", "yes".into()));
    if settings.gateway == Gateway::Netlify {
        values.push((
            "NETLIFY_SITE_ID",
            needed("Netlify site ID", &settings.site_id)?,
        ));
    }
    for name in SECRETS {
        let kept = existing
            .get(name)
            .filter(|value| !value.is_empty())
            .cloned();
        values.push((name, kept.unwrap_or_else(&mut make_secret)));
    }
    // Every team uses the toolkit here by itself, as hosted teams use the shared one
    // (deploy/setup/setup.sh puts these in Convex).
    let toolkit_key = values
        .iter()
        .find(|(name, _)| *name == "TOOLKIT_API_KEY")
        .map(|(_, key)| key.clone())
        .unwrap_or_default();
    values.push(("HOSTED_TOOLKIT_URL", TOOLKIT_HERE_URL.into()));
    values.push(("HOSTED_TOOLKIT_API_KEY", toolkit_key));
    // Made by the app with Cloudflare (tunnel.rs) before this is saved. COMPOSE_PROFILES
    // starts the `tunnel` service with the rest.
    let tunnel_token = existing
        .get("TUNNEL_TOKEN")
        .filter(|token| !token.is_empty())
        .cloned();
    match (settings.tunnel, tunnel_token) {
        (true, Some(token)) => {
            values.push(("TUNNEL_TOKEN", token));
            values.push(("COMPOSE_PROFILES", "tunnel".into()));
        }
        (true, None) => return Err("Make the Cloudflare Tunnel first.".into()),
        (false, _) => {}
    }
    // Made after the first start (generate_admin_key.sh); kept once there.
    values.push((
        "CONVEX_ADMIN_KEY",
        existing
            .get("CONVEX_ADMIN_KEY")
            .cloned()
            .unwrap_or_default(),
    ));

    let mut text = format!(
        "# Written by the {NAME} app for the stack on this computer (compose.yml beside it).\n\
         # Change settings in the app; secrets here are made once and must not change.\n"
    );
    for (name, value) in values {
        text.push_str(&format!("{name}={value}\n"));
    }
    Ok(text)
}

/// The settings file with `name` set to `value`, every other line as it was.
fn replace(text: &str, name: &str, value: &str) -> String {
    let start = format!("{name}=");
    let mut lines: Vec<String> = text
        .lines()
        .filter(|line| !line.starts_with(&start))
        .map(String::from)
        .collect();
    lines.push(format!("{start}{value}"));
    lines.join("\n") + "\n"
}

/// A new secret: 32 random bytes as hex, like `openssl rand -hex 32`.
pub fn secret() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("the system has no random source");
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// The stack's folder and the `docker` command that runs it.
pub struct Stack {
    pub folder: PathBuf,
    pub docker: PathBuf,
}

impl Stack {
    pub fn new(folder: &Path, docker: PathBuf) -> Self {
        Stack {
            folder: folder.to_path_buf(),
            docker,
        }
    }

    fn env_path(&self) -> PathBuf {
        self.folder.join(".env")
    }

    pub fn values(&self) -> BTreeMap<String, String> {
        fs::read_to_string(self.env_path())
            .map(|text| parse(&text))
            .unwrap_or_default()
    }

    /// Writes compose.yml and the settings file (readable only by this user).
    pub fn save(&self, settings: &Settings, share: Share) -> Result<(), String> {
        let text = render(settings, share, &self.values(), secret)?;
        self.write(&text)
    }

    fn write(&self, env: &str) -> Result<(), String> {
        let problem = |_| {
            format!(
                "{NAME} couldn't write its settings to {}.",
                self.folder.display()
            )
        };
        fs::create_dir_all(&self.folder).map_err(problem)?;
        let compose = if runs_toolkit(&parse(env)) {
            COMPOSE.to_string()
        } else {
            without_toolkit(COMPOSE)
        };
        fs::write(self.folder.join("compose.yml"), compose).map_err(problem)?;
        let path = self.env_path();
        let part = self.folder.join(".env.part");
        fs::write(&part, env).map_err(problem)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&part, fs::Permissions::from_mode(0o600)).map_err(problem)?;
        }
        fs::rename(&part, &path).map_err(problem)
    }

    /// Keeps the admin key Convex made for this copy.
    pub fn keep_admin_key(&self, key: &str) -> Result<(), String> {
        let key = key.trim();
        if !key.contains('|') {
            return Err("Convex didn't give back an admin key.".into());
        }
        let text = fs::read_to_string(self.env_path())
            .map_err(|_| "No settings saved yet.".to_string())?;
        self.write(&replace(&text, "CONVEX_ADMIN_KEY", key))
    }

    /// Keeps the token cloudflared runs the tunnel with, before the rest is saved.
    pub fn keep_tunnel_token(&self, token: &str) -> Result<(), String> {
        let token = needed("tunnel token", token)?;
        let text = fs::read_to_string(self.env_path()).unwrap_or_default();
        self.write(&replace(&text, "TUNNEL_TOKEN", &token))
    }

    /// `docker compose` for this stack, with these arguments after it.
    pub fn compose(&self, args: &[&str]) -> Command {
        let mut command = Command::new(&self.docker);
        command
            .current_dir(&self.folder)
            .args(["compose", "-f", "compose.yml", "--env-file", ".env"])
            .args(args);
        command
    }
}

/// The steps, in order, each a `docker compose` command. Pulling comes first and alone,
/// as it is the long one (about 9 GB the first time).
pub const PULL: &[&str] = &["pull", "--quiet"];
pub const START: &[&str] = &["up", "-d", "--wait"];
pub const ADMIN_KEY: &[&str] = &["exec", "-T", "convex", "./generate_admin_key.sh"];
pub const SETUP: &[&str] = &["run", "--rm", "setup"];
pub const STOP: &[&str] = &["stop"];

/// The admin key is the last line generate_admin_key.sh prints.
pub fn admin_key_from(output: &str) -> Option<String> {
    output
        .lines()
        .map(str::trim)
        .rev()
        .find(|line| line.contains('|'))
        .map(String::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings() -> Settings {
        Settings {
            gateway: Gateway::OpenRouter,
            model_key: "sk-or-key".into(),
            site_id: String::new(),
            addresses: Addresses {
                dashboard: "https://app.example.com/".into(),
                api: "https://api.example.com".into(),
                site: "https://site.example.com".into(),
                agent: "https://agent.example.com".into(),
                toolkit: String::new(),
            },
            storage: Storage {
                endpoint: "https://acct.r2.cloudflarestorage.com".into(),
                bucket: "videos".into(),
                access_key: "access".into(),
                secret_key: "secret".into(),
                region: String::new(),
                public_url: String::new(),
            },
            tunnel: false,
        }
    }

    fn counter() -> impl FnMut() -> String {
        let mut n = 0;
        move || {
            n += 1;
            format!("made{n}")
        }
    }

    const SHARE: Share = Share {
        cpus: 6,
        memory_gb: 9,
    };

    /// Every value `compose` insists on (${NAME:?...}) that `values` leaves out or empty.
    fn missing_for(compose: &str, values: &BTreeMap<String, String>) -> Vec<String> {
        compose
            .split("${")
            .skip(1)
            .filter_map(|required| {
                let (name, rest) = required.split_once(":?")?;
                let named = name.chars().all(|c| c.is_ascii_uppercase() || c == '_');
                (named && !rest.starts_with('}')).then(|| name.to_string())
            })
            .filter(|name| !values.get(name).is_some_and(|value| !value.is_empty()))
            .collect()
    }

    #[test]
    fn writes_everything_compose_needs() {
        let values = parse(&render(&settings(), SHARE, &BTreeMap::new(), counter()).unwrap());
        assert_eq!(missing_for(COMPOSE, &values), Vec::<String>::new());
        assert_eq!(values["SITE_URL"], "https://app.example.com");
        assert_eq!(values["SIGN_UPS"], "invite-only");
        assert_eq!(values["CONVEX_ADMIN_KEY"], "");
    }

    #[test]
    fn keeps_every_secret_once_made() {
        let first = parse(&render(&settings(), SHARE, &BTreeMap::new(), counter()).unwrap());
        let made: Vec<_> = SECRETS.iter().map(|name| first[*name].clone()).collect();
        assert_eq!(made, ["made1", "made2", "made3", "made4"]);

        let mut existing = first.clone();
        existing.insert("CONVEX_ADMIN_KEY".into(), "takewon|abc".into());
        let mut changed = settings();
        changed.model_key = "sk-or-other".into();
        let again = parse(&render(&changed, SHARE, &existing, || "new".into()).unwrap());
        for name in SECRETS {
            assert_eq!(again[name], first[name], "{name} changed");
        }
        assert_eq!(again["CONVEX_ADMIN_KEY"], "takewon|abc");
        assert_eq!(again["OPENROUTER_API_KEY"], "sk-or-other");
    }

    #[test]
    fn refuses_what_would_break_the_file_or_the_stack() {
        let mut bad = settings();
        bad.model_key = "has space".into();
        assert!(render(&bad, SHARE, &BTreeMap::new(), secret)
            .unwrap_err()
            .contains("OpenRouter key"));
        let mut bad = settings();
        bad.addresses.api = "api.example.com".into();
        assert!(render(&bad, SHARE, &BTreeMap::new(), secret)
            .unwrap_err()
            .contains("Convex API"));
        let mut bad = settings();
        bad.model_key = " ".into();
        assert_eq!(
            render(&bad, SHARE, &BTreeMap::new(), secret).unwrap_err(),
            "Enter the OpenRouter key."
        );
    }

    #[test]
    fn runs_the_agent_on_the_chosen_gateways_key() {
        for gateway in Gateway::ALL {
            let mut picked = settings();
            picked.gateway = gateway;
            picked.site_id = "site-1".into();
            let values = parse(&render(&picked, SHARE, &BTreeMap::new(), counter()).unwrap());
            let (key, _) = gateway.key();
            assert_eq!(values[key], "sk-or-key");
            assert_eq!(values["CHAT_MODEL"], "anthropic/claude-sonnet-5-5");
            assert!(!values.contains_key("ANTHROPIC_API_KEY"));
            // Only the one gateway's key, so the agent never picks another.
            for other in Gateway::ALL.into_iter().filter(|other| *other != gateway) {
                assert!(
                    !values.contains_key(other.key().0),
                    "{key} and {}",
                    other.key().0
                );
            }
            assert_eq!(Gateway::saved(&values), Some(gateway));
            // compose.yml hands the agent the key.
            assert!(COMPOSE.contains(&format!("{key}: ${{{key}:-}}")), "{key}");
        }
        let mut netlify = settings();
        netlify.gateway = Gateway::Netlify;
        assert_eq!(
            render(&netlify, SHARE, &BTreeMap::new(), secret).unwrap_err(),
            "Enter the Netlify site ID."
        );
        netlify.site_id = "site-1".into();
        let values = parse(&render(&netlify, SHARE, &BTreeMap::new(), counter()).unwrap());
        assert_eq!(values["NETLIFY_SITE_ID"], "site-1");
        assert!(COMPOSE.contains("NETLIFY_SITE_ID: ${NETLIFY_SITE_ID:-}"));
    }

    #[test]
    fn reads_the_gateway_the_installer_sends() {
        let sent = r#"{"gateway":"merge-gateway","modelKey":"k","addresses":{"dashboard":"d","api":"a",
            "site":"s","agent":"g","toolkit":"t"}}"#;
        let settings: Settings = serde_json::from_str(sent).unwrap();
        assert_eq!(settings.gateway, Gateway::MergeGateway);
    }

    #[test]
    fn secrets_are_long_random_hex() {
        let (a, b) = (secret(), secret());
        assert_eq!(a.len(), 64);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, b);
    }

    #[test]
    fn leaves_room_for_the_rest_of_the_machine() {
        assert_eq!(
            share(8, Some(12_000_000_000)),
            Share {
                cpus: 6,
                memory_gb: 9
            }
        );
        assert_eq!(
            share(4, Some(8_000_000_000)),
            Share {
                cpus: 2,
                memory_gb: 5
            }
        );
        assert_eq!(
            share(2, Some(4_000_000_000)),
            Share {
                cpus: 2,
                memory_gb: 3
            }
        );
        assert_eq!(
            share(1, None),
            Share {
                cpus: 1,
                memory_gb: 8
            }
        );
    }

    #[test]
    fn saves_a_private_file_beside_compose_and_keeps_the_admin_key() {
        let dir = tempfile::tempdir().unwrap();
        let stack = Stack::new(&dir.path().join("stack"), "docker".into());
        stack.save(&settings(), SHARE).unwrap();
        assert_eq!(
            fs::read_to_string(stack.folder.join("compose.yml")).unwrap(),
            COMPOSE
        );
        let first = stack.values();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(stack.folder.join(".env"))
                .unwrap()
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o600);
        }

        stack.keep_admin_key("takewon|0123\n").unwrap();
        stack.save(&settings(), SHARE).unwrap();
        let again = stack.values();
        assert_eq!(again["CONVEX_ADMIN_KEY"], "takewon|0123");
        assert_eq!(again["MASTRA_JWT_SECRET"], first["MASTRA_JWT_SECRET"]);
        assert!(stack.keep_admin_key("nothing").is_err());
    }

    #[test]
    fn runs_compose_in_its_folder_with_its_settings() {
        let stack = Stack::new(Path::new("/data/stack"), "/usr/bin/docker".into());
        let command = stack.compose(SETUP);
        assert_eq!(command.get_program(), "/usr/bin/docker");
        assert_eq!(command.get_current_dir(), Some(Path::new("/data/stack")));
        let args: Vec<_> = command
            .get_args()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            args,
            [
                "compose",
                "-f",
                "compose.yml",
                "--env-file",
                ".env",
                "run",
                "--rm",
                "setup"
            ]
        );
    }

    #[test]
    fn starts_the_tunnel_only_when_it_is_used_and_made() {
        let share = Share {
            cpus: 2,
            memory_gb: 4,
        };
        let made: BTreeMap<String, String> =
            [("TUNNEL_TOKEN".to_string(), "run-token".to_string())].into();
        let off = parse(&render(&settings(), share, &made, counter()).unwrap());
        assert!(!off.contains_key("TUNNEL_TOKEN"));
        assert!(!off.contains_key("COMPOSE_PROFILES"));

        let on = Settings {
            tunnel: true,
            ..settings()
        };
        let values = parse(&render(&on, share, &made, counter()).unwrap());
        assert_eq!(values["TUNNEL_TOKEN"], "run-token");
        assert_eq!(values["COMPOSE_PROFILES"], "tunnel");
        assert!(render(&on, share, &BTreeMap::new(), counter())
            .unwrap_err()
            .contains("Cloudflare Tunnel"));
    }

    #[test]
    fn keeps_the_tunnel_token_before_and_after_saving() {
        let folder = tempfile::tempdir().unwrap();
        let stack = Stack::new(folder.path(), "docker".into());
        stack.keep_tunnel_token("run-token").unwrap();
        stack.keep_tunnel_token("newer-token").unwrap();
        assert_eq!(stack.values()["TUNNEL_TOKEN"], "newer-token");
        stack
            .save(
                &Settings {
                    tunnel: true,
                    ..settings()
                },
                Share {
                    cpus: 2,
                    memory_gb: 4,
                },
            )
            .unwrap();
        assert_eq!(stack.values()["TUNNEL_TOKEN"], "newer-token");
        assert!(stack.keep_tunnel_token("bad token").is_err());
    }

    #[test]
    fn runs_the_toolkit_here_and_lends_it_to_every_team() {
        let values = parse(&render(&settings(), SHARE, &BTreeMap::new(), counter()).unwrap());
        assert_eq!(values["TOOLKIT_HERE"], "yes");
        assert!(runs_toolkit(&values));
        assert_eq!(
            values["S3_ENDPOINT_URL"],
            "https://acct.r2.cloudflarestorage.com"
        );
        assert_eq!(values["S3_BUCKET_NAME"], "videos");
        assert_eq!(values["S3_REGION"], "auto");
        assert_eq!(values["S3_PUBLIC_URL"], "");
        assert_eq!(values["TOOLKIT_CPUS"], "6");
        assert_eq!(values["TOOLKIT_MEMORY"], "9g");
        assert_eq!(values["HOSTED_TOOLKIT_URL"], "http://toolkit:8080");
        assert_eq!(values["HOSTED_TOOLKIT_API_KEY"], values["TOOLKIT_API_KEY"]);
        assert_eq!(missing_for(COMPOSE, &values), Vec::<String>::new());
    }

    #[test]
    fn asks_for_the_bucket_until_one_is_saved() {
        for (blank, problem) in [
            ("endpoint", "Enter the bucket endpoint."),
            ("bucket", "Enter the bucket name."),
            ("access", "Enter the access key."),
            ("secret", "Enter the secret key."),
        ] {
            let mut typed = settings();
            match blank {
                "endpoint" => typed.storage.endpoint.clear(),
                "bucket" => typed.storage.bucket.clear(),
                "access" => typed.storage.access_key.clear(),
                _ => typed.storage.secret_key.clear(),
            }
            assert_eq!(
                render(&typed, SHARE, &BTreeMap::new(), counter()).unwrap_err(),
                problem
            );
        }
        let mut typed = settings();
        typed.storage.endpoint = "acct.r2.cloudflarestorage.com".into();
        assert!(render(&typed, SHARE, &BTreeMap::new(), counter()).is_err());

        // Once saved, blank fields keep it: the keys need not be typed again.
        let first = parse(&render(&settings(), SHARE, &BTreeMap::new(), counter()).unwrap());
        let mut again = settings();
        again.storage = Storage::default();
        let kept = parse(&render(&again, SHARE, &first, counter()).unwrap());
        assert_eq!(kept["S3_SECRET_KEY"], "secret");
        assert_eq!(kept["S3_BUCKET_NAME"], "videos");
        // A new one typed in replaces it.
        again.storage.bucket = "clips".into();
        let changed = parse(&render(&again, SHARE, &first, counter()).unwrap());
        assert_eq!(changed["S3_BUCKET_NAME"], "clips");
        assert_eq!(changed["S3_ACCESS_KEY"], "access");
    }

    #[test]
    fn a_copy_saved_without_the_toolkit_gets_it_back() {
        // Saved while the app left the toolkit out: TOOLKIT_HERE=no and no bucket.
        let mut old = BTreeMap::new();
        old.insert("TOOLKIT_HERE".to_string(), "no".to_string());
        old.insert("TOOLKIT_API_KEY".to_string(), "kept-key".to_string());
        assert!(!runs_toolkit(&old));
        let mut blank = settings();
        blank.storage = Storage::default();
        assert_eq!(
            render(&blank, SHARE, &old, counter()).unwrap_err(),
            "Enter the bucket endpoint."
        );
        let again = parse(&render(&settings(), SHARE, &old, counter()).unwrap());
        assert_eq!(again["TOOLKIT_HERE"], "yes");
        assert_eq!(again["TOOLKIT_API_KEY"], "kept-key");
        assert_eq!(again["HOSTED_TOOLKIT_API_KEY"], "kept-key");
    }

    #[test]
    fn keeps_a_toolkit_already_running_here() {
        // Saved when the app first ran a toolkit here: no TOOLKIT_HERE, and a bucket.
        let mut old = parse(&render(&settings(), SHARE, &BTreeMap::new(), counter()).unwrap());
        old.remove("TOOLKIT_HERE");
        old.insert("TOOLKIT_URL".into(), "https://toolkit.example.com".into());
        assert!(runs_toolkit(&old));
        let mut blank = settings();
        blank.storage = Storage::default();
        let again = parse(&render(&blank, SHARE, &old, counter()).unwrap());
        assert_eq!(again["TOOLKIT_HERE"], "yes");
        assert_eq!(again["S3_SECRET_KEY"], "secret");
        assert_eq!(again["TOOLKIT_URL"], "https://toolkit.example.com");

        // A tunnel made again gives the toolkit its new address.
        let mut moved = blank;
        moved.addresses.toolkit = "https://new-toolkit.example.com".into();
        let again = parse(&render(&moved, SHARE, &old, counter()).unwrap());
        assert_eq!(again["TOOLKIT_URL"], "https://new-toolkit.example.com");
        assert!(!runs_toolkit(&BTreeMap::new()));
    }

    #[test]
    fn leaves_the_toolkit_and_its_redis_out_of_compose() {
        let compose = without_toolkit(COMPOSE);
        for gone in [
            "  toolkit:",
            "  redis:",
            "  toolkit-work:",
            "  redis-data:",
            "S3_",
        ] {
            assert!(!compose.contains(gone), "{gone} still there");
        }
        for kept in [
            "  convex:",
            "  convex-admin:",
            "  agent:",
            "  web:",
            "  setup:",
            "  tunnel:",
            "  convex-data:",
            "  agent-data:",
            "volumes:",
        ] {
            assert!(compose.lines().any(|line| line == kept), "{kept} missing");
        }

        let folder = tempfile::tempdir().unwrap();
        let stack = Stack::new(folder.path(), "docker".into());
        let written = || fs::read_to_string(folder.path().join("compose.yml")).unwrap();
        // A copy saved while the app left the toolkit out starts without it.
        stack
            .write("TOOLKIT_HERE=no\nSITE_URL=https://app.example.com\n")
            .unwrap();
        assert_eq!(written(), compose);
        // Saved again, it gets the whole file, and the admin key kept later keeps it so.
        stack.save(&settings(), SHARE).unwrap();
        assert_eq!(written(), COMPOSE);
        stack.keep_admin_key("takewon|abc").unwrap();
        assert_eq!(written(), COMPOSE);
    }

    #[test]
    fn reads_the_admin_key_from_what_convex_prints() {
        assert_eq!(
            admin_key_from("Admin key:\ntakewon|01abc\n").as_deref(),
            Some("takewon|01abc")
        );
        assert_eq!(admin_key_from("error\n"), None);
    }
}
