//! Finds devices in the same network, by asking all of them. An answer doesn't tell strangers who a device is: only who
//! knows its public key can recognise it.

use crate::{Result, random};
use sha2::{Digest, Sha256};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::Duration;
use tokio::net::UdpSocket;
use tokio::time::{Instant, timeout_at};

/// Nothing well known uses this one.
pub const PORT: u16 = 47_290;
const ASK: &[u8] = b"Stella?1";
const HERE: &[u8] = b"Stella!1";
const NONCE: usize = 16;
const MARK: usize = 16;

fn mark(nonce: &[u8], public: &[u8]) -> [u8; MARK] {
    let mut hash = Sha256::new();
    hash.update(nonce);
    hash.update(public);
    let whole: [u8; 32] = hash.finalize().into();
    whole[..MARK].try_into().expect("the length is a constant")
}

/// The answer to a message that came to the port of Stella. None if it isn't a question.
/// `port` is where this device takes calls, `code` whether it shows a code now.
pub fn answer_search(question: &[u8], public: &[u8], port: u16, code: bool) -> Option<Vec<u8>> {
    let nonce = question.strip_prefix(ASK).filter(|nonce| nonce.len() == NONCE)?;
    let mut answer = HERE.to_vec();
    answer.extend_from_slice(&port.to_be_bytes());
    answer.push(u8::from(code));
    answer.extend_from_slice(&mark(nonce, public));
    Some(answer)
}

#[derive(Clone, Copy)]
pub enum Search<'a> {
    /// The device with this public key.
    Known(&'a [u8]),
    /// All devices that show a code.
    WithCode,
}

/// Where the devices take calls. Ends as soon as a known one is found. `to` is the address of the whole network.
pub async fn search(what: Search<'_>, to: SocketAddr, time: Duration) -> Result<Vec<SocketAddr>> {
    let problem = |error: std::io::Error| format!("The local network can't be reached: {error}");
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).await.map_err(problem)?;
    socket.set_broadcast(true).map_err(problem)?;
    let nonce = &random()?[..NONCE];
    let question = [ASK, nonce].concat();
    socket.send_to(&question, to).await.map_err(problem)?;
    let end = Instant::now() + time;
    let mut found = Vec::new();
    let mut buffer = [0; 64];
    while let Ok(read) = timeout_at(end, socket.recv_from(&mut buffer)).await {
        // Windows reports that a device refused the message as an error of the next read.
        let Ok((length, from)) = read else { continue };
        let Some(rest) = buffer[..length].strip_prefix(HERE).filter(|rest| rest.len() == 3 + MARK) else { continue };
        let address = SocketAddr::new(from.ip(), u16::from_be_bytes([rest[0], rest[1]]));
        match what {
            Search::Known(public) if rest[3..] == mark(nonce, public) => return Ok(vec![address]),
            Search::WithCode if rest[2] == 1 && found.len() < 8 && !found.contains(&address) => found.push(address),
            _ => {}
        }
    }
    Ok(found)
}

/// The address of this device in its network. Nothing is sent for this.
pub fn own_address() -> Option<IpAddr> {
    let socket = std::net::UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect((Ipv4Addr::new(10, 255, 255, 255), 9)).or_else(|_| socket.connect((Ipv4Addr::new(192, 168, 255, 255), 9))).ok()?;
    let address = socket.local_addr().ok()?.ip();
    (!address.is_loopback() && !address.is_unspecified()).then_some(address)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_known_device_is_recognised() {
        let socket = UdpSocket::bind("127.0.0.1:0").await.unwrap();
        let to = socket.local_addr().unwrap();
        tokio::spawn(async move {
            let mut buffer = [0; 64];
            while let Ok((length, from)) = socket.recv_from(&mut buffer).await {
                socket.send_to(&answer_search(&buffer[..length], b"key", 1234, true).unwrap(), from).await.unwrap();
            }
        });
        let time = Duration::from_millis(400);
        let there: SocketAddr = "127.0.0.1:1234".parse().unwrap();
        assert_eq!(search(Search::Known(b"key"), to, time).await.unwrap(), [there]);
        assert!(search(Search::Known(b"other"), to, time).await.unwrap().is_empty());
        assert_eq!(search(Search::WithCode, to, time).await.unwrap(), [there]);
        assert!(answer_search(b"Stella?1short", b"key", 1, false).is_none());
    }
}
