//! Encrypted connections between the user's own devices, with the Noise protocol. Every device has a pair of keys. Two
//! devices learn each other's public key once, with a code that the user carries from one screen to the other. After
//! that, each accepts only devices that it knows.

mod find;

pub use find::{PORT, Search, answer_search, own_address, search};

use sha2::{Digest, Sha256};
use snow::{Builder, HandshakeState, TransportState};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::time::timeout;

pub type Result<T> = std::result::Result<T, String>;

/// For devices that see each other for the first time. The code is mixed into the keys.
const NEW: &str = "Noise_XXpsk3_25519_ChaChaPoly_BLAKE2s";
/// For devices that know each other. The caller proves who it is with its first message.
const KNOWN: &str = "Noise_IK_25519_ChaChaPoly_BLAKE2s";
const IS_NEW: u8 = 1;
const IS_KNOWN: u8 = 2;
const GREETING: Duration = Duration::from_secs(10);
/// How long a device may be silent in the middle of a conversation.
const PATIENCE: Duration = Duration::from_secs(30);
/// What fits in one Noise message, next to its proof and the byte that tells whether more follows.
const PIECE: usize = 65_535 - 16 - 1;
const LARGEST: usize = 40 * 1024 * 1024;

#[derive(Clone)]
pub struct Keys {
    pub private: Vec<u8>,
    pub public: Vec<u8>,
}

fn noise(error: snow::Error) -> String {
    match error {
        snow::Error::Decrypt => "The other device could not prove who it is.".into(),
        error => format!("The encryption failed: {error}"),
    }
}
fn network(error: std::io::Error) -> String {
    format!("The connection to the other device ended: {error}")
}
fn builder<'a>(pattern: &str) -> Builder<'a> {
    Builder::new(pattern.parse().expect("the pattern is a constant"))
}

pub fn new_keys() -> Result<Keys> {
    let pair = builder(KNOWN).generate_keypair().map_err(noise)?;
    Ok(Keys { private: pair.private, public: pair.public })
}

/// Bytes that nobody can guess.
pub(crate) fn random() -> Result<[u8; 32]> {
    Ok(Sha256::digest(new_keys()?.private).into())
}

/// Without letters that look like others.
const LETTERS: &[u8; 32] = b"ABCDEFGHJKMNPQRSTVWXYZ0123456789";

/// A code with 50 random bits. It is only good for a short time and a few tries, so nobody can find it by guessing.
pub fn new_code() -> Result<String> {
    let mut code: String = random()?[..10].iter().map(|byte| char::from(LETTERS[usize::from(byte % 32)])).collect();
    code.insert(5, '-');
    Ok(code)
}

fn secret(code: &str) -> [u8; 32] {
    let plain: String = code.chars().filter(char::is_ascii_alphanumeric).map(|c| c.to_ascii_uppercase()).collect();
    // What people type instead of the letters that are left out.
    let plain = plain.replace('O', "0").replace(['I', 'L'], "1");
    Sha256::digest(format!("Stella device link {plain}")).into()
}

/// A short name for a device that others can't choose freely.
pub fn id(public: &[u8]) -> String {
    Sha256::digest(public)[..8].iter().map(|byte| format!("{byte:02x}")).collect()
}

/// An encrypted connection to a device that has proved who it is.
pub struct Line {
    stream: TcpStream,
    noise: TransportState,
    /// The other device's public key.
    pub them: Vec<u8>,
}

async fn write(stream: &mut TcpStream, bytes: &[u8]) -> Result<()> {
    let mut all = (bytes.len() as u16).to_be_bytes().to_vec();
    all.extend_from_slice(bytes);
    timeout(PATIENCE, stream.write_all(&all)).await.map_err(|_| "The other device doesn't answer any more.")?.map_err(network)
}

async fn read(stream: &mut TcpStream) -> Result<Vec<u8>> {
    let silent = |_| "The other device doesn't answer any more.".to_string();
    let length = timeout(PATIENCE, stream.read_u16()).await.map_err(silent)?.map_err(network)?;
    let mut bytes = vec![0; usize::from(length)];
    timeout(PATIENCE, stream.read_exact(&mut bytes)).await.map_err(silent)?.map_err(network)?;
    Ok(bytes)
}

/// Exchanges the messages of a greeting, until both sides have the keys.
async fn greet(mut stream: TcpStream, mut state: HandshakeState) -> Result<Line> {
    let mut buffer = vec![0; 65_535];
    while !state.is_handshake_finished() {
        if state.is_my_turn() {
            let length = state.write_message(&[], &mut buffer).map_err(noise)?;
            write(&mut stream, &buffer[..length]).await?;
        } else {
            let message = read(&mut stream).await?;
            state.read_message(&message, &mut buffer).map_err(noise)?;
        }
    }
    let them = state.get_remote_static().ok_or("The other device has no key.")?.to_vec();
    Ok(Line { stream, noise: state.into_transport_mode().map_err(noise)?, them })
}

async fn soon<T>(work: impl Future<Output = Result<T>>) -> Result<T> {
    timeout(GREETING, work).await.map_err(|_| "The other device took too long.")?
}

/// Calls a device that shows a code. The first answer over the line proves that it knows the code too.
pub async fn meet(mut stream: TcpStream, keys: &Keys, code: &str) -> Result<Line> {
    soon(async {
        stream.write_u8(IS_NEW).await.map_err(network)?;
        let secret = secret(code);
        let state = builder(NEW).local_private_key(&keys.private).and_then(|b| b.psk(3, &secret)).and_then(Builder::build_initiator).map_err(noise)?;
        greet(stream, state).await
    })
    .await
}

