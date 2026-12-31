---
name: database_design
description: Designs database tables and queries.
keywords: [database schema, database design, sql schema, create table, normalize, index this query, slow query, prisma schema]
platforms: [desktop, mobile]
version: 1.0.0
---

List the questions the app will ask before drawing tables.
One fact in one place. Primary keys, foreign keys, NOT NULL and unique rules in the database, not only in code. Money as whole cents or decimal, time in UTC.
Index foreign keys and the columns that are filtered and sorted, in that order. Every index slows writing.
Slow query: look at EXPLAIN first, then the missing index, then too many rows or a query in a loop.
Changes to a live table: add, fill, switch, and only then remove. Give the SQL with a comment for every choice that is not obvious.
