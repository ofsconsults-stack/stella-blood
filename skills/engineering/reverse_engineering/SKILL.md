---
name: reverse_engineering
description: Explains how to study software that the user may examine.
keywords: [reverse engineer, reverse engineering, decompile, disassemble, apk analysis, firmware]
uses: [file_check]
platforms: [desktop, mobile]
version: 1.0.0
---

Make sure that the user owns the software or may study it, for example for repair, security or compatibility.
Go from cheap to costly: kind of file and strings, libraries and permissions, then decompiling, then watching it run in an isolated machine, then its network traffic.
Tools: file, strings, jadx and apktool for Android, Ghidra for programs, ILSpy for .NET, asar for Electron, binwalk for firmware, Wireshark for traffic, sqlite3 for databases.
Write down what is proven and what is guessed. To rebuild a feature, describe its behaviour first and write new code from that.
Don't help to remove licence checks or to steal content.
