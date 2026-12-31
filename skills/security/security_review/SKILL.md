---
name: security_review
description: Finds threats to a system and hardens it.
keywords: [threat model, stride, security audit, harden, hardening, security review, secure my, security architecture, owasp]
uses: [vulnerabilities]
platforms: [desktop, mobile]
version: 1.0.0
---

Draw the parts, the data and where trust changes. For each crossing ask: can someone pretend to be another, change data, deny an action, read secrets, stop the service or gain rights?
Rate by likelihood and damage. For the top five, name the attack in one line, what stops it today, and the fix.
Basics that prevent most attacks: updates, two-factor sign-in, least rights, tested backups kept apart, input checked on the server, secrets in a store, logs somebody reads.
Use your tool for known holes in the versions the user names. Say what you could not check.
