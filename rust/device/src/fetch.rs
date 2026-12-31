//! Requests of skills on phones. On computers, Tauri's own plugin does this with the same list of addresses.

use crate::{Result, client};
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use reqwest::{Method, Url, redirect::Policy};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::time::Duration;

const LARGEST: usize = 24 * 1024 * 1024;

#[derive(Deserialize)]
pub struct Request {
    url: String,
    #[serde(default)]
    method: Option<String>,
    #[serde(default)]
    headers: BTreeMap<String, String>,
    #[serde(default)]
    body: Option<String>,
}

#[derive(Serialize)]
pub struct Response {
    status: u16,
    headers: BTreeMap<String, String>,
    /// In Base64.
    body: String,
}

pub async fn fetch(request: Request, allowed: &[String]) -> Result<Response> {
    let url = Url::parse(&request.url).map_err(|_| format!("\"{}\" is not a web address.", request.url))?;
    let host = url.host_str().unwrap_or_default().to_string();
    if url.scheme() != "https" || url.port().is_some() || !allowed.contains(&host) {
        return Err(format!("Skills are not allowed to reach {host}."));
    }
    let method = Method::from_bytes(request.method.as_deref().unwrap_or("GET").as_bytes()).map_err(|_| "That is not a method.")?;
    let lost = |error: reqwest::Error| format!("{host} can't be reached: {}", error.without_url());
    // A redirect could lead to an address that is not allowed.
    let client = client().user_agent("Stella/0.1").redirect(Policy::none()).connect_timeout(Duration::from_secs(15)).timeout(Duration::from_secs(40));
    let mut builder = client.build().map_err(|error| error.to_string())?.request(method, url);
    for (name, value) in &request.headers {
        builder = builder.header(name, value);
    }
    if let Some(body) = request.body {
        builder = builder.body(body);
    }
    let mut response = builder.send().await.map_err(lost)?;
    let headers = response.headers().iter().filter_map(|(name, value)| Some((name.to_string(), value.to_str().ok()?.to_string()))).collect();
    let mut body = Vec::new();
    while let Some(part) = response.chunk().await.map_err(lost)? {
        body.extend_from_slice(&part);
        if body.len() > LARGEST {
            return Err(format!("{host} sent too much."));
        }
    }
    Ok(Response { status: response.status().as_u16(), headers, body: BASE64.encode(body) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn only_listed_addresses_are_reached() {
        let allowed = ["good.example".to_string()];
        for url in ["https://bad.example/", "http://good.example/", "https://good.example:8080/", "https://good.example.bad.example/", "https://good.example@bad.example/", "file:///etc/passwd", "x"] {
            let request = Request { url: url.into(), method: None, headers: BTreeMap::new(), body: None };
            let error = fetch(request, &allowed).await.err().unwrap();
            assert!(error.contains("not allowed") || error.contains("not a web address"), "{url}: {error}");
        }
    }
}