/// Calls a device whose public key is known.
pub async fn call(mut stream: TcpStream, keys: &Keys, them: &[u8]) -> Result<Line> {
    soon(async {
        stream.write_u8(IS_KNOWN).await.map_err(network)?;
        let state = builder(KNOWN).local_private_key(&keys.private).and_then(|b| b.remote_public_key(them)).and_then(Builder::build_initiator).map_err(noise)?;
        greet(stream, state).await
    })
    .await
}

/// How a call was answered.
pub enum Caller {
    /// The caller has a key. Whether that key is welcome is for the app to decide.
    Known(Line),
    /// The caller knows the code.
    New(Line),
    /// The caller tried a wrong code.
    Wrong,
}

/// Answers a call. `code` is the one that is on the screen now.
pub async fn answer(mut stream: TcpStream, keys: &Keys, code: Option<&str>) -> Result<Caller> {
    soon(async {
        match (stream.read_u8().await.map_err(network)?, code) {
            (IS_KNOWN, _) => {
                let state = builder(KNOWN).local_private_key(&keys.private).and_then(Builder::build_responder).map_err(noise)?;
                greet(stream, state).await.map(Caller::Known)
            }
            (IS_NEW, Some(code)) => {
                let secret = secret(code);
                let state = builder(NEW).local_private_key(&keys.private).and_then(|b| b.psk(3, &secret)).and_then(Builder::build_responder).map_err(noise)?;
                Ok(greet(stream, state).await.map_or(Caller::Wrong, Caller::New))
            }
            (IS_NEW, None) => Err("No code is shown now.".into()),
            _ => Err("This is not a Stella.".into()),
        }
    })
    .await
}

impl Line {
    pub fn address(&self) -> Option<std::net::IpAddr> {
        self.stream.peer_addr().ok().map(|address| address.ip())
    }

    pub async fn send(&mut self, message: &[u8]) -> Result<()> {
        let mut buffer = vec![0; 65_535];
        let mut pieces = message.chunks(PIECE).peekable();
        loop {
            let piece = pieces.next().unwrap_or_default();
            let more = pieces.peek().is_some();
            let mut plain = Vec::with_capacity(piece.len() + 1);
            plain.push(u8::from(more));
            plain.extend_from_slice(piece);
            let length = self.noise.write_message(&plain, &mut buffer).map_err(noise)?;
            write(&mut self.stream, &buffer[..length]).await?;
            if !more {
                return Ok(());
            }
        }
    }

    pub async fn receive(&mut self) -> Result<Vec<u8>> {
        let mut message = Vec::new();
        let mut buffer = vec![0; 65_535];
        loop {
            let secret = read(&mut self.stream).await?;
            let length = self.noise.read_message(&secret, &mut buffer).map_err(noise)?;
            let (more, piece) = buffer[..length].split_first().ok_or("The other device sent nothing.")?;
            message.extend_from_slice(piece);
            if message.len() > LARGEST {
                return Err("The other device sent too much.".into());
            }
            if *more == 0 {
                return Ok(message);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    /// Two ends of a connection.
    async fn pair() -> (TcpStream, TcpStream) {
        let server = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = server.local_addr().unwrap();
        let (caller, answerer) = tokio::join!(TcpStream::connect(address), server.accept());
        (caller.unwrap(), answerer.unwrap().0)
    }

    #[tokio::test]
    async fn devices_meet_with_a_code_and_know_each_other_later() {
        let (a, b) = (new_keys().unwrap(), new_keys().unwrap());
        let code = new_code().unwrap();
        assert_eq!(code.len(), 11);
        let (left, right) = pair().await;
        // Typed in small letters and without the line.
        let typed = code.to_lowercase().replace('-', " ");
        let (line, caller) = tokio::join!(meet(left, &a, &typed), answer(right, &b, Some(&code)));
        let (mut line, Caller::New(mut other)) = (line.unwrap(), caller.unwrap()) else { panic!("the code is right") };
        assert_eq!((&line.them, &other.them), (&b.public, &a.public));
        let large = vec![7; 200_000];
        let (sent, received) = tokio::join!(line.send(&large), other.receive());
        sent.unwrap();
        assert!(received.unwrap() == large);
        other.send(b"").await.unwrap();
        assert!(line.receive().await.unwrap().is_empty());

        let (left, right) = pair().await;
        let (line, caller) = tokio::join!(call(left, &a, &b.public), answer(right, &b, None));
        let (mut line, Caller::Known(mut other)) = (line.unwrap(), caller.unwrap()) else { panic!("the key is right") };
        assert_eq!(other.them, a.public);
        line.send(b"hello").await.unwrap();
        assert_eq!(other.receive().await.unwrap(), b"hello");
    }

    #[tokio::test]
    async fn a_wrong_code_or_key_leads_nowhere() {
        let (a, b, c) = (new_keys().unwrap(), new_keys().unwrap(), new_keys().unwrap());
        let (left, right) = pair().await;
        let (line, caller) = tokio::join!(meet(left, &a, "AAAAA-AAAAA"), answer(right, &b, Some("BBBBB-BBBBB")));
        assert!(matches!(caller, Ok(Caller::Wrong)));
        // The caller only finds out with the first answer.
        assert!(line.unwrap().receive().await.is_err());

        let (left, right) = pair().await;
        let (line, caller) = tokio::join!(meet(left, &a, "AAAAA-AAAAA"), answer(right, &b, None));
        assert!(line.is_err() && caller.is_err());

        // Someone else answers under the address of a known device.
        let (left, right) = pair().await;
        let (line, caller) = tokio::join!(call(left, &a, &b.public), answer(right, &c, None));
        assert!(line.is_err() && caller.is_err());

        let (mut left, right) = pair().await;
        left.write_all(b"GET / HTTP/1.1\r\n\r\n").await.unwrap();
        assert!(answer(right, &b, None).await.is_err());
    }
}
