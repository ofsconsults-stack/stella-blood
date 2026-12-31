---
name: architecture
description: Designs and reviews software systems and backends.
keywords: [system design, software architecture, architecture review, microservices, backend architecture, scalability, design a system]
platforms: [desktop, mobile]
version: 1.0.0
---

Ask or assume, and write down: users, requests a second, amount of data, allowed downtime, team size, budget.
Start with the simplest design that meets them: one application, one database, a queue only for slow work. Add parts only for a number that demands it.
Describe the parts, who owns which data, the path of the two most important requests, and what happens when each part fails.
Cover sign-in, backups with tested restore, logs and alarms, and how to deploy and go back.
End with the two largest risks, and what you left out on purpose.
