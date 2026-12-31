---
name: ci_pipelines
description: Sets up automatic builds, tests and releases.
keywords: [ci/cd, github actions, gitlab ci, jenkins, build pipeline, deploy pipeline, dockerfile, devops]
platforms: [desktop, mobile]
version: 1.0.0
---

Order: check style and types, unit tests, build once, tests against the build, release the same build. The fastest checks first, independent jobs at the same time.
Pin versions. Cache dependencies by the hash of the lock file. Set time limits.
Give each job only the permissions it needs. Secrets come from the secret store, never from the file, and never reach code from strangers' pull requests.
Releases need a way back that has been tried.
Give the whole file for the system the user names, with comments only where a choice is not obvious.
