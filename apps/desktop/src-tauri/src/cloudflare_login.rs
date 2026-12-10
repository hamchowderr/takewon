//! "Connect Cloudflare": the person signs in to Cloudflare in their browser and clicks
//! Allow, and the app gets a short-lived token to make the bucket (r2.rs) and the tunnel
//! (tunnel.rs) with. This is OAuth with PKCE, as Cloudflare asks of desktop apps: no
//! secret ships in the app, and the answer comes back to a port on this computer only.
//!
//! The token stays in memory for this run of the app and is never written down.

use std::time::Duration;

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use crate::NAME;

/// takewon's OAuth app in Cloudflare (a public value: PKCE apps have no secret).
pub const CLIENT_ID: &str = "f4be911648aa85c10353e0ed5cee6ff9";
pub const AUTHORIZE: &str = "https://dash.cloudflare.com/oauth2/auth";
pub const TOKEN: &str = "https://dash.cloudflare.com/oauth2/token";
/// Registered with the OAuth app, so it can't change without changing the app too.
pub const PORT: u16 = 53682;
pub const REDIRECT: &str = "http://127.0.0.1:53682/cloudflare/callback";

/// What the app asks for. The bucket, its keys, the tunnel and its names are needed; the
/// AI Gateway and Access are optional on the consent screen.
pub const SCOPES: [&str; 9] = [
    "workers-r2.write",
    "account-api-tokens.write",
    "account-settings.read",
    "argotunnel.write",
    "dns.write",
    "zone.read",
    "aig.run",
    "aig.write",
    "access.write",
];

/// How long to wait for the person to finish in the browser.
const WAIT: Duration = Duration::from_secs(600);

/// One sign-in's secrets: the verifier proves the answer is for this app, the state that it
/// is for this sign-in.
#[derive(Debug, Clone)]
pub struct Pkce {
    pub verifier: String,
    pub challenge: String,
    pub state: String,
}

fn random(bytes: usize) -> String {
    let mut buffer = vec![0u8; bytes];
    getrandom::fill(&mut buffer).expect("the system has randomness");
    URL_SAFE_NO_PAD.encode(buffer)
}

pub fn challenge_for(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

impl Default for Pkce {
    fn default() -> Self {
        let verifier = random(48);
        Pkce {
            challenge: challenge_for(&verifier),
            verifier,
            state: random(24),
        }
    }
}

/// The Cloudflare page the person signs in and clicks Allow on.
pub fn authorize_url(pkce: &Pkce) -> String {
    let mut url = url::Url::parse(AUTHORIZE).expect("a fixed address");
    url.query_pairs_mut()
        .append_pair("response_type", "code")
        .append_pair("client_id", CLIENT_ID)
        .append_pair("redirect_uri", REDIRECT)
        .append_pair("scope", &SCOPES.join(" "))
        .append_pair("state", &pkce.state)
        .append_pair("code_challenge", &pkce.challenge)
        .append_pair("code_challenge_method", "S256");
    url.into()
}

/// Reads the code from the first line of the browser's request to the callback.
pub fn code_from(request_line: &str, state: &str) -> Result<String, String> {
    let path = request_line.split(' ').nth(1).unwrap_or_default();
    let url = url::Url::parse(&format!("http://127.0.0.1{path}"))
        .map_err(|_| "Cloudflare sent back something unexpected. Try again.".to_string())?;
    let value = |name: &str| {
        url.query_pairs()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.into_owned())
    };
    if value("error").is_some() {
        return Err(
            "Cloudflare didn't connect: Allow wasn't clicked. Try again, or enter the keys yourself."
                .to_string(),
        );
    }
    if value("state").as_deref() != Some(state) {
        return Err("That answer wasn't for this sign-in. Try again.".into());
    }
    value("code")
        .filter(|code| !code.is_empty())
        .ok_or_else(|| "Cloudflare sent back something unexpected. Try again.".into())
}

const DONE_PAGE: &str = "<!doctype html><meta charset=utf-8><title>takewon</title>\
<body style=\"font:16px system-ui;margin:4rem auto;max-width:28rem;text-align:center\">\
<h1 style=\"font-size:1.4rem\">Cloudflare is connected</h1>\
<p>You can close this tab and go back to takewon.</p></body>";

/// Waits on the callback port for the browser to come back, and answers it with a page that
/// says to go back to the app.
pub async fn wait_for_code(listener: TcpListener, state: &str) -> Result<String, String> {
    let wait = async {
        loop {
            let (mut socket, _) = listener
                .accept()
                .await
                .map_err(|_| format!("{NAME} stopped waiting for Cloudflare. Try again."))?;
            let mut buffer = vec![0u8; 8192];
            let read = socket.read(&mut buffer).await.unwrap_or(0);
            let text = String::from_utf8_lossy(&buffer[..read]).to_string();
            let line = text.lines().next().unwrap_or_default().to_string();
            // Browsers also ask for /favicon.ico; only the callback counts.
            if !line.contains("/cloudflare/callback") {
                let _ = socket
                    .write_all(
                        b"HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
                    )
                    .await;
                continue;
            }
            let result = code_from(&line, state);
            let page = match &result {
                Ok(_) => DONE_PAGE.to_string(),
                Err(problem) => format!(
                    "<!doctype html><meta charset=utf-8><body style=\"font:16px system-ui;margin:4rem auto;max-width:28rem\"><p>{problem}</p></body>"
                ),
            };
            let reply = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: text/html; charset=utf-8\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{page}",
                page.len()
            );
            let _ = socket.write_all(reply.as_bytes()).await;
            return result;
        }
    };
    tokio::time::timeout(WAIT, wait)
        .await
        .map_err(|_| "Cloudflare sign-in took too long. Try again.".to_string())?
}

