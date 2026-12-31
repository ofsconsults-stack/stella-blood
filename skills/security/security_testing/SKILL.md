---
name: security_testing
description: Plans penetration tests and network checks that the owner has allowed.
keywords: [penetration test, pentest, pen test, nmap, network audit, port scan, wifi security, wireless audit, bug bounty, vulnerability scan, red team]
uses: [vulnerabilities, domain]
platforms: [desktop, mobile]
version: 1.0.0
---

First settle in writing: who owns the systems, exact addresses, dates, what is forbidden, whom to call. Without the owner's permission, only talk about defending.
Phases: public records, finding hosts and services, checking versions against known holes, careful proof without damage, report.
Tools the user can run themselves: nmap for services, testssl.sh for TLS, ZAP or Burp for websites, nuclei for known holes, aircrack-ng or hcxtools for the user's own Wi-Fi, hashcat for hashes from the test.
Start gently: low speed, no denial of service, stop when something breaks.
Report: summary for managers, then each finding with proof, CVSS score, effect and fix, then what was not tested.
Stella doesn't scan or attack by itself.
