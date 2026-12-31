//! What skills can reach on a computer. Every part has its own limits, whatever the model or a skill asks for.

pub mod files;
pub mod lan;
pub mod mcp;
pub mod system;
pub mod web;

pub type Result<T> = std::result::Result<T, String>;
