//! Makes the bucket the toolkit keeps videos in, on the person's own Cloudflare account,
//! after they connect Cloudflare (cloudflare_login.rs): an R2 bucket, browser uploads
//! allowed on it (CORS), unfinished uploads cleaned up after a day, and keys that can
//! reach only this bucket. The keys are an account token: its id is the access key and the
//! SHA-256 of its value is the secret key, as Cloudflare documents for R2.

use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::stack::Storage;
use crate::tunnel::Cloudflare;
use crate::NAME;

/// The permission that lets the keys read and write files in one bucket.
const ITEM_WRITE: &str = "Workers R2 Storage Bucket Item Write";

#[derive(Deserialize)]
struct Account {
    id: String,
}

#[derive(Deserialize)]
struct Group {
    id: String,
    name: String,
}

#[derive(Deserialize)]
struct Made {
    id: String,
    value: String,
}

/// A bucket name from the copy's name: lowercase letters, numbers and dashes, 3 to 63 long.
pub fn bucket_name(name: &str) -> String {
    let mut clean: String = name
        .trim()
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    clean = clean.trim_matches('-').to_string();
    while clean.contains("--") {
        clean = clean.replace("--", "-");
    }
    let base = if clean.is_empty() {
        NAME.to_lowercase()
    } else {
        clean
    };
    let mut bucket = format!("{base}-videos");
    bucket.truncate(63);
    bucket.trim_end_matches('-').to_string()
}