#[derive(Deserialize)]
struct Granted {
    access_token: String,
}

/// Trades the code for the token.
pub async fn exchange(token_url: &str, code: &str, verifier: &str) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|_| format!("{NAME} couldn't start a connection on this computer."))?;
    let response = client
        .post(token_url)
        .form(&[
            ("grant_type", "authorization_code"),
            ("code", code),
            ("client_id", CLIENT_ID),
            ("redirect_uri", REDIRECT),
            ("code_verifier", verifier),
        ])
        .send()
        .await
        .map_err(|_| "Couldn't reach Cloudflare. Check this computer's connection.".to_string())?;
    if !response.status().is_success() {
        return Err("Cloudflare didn't accept the sign-in. Try again.".into());
    }
    let granted: Granted = response
        .json()
        .await
        .map_err(|_| format!("Cloudflare gave an answer {NAME} didn't understand."))?;
    Ok(granted.access_token)
}

/// Opens the port first (so a busy port fails before the browser opens), then the
/// browser, then waits and trades the code for a token.
pub async fn sign_in(open: impl FnOnce(&str) -> Result<(), String>) -> Result<String, String> {
    let listener = TcpListener::bind(("127.0.0.1", PORT)).await.map_err(|_| {
        format!("Port {PORT} on this computer is busy, so {NAME} can't hear back from Cloudflare. Close the app using it, or enter the keys yourself.")
    })?;
    let pkce = Pkce::default();
    open(&authorize_url(&pkce))?;
    let code = wait_for_code(listener, &pkce.state).await?;
    exchange(TOKEN, &code, &pkce.verifier).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn makes_a_fresh_s256_challenge_each_time() {
        // RFC 7636's example pair.
        assert_eq!(
            challenge_for("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
        let (one, two) = (Pkce::default(), Pkce::default());
        assert_ne!(one.verifier, two.verifier);
        assert_ne!(one.state, two.state);
        assert!(one.verifier.len() >= 43, "PKCE needs 43 characters or more");
        assert_eq!(one.challenge, challenge_for(&one.verifier));
    }

    #[test]
    fn asks_cloudflare_for_a_code_with_pkce_and_every_scope() {
        let pkce = Pkce::default();
        let url = url::Url::parse(&authorize_url(&pkce)).unwrap();
        assert_eq!(url.host_str(), Some("dash.cloudflare.com"));
        let pairs: std::collections::HashMap<_, _> = url.query_pairs().into_owned().collect();
        assert_eq!(pairs["response_type"], "code");
        assert_eq!(pairs["client_id"], CLIENT_ID);
        assert_eq!(pairs["redirect_uri"], REDIRECT);
        assert_eq!(pairs["code_challenge"], pkce.challenge);
        assert_eq!(pairs["code_challenge_method"], "S256");
        assert_eq!(pairs["state"], pkce.state);
        for scope in SCOPES {
            assert!(pairs["scope"].split(' ').any(|s| s == scope), "{scope}");
        }
        assert!(REDIRECT.contains(&PORT.to_string()));
    }

    #[test]
    fn takes_the_code_only_for_this_sign_in() {
        let line = "GET /cloudflare/callback?code=abc&state=s1 HTTP/1.1";
        assert_eq!(code_from(line, "s1").unwrap(), "abc");
        assert!(code_from(line, "other")
            .unwrap_err()
            .contains("wasn't for this sign-in"));
        let refused = "GET /cloudflare/callback?error=access_denied&state=s1 HTTP/1.1";
        assert!(code_from(refused, "s1")
            .unwrap_err()
            .contains("Allow wasn't clicked"));
        assert!(code_from("GET /cloudflare/callback?state=s1 HTTP/1.1", "s1").is_err());
    }

    #[tokio::test]
    async fn hears_the_browser_come_back_and_says_to_return_to_the_app() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let waiting = tokio::spawn(async move { wait_for_code(listener, "s1").await });
        let get = |path: &'static str| async move {
            let mut socket = tokio::net::TcpStream::connect(("127.0.0.1", port))
                .await
                .unwrap();
            socket
                .write_all(format!("GET {path} HTTP/1.1\r\nhost: x\r\n\r\n").as_bytes())
                .await
                .unwrap();
            let mut answer = String::new();
            socket.read_to_string(&mut answer).await.unwrap();
            answer
        };
        assert!(get("/favicon.ico").await.starts_with("HTTP/1.1 404"));
        let page = get("/cloudflare/callback?code=the-code&state=s1").await;
        assert!(page.contains("Cloudflare is connected"));
        assert_eq!(waiting.await.unwrap().unwrap(), "the-code");
    }

    #[tokio::test]
    async fn trades_the_code_and_verifier_for_a_token() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buffer = vec![0u8; 8192];
            let read = socket.read(&mut buffer).await.unwrap();
            let request = String::from_utf8_lossy(&buffer[..read]).to_string();
            let body = r#"{"access_token":"cf-token","token_type":"bearer","expires_in":3600}"#;
            let reply = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
            socket.write_all(reply.as_bytes()).await.unwrap();
            request
        });
        let token = exchange(
            &format!("http://{address}/oauth2/token"),
            "the-code",
            "the-verifier",
        )
        .await
        .unwrap();
        assert_eq!(token, "cf-token");
        let request = server.await.unwrap();
        for part in [
            "grant_type=authorization_code",
            "code=the-code",
            "code_verifier=the-verifier",
            &format!("client_id={CLIENT_ID}"),
        ] {
            assert!(request.contains(part), "{part}");
        }
    }
}
