---
name: testing
description: Plans and writes tests.
keywords: [unit test, unit tests, test plan, test cases, test strategy, qa, quality assurance, write tests]
platforms: [desktop, mobile]
version: 1.0.0
---

Test behaviour that a user or caller would notice, not how the code does it.
Cases: normal, empty, one, many, limits, wrong type, failure of whatever it depends on, and the bug that was just fixed.
Each test has one reason to fail and a name that says what should happen. No waiting for fixed times, no order between tests.
Many fast unit tests, some with a real database, a few through the whole app.
Check that the test fails when the code is broken. For a plan: what is tested, how, on which devices, and what is left out on purpose.
