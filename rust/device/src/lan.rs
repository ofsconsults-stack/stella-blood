//! Devices on the user's own network, such as lights and plugs.

use crate::Result;
use serde::Serialize;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UdpSocket};
use tokio::time::{Instant, timeout, timeout_at};

const LARGEST: usize = 1024 * 1024;

#[derive(Serialize)]
pub struct Reply {
    pub host: String,
    pub data: Vec<u8>,
}

/// Addresses that only exist inside a home or office. Not this computer, whose own services trust it.
/// This device or the home network, where plain http is good enough.
pub fn is_near(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(ip) => ip.is_loopback() || at_home(address),
        IpAddr::V6(ip) => ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local(),
    }
}

fn at_home(address: IpAddr) -> bool {
    matches!(address, IpAddr::V4(ip) if ip.is_private() || ip.is_link_local())
}

/// Sends bytes and returns the reply, which ends when the device closes the connection or falls silent.
pub async fn tcp(host: &str, port: u16, data: &[u8]) -> Result<Vec<u8>> {
    let address: IpAddr = host.parse().map_err(|_| format!("{host} is not an address on your network."))?;
    if !at_home(address) {
        return Err(format!("{host} is not on your network."));
    }
    exchange(SocketAddr::new(address, port), data).await
}

async fn exchange(address: SocketAddr, data: &[u8]) -> Result<Vec<u8>> {
    let silent = || format!("{} doesn't answer. Is it switched on?", address.ip());
    let mut stream = timeout(Duration::from_secs(4), TcpStream::connect(address)).await.map_err(|_| silent())?.map_err(|_| silent())?;
    stream.write_all(data).await.map_err(|error| error.to_string())?;
    let mut reply = Vec::new();
    let mut part = [0; 8192];
    let mut patience = Duration::from_secs(4);
    while let Ok(Ok(length @ 1..)) = timeout(patience, stream.read(&mut part)).await {
        reply.extend_from_slice(&part[..length]);
        if reply.len() > LARGEST {
            return Err(format!("{} sent too much.", address.ip()));
        }
        patience = Duration::from_millis(400);
    }
    if reply.is_empty() { Err(silent()) } else { Ok(reply) }
}

/// Asks all devices, and collects their replies for a while.
pub async fn broadcast(port: u16, data: &[u8], milliseconds: u64) -> Result<Vec<Reply>> {
    let problem = |error: std::io::Error| format!("The local network can't be reached: {error}");
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).await.map_err(problem)?;
    socket.set_broadcast(true).map_err(problem)?;
    socket.send_to(data, (Ipv4Addr::BROADCAST, port)).await.map_err(problem)?;
    let end = Instant::now() + Duration::from_millis(milliseconds.min(10_000));
    let mut replies: Vec<Reply> = Vec::new();
    let mut part = vec![0; 65_536];
    while replies.len() < 200 {
        match timeout_at(end, socket.recv_from(&mut part)).await {
            Err(_) => break,
            Ok(Ok((length, from))) if at_home(from.ip()) => replies.push(Reply { host: from.ip().to_string(), data: part[..length].to_vec() }),
            // Windows reports that a device refused the message as an error of the next read.
            Ok(_) => {}
        }
    }
    Ok(replies)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn only_the_home_network() {
        for host in ["8.8.8.8", "127.0.0.1", "example.com", "::1", "0.0.0.0", "169.254.169.254.nip.io"] {
            assert!(tcp(host, 80, b"x").await.unwrap_err().contains("network"), "{host}");
        }
        assert!(at_home("192.168.1.20".parse().unwrap()) && at_home("10.0.0.5".parse().unwrap()));
    }

    #[tokio::test]
    async fn a_reply_in_two_parts_arrives_whole() {
        let server = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = server.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut stream, _) = server.accept().await.unwrap();
            let mut question = [0; 5];
            stream.read_exact(&mut question).await.unwrap();
            stream.write_all(b"first ").await.unwrap();
            tokio::time::sleep(Duration::from_millis(50)).await;
            stream.write_all(b"second").await.unwrap();
            // The connection stays open, as with real devices.
            tokio::time::sleep(Duration::from_secs(5)).await;
        });
        assert_eq!(exchange(address, b"hello").await.unwrap(), b"first second");
    }
}
