---
name: tool_building
description: Explains how to build MCP servers, skills and plugins for Stella.
keywords: [mcp server, build an mcp, create a skill, new skill, build a plugin, stella plugin, skill creator]
uses: [files]
platforms: [desktop, mobile]
version: 1.0.0
---

A Stella plugin is a JSON file with: name, description, version, and lists called guides, roles and servers. It never has code.
A guide has name, description, keywords and guide (the instructions, up to 4000 characters). Good keywords are phrases that people really say. A role has name, description, instructions and skills.
Work that needs code belongs in an MCP server: use the official SDK for TypeScript or Python. Few tools with clear names, a description that says when to use each one, simple parameters, short text as the result, and errors that say what to do.
Test: try five real requests, and five that must not trigger it.
Write the whole file. The user installs it on the Hub page.
