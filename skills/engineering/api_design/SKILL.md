---
name: api_design
description: Designs APIs.
keywords: [api design, rest api, openapi, swagger, graphql, endpoint, endpoints]
platforms: [desktop, mobile]
version: 1.0.0
---

Name resources with plural nouns and use the HTTP methods for what they mean. Return the right status codes, and errors with a stable code and a message for people.
Lists need pages (with a cursor) and a limit. Requests that create or pay need a key against doing it twice.
Check permission for every object, not only for sign-in. Validate everything, limit sizes and rates.
Never break clients: add fields, don't change or remove them without a new version.
Give an OpenAPI example with one success and one error for each endpoint.
