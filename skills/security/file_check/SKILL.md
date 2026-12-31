---
name: file_check
description: Reads the hidden facts in a file, such as its author and programs, and asks VirusTotal about it.
keywords: [metadata, exif, who made this file, hidden data, malware, virus, virustotal, suspicious file, is this file safe]
hosts: [www.virustotal.com]
needs: [files, secrets]
key: VirusTotal API key
platforms: [desktop, mobile]
version: 1.0.0
---

# File check

`facts` works without the internet. `scan` sends only a fingerprint (SHA-256) of the file to VirusTotal, never the file. It needs a free key from virustotal.com, which you can enter on the Skills page.
