---
name: domain
description: Looks up who runs a domain, when it expires, and its mail and web records.
keywords: [domain, whois, dns, mx record, nameserver, spf, dmarc, who owns, certificate]
hosts: [dns.google]
needs: [web]
platforms: [desktop, mobile]
version: 1.0.0
---

# Domain

Reads public records only (DNS and RDAP). It never touches the server itself.
