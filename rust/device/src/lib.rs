//! What skills can reach on a computer. Every part has its own limits, whatever the model or a skill asks for.

pub mod download;
pub mod fetch;
pub mod files;
pub mod lan;
pub mod mcp;
pub mod system;
pub mod web;

pub type Result<T> = std::result::Result<T, String>;

/// Every connection to the internet starts here.
pub fn client() -> reqwest::ClientBuilder {
    let builder = reqwest::Client::builder();
    #[cfg(target_os = "android")]
    let builder = builder.tls_certs_only(webpki_root_certs::TLS_SERVER_ROOT_CERTS.iter().filter_map(|der| reqwest::Certificate::from_der(der).ok()));
    builder
}