pub fn secret_key(token_value: &str) -> String {
    Sha256::digest(token_value.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

pub fn endpoint(account: &str) -> String {
    format!("https://{account}.r2.cloudflarestorage.com")
}

/// Every account the person let the app into; the first is used.
pub async fn account(cloudflare: &Cloudflare) -> Result<String, String> {
    let accounts: Vec<Account> = cloudflare
        .call(reqwest::Method::GET, "/accounts?per_page=50", None)
        .await?;
    accounts
        .into_iter()
        .next()
        .map(|account| account.id)
        .ok_or_else(|| "This Cloudflare login has no account to make the bucket in.".into())
}

/// Makes the bucket (or uses it again), sets it up, and makes keys for it.
pub async fn make(cloudflare: &Cloudflare, account: &str, name: &str) -> Result<Storage, String> {
    let bucket = bucket_name(name);
    let buckets = format!("/accounts/{account}/r2/buckets");
    let made: Result<Value, String> = cloudflare
        .call(
            reqwest::Method::POST,
            &buckets,
            Some(json!({ "name": bucket })),
        )
        .await;
    if let Err(problem) = made {
        // Made on an earlier try: use it again. Anything else (R2 not turned on yet, no
        // card on the account) is what Cloudflare said.
        let there: Result<Value, String> = cloudflare
            .call(reqwest::Method::GET, &format!("{buckets}/{bucket}"), None)
            .await;
        if there.is_err() {
            let said = problem
                .strip_prefix("Cloudflare said: ")
                .unwrap_or("")
                .trim();
            return Err(format!(
                "Cloudflare didn't make the bucket.{}{} Turn on R2 in your Cloudflare dashboard (it asks for a card, even for the free 10 GB), then try again.",
                if said.is_empty() { "" } else { " It said: " },
                said
            ));
        }
    }
    let _: Value = cloudflare
        .call(
            reqwest::Method::PUT,
            &format!("{buckets}/{bucket}/cors"),
            Some(json!({ "rules": [{
                "allowed": {
                    "methods": ["GET", "PUT", "POST", "HEAD"],
                    "origins": ["*"],
                    "headers": ["*"],
                },
                "exposeHeaders": ["ETag"],
                "maxAgeSeconds": 3600,
            }] })),
        )
        .await?;
    let _: Value = cloudflare
        .call(
            reqwest::Method::PUT,
            &format!("{buckets}/{bucket}/lifecycle"),
            Some(json!({ "rules": [{
                "id": "Clean up unfinished uploads",
                "enabled": true,
                "conditions": { "prefix": "" },
                "abortMultipartUploadsTransition": {
                    // 7 days, so "Carry on" in the Library can still finish a stopped upload.
                    "condition": { "type": "Age", "maxAge": 604800 },
                },
            }] })),
        )
        .await?;
    let groups: Vec<Group> = cloudflare
        .call(
            reqwest::Method::GET,
            &format!("/accounts/{account}/tokens/permission_groups"),
            None,
        )
        .await?;
    let group = groups
        .into_iter()
        .find(|group| group.name == ITEM_WRITE)
        .ok_or_else(|| format!("Cloudflare didn't offer the bucket permission {NAME} needs. Enter the keys yourself."))?;
    let token: Made = cloudflare
        .call(
            reqwest::Method::POST,
            &format!("/accounts/{account}/tokens"),
            Some(json!({
                "name": format!("{NAME} {bucket}"),
                "policies": [{
                    "effect": "allow",
                    "resources": {
                        format!("com.cloudflare.edge.r2.bucket.{account}_default_{bucket}"): "*",
                    },
                    "permission_groups": [{ "id": group.id }],
                }],
            })),
        )
        .await?;
    Ok(Storage {
        endpoint: endpoint(account),
        bucket,
        access_key: token.id,
        secret_key: secret_key(&token.value),
        region: String::new(),
        public_url: String::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tunnel::tests::{fake, ok};

    #[test]
    fn names_the_bucket_after_the_copy() {
        assert_eq!(bucket_name("Studio"), "studio-videos");
        assert_eq!(bucket_name("  My  Show!! "), "my-show-videos");
        assert_eq!(bucket_name(""), format!("{}-videos", NAME.to_lowercase()));
        assert!(bucket_name(&"a".repeat(90)).len() <= 63);
    }

    #[test]
    fn turns_a_token_into_s3_keys_as_cloudflare_documents() {
        // sha256("abc")
        assert_eq!(
            secret_key("abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(endpoint("acc1"), "https://acc1.r2.cloudflarestorage.com");
    }

    fn cloudflare_side(request: &str, _body: &Value) -> (u16, Value) {
        match request {
            "GET /accounts?per_page=50" => ok(json!([{ "id": "acc1", "name": "Mine" }])),
            "POST /accounts/acc1/r2/buckets" => ok(json!({ "name": "studio-videos" })),
            "PUT /accounts/acc1/r2/buckets/studio-videos/cors" => ok(json!({})),
            "PUT /accounts/acc1/r2/buckets/studio-videos/lifecycle" => ok(json!({})),
            "GET /accounts/acc1/tokens/permission_groups" => ok(json!([
                { "id": "g-read", "name": "Workers R2 Storage Bucket Item Read" },
                { "id": "g-write", "name": "Workers R2 Storage Bucket Item Write" },
            ])),
            "POST /accounts/acc1/tokens" => ok(json!({ "id": "key-id", "value": "abc" })),
            _ => (
                404,
                json!({ "success": false, "errors": [{ "code": 1, "message": "no" }] }),
            ),
        }
    }

    #[tokio::test]
    async fn makes_the_bucket_lets_browsers_upload_and_gives_keys_for_it_only() {
        let (base, log) = fake(cloudflare_side).await;
        let cloudflare = Cloudflare::new(&base, "cf-token").unwrap();
        let account = account(&cloudflare).await.unwrap();
        let storage = make(&cloudflare, &account, "Studio").await.unwrap();
        assert_eq!(
            storage,
            Storage {
                endpoint: "https://acc1.r2.cloudflarestorage.com".into(),
                bucket: "studio-videos".into(),
                access_key: "key-id".into(),
                secret_key: secret_key("abc"),
                region: String::new(),
                public_url: String::new(),
            }
        );
        let log = log.lock().unwrap().join("\n");
        assert!(
            log.contains(r#""methods":["GET","PUT","POST","HEAD"]"#),
            "{log}"
        );
        assert!(log.contains("abortMultipartUploadsTransition"), "{log}");
        assert!(
            log.contains(r#""com.cloudflare.edge.r2.bucket.acc1_default_studio-videos":"*""#),
            "{log}"
        );
        assert!(
            log.contains(r#""permission_groups":[{"id":"g-write"}]"#),
            "{log}"
        );
    }

    fn already_made(request: &str, body: &Value) -> (u16, Value) {
        match request {
            "POST /accounts/acc1/r2/buckets" => (
                409,
                json!({ "success": false, "errors": [{ "code": 10004, "message": "The bucket you tried to create already exists." }] }),
            ),
            "GET /accounts/acc1/r2/buckets/studio-videos" => ok(json!({ "name": "studio-videos" })),
            _ => cloudflare_side(request, body),
        }
    }

    #[tokio::test]
    async fn uses_the_bucket_again_when_it_was_made_before() {
        let (base, _) = fake(already_made).await;
        let cloudflare = Cloudflare::new(&base, "cf-token").unwrap();
        let storage = make(&cloudflare, "acc1", "Studio").await.unwrap();
        assert_eq!(storage.bucket, "studio-videos");
    }

    fn no_r2(request: &str, body: &Value) -> (u16, Value) {
        match request {
            "POST /accounts/acc1/r2/buckets" => (
                403,
                json!({ "success": false, "errors": [{ "code": 10042, "message": "Please enable R2 through the Cloudflare Dashboard." }] }),
            ),
            _ => cloudflare_side(request, body),
        }
    }

    #[tokio::test]
    async fn says_to_turn_on_r2_when_the_account_has_not() {
        let (base, _) = fake(no_r2).await;
        let cloudflare = Cloudflare::new(&base, "cf-token").unwrap();
        let problem = make(&cloudflare, "acc1", "Studio").await.unwrap_err();
        assert!(problem.contains("Turn on R2"), "{problem}");
    }
}
