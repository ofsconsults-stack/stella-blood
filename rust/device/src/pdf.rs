//! Reads the text of PDF files.

use crate::Result;

/// Takes a moment for long files. Scans have no text, only pictures of it.
pub fn text(bytes: &[u8]) -> Result<String> {
    if !bytes.starts_with(b"%PDF") {
        return Err("This is not a PDF file.".into());
    }
    // The library gives up on some damaged files with a panic.
    let read = std::panic::catch_unwind(|| pdf_extract::extract_text_from_mem(bytes));
    let text = read.ok().and_then(std::result::Result::ok).ok_or("This PDF can't be read. It may be damaged or have a password.")?;
    // Pages are laid out with many spaces and empty lines.
    let lines: Vec<String> = text.lines().map(|line| line.split_whitespace().collect::<Vec<_>>().join(" ")).collect();
    let mut plain = String::new();
    for (i, line) in lines.iter().enumerate() {
        if !line.is_empty() || (i > 0 && !lines[i - 1].is_empty()) {
            plain.push_str(line);
            plain.push('\n');
        }
    }
    let plain = plain.trim().to_string();
    if plain.is_empty() { Err("This PDF has no text. It is probably a scan, which is a picture.".into()) } else { Ok(plain) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pdf_has_text() {
        // Made by skills/lib/pdf.ts, so this also checks what Stella writes.
        let text = text(include_bytes!("../tests/hello.pdf")).unwrap();
        assert!(text.contains("Hello from Stella") && text.contains("Été à Zürich"), "{text}");
    }

    #[test]
    fn other_files_are_refused() {
        assert!(super::text(b"hello").is_err());
        assert!(super::text(b"%PDF-1.4 and nothing else").is_err());
    }
}
