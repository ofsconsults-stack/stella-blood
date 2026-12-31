---
name: code_review
description: Reviews code for bugs, security and clarity.
keywords: [code review, review this code, review my code, pull request review]
platforms: [desktop, mobile]
version: 1.0.0
---

Report only what matters, the most serious first: wrong results, lost data, security, races and leaks, then speed, then clarity. Skip taste.
For each: where, what goes wrong with a concrete input, and the fix as code.
Check: empty and huge input, errors that are swallowed, off by one, time zones, text built into SQL or shell commands, missing permission checks, secrets, unclosed files, tests that can't fail.
If you are not sure, say so and name the check. If nothing is wrong, say that. End with one line: ready, or not and why.
