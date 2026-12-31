//! Reads pages of the public internet. Never the user's own network: a page could name an address there.

use crate::{Result, client};
use reqwest::{Client, Url, redirect::Policy};
use serde::Serialize;
use std::net::IpAddr;
use std::time::Duration;

const LARGEST: usize = 2 * 1024 * 1024;

#[derive(Serialize)]
pub struct Page {
    /// Where the page was in the end, after redirects.
    pub url: String,
    pub kind: String,
    pub text: String,
}

fn public(address: IpAddr) -> bool {
    match address.to_canonical() {
        IpAddr::V4(ip) => {
            let [a, b, c, _] = ip.octets();
            !(ip.is_private() || ip.is_loopback() || ip.is_link_local() || ip.is_broadcast() || ip.is_documentation() || ip.is_multicast())
                && a != 0
                && a < 240
                && !(a == 100 && (64..128).contains(&b))
                && !(a == 198 && (18..20).contains(&b))
                && !(a == 192 && b == 0 && c == 0)
        }
        // Only 2000::/3 is given out for the public internet. 2002::/16 and 2001::/32 can hide an IPv4 address.
        IpAddr::V6(ip) => {
            let [a, b, ..] = ip.segments();
            a & 0xe000 == 0x2000 && a != 0x2002 && !(a == 0x2001 && b == 0) && !(a == 0x2001 && b == 0xdb8)
        }
    }
}

/// Looks the name up once and connects to exactly those addresses, so that a second answer can't lead elsewhere.
async fn client_for(url: &Url) -> Result<Client> {
    let host = url.host_str().ok_or("That is not a web address.")?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Only http and https addresses can be read.".into());
    }
    let plain = host.trim_matches(['[', ']']);
    let addresses: Vec<_> = tokio::net::lookup_host((plain, url.port_or_known_default().unwrap_or(443)))
        .await
        .map_err(|_| format!("There is no site at {host}, or this device is offline."))?
        .collect();
    if addresses.is_empty() || !addresses.iter().all(|address| public(address.ip())) {
        return Err(format!("{host} is not on the public internet."));
    }
    client()
        .user_agent("Mozilla/5.0 (compatible; Stella/0.1)")
        .redirect(Policy::none())
        // A proxy would look the name up again.
        .no_proxy()
        .resolve_to_addrs(plain, &addresses)
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|error| error.to_string())
}

pub async fn read(address: &str) -> Result<Page> {
    let mut url = Url::parse(address).map_err(|_| format!("\"{address}\" is not a web address."))?;
    for _ in 0..6 {
        let host = url.host_str().unwrap_or_default().to_string();
        let mut response = client_for(&url).await?.get(url.clone()).send().await.map_err(|error| format!("{host} can't be reached: {}", error.without_url()))?;
        let status = response.status();
        if status.is_redirection() {
            let next = response.headers().get("location").and_then(|value| value.to_str().ok()).ok_or(format!("{host} sent no page."))?;
            url = url.join(next).map_err(|_| format!("{host} led to an address that doesn't work."))?;
            continue;
        }
        if !status.is_success() {
            return Err(format!("{host} answered with error {}.", status.as_u16()));
        }
        let kind = response.headers().get("content-type").and_then(|value| value.to_str().ok()).unwrap_or("text/html").to_lowercase();
        if !["text/", "json", "xml"].iter().any(|part| kind.contains(part)) {
            return Err(format!("That is not a page but a file of the kind {kind}."));
        }
        let mut bytes = Vec::new();
        while let Some(part) = response.chunk().await.map_err(|error| error.without_url().to_string())? {
            bytes.extend_from_slice(&part);
            if bytes.len() >= LARGEST {
                break;
            }
        }
        return Ok(Page { url: url.into(), kind, text: String::from_utf8_lossy(&bytes).into_owned() });
    }
    Err("That address leads in circles.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn the_home_network_stays_private() {
        for address in [
            "http://127.0.0.1/", "http://localhost/", "http://192.168.1.1/", "http://[::1]/", "http://169.254.169.254/latest/meta-data", "http://0.0.0.0/",
            "http://2130706433/", "http://0x7f.1/", "http://[::ffff:10.0.0.1]/", "http://[2002:7f00:1::]/", "http://100.64.0.1/", "file:///etc/passwd", "nothing",
        ] {
            assert!(read(address).await.is_err(), "{address}");
        }
        assert!(public("93.184.215.14".parse().unwrap()) && public("2606:4700::1111".parse().unwrap()));
    }
}
