# Personal Brain OS — Documentation

Living engineering documentation for **Personal Brain OS**, organized across the full software development lifecycle (SDLC). Every document reflects the actual implementation in this repository — **not** aspirational marketing copy — so gaps stay visible.

> **Privacy boundary:** This repository is public. Keep all real spreadsheet IDs, account numbers, Customer IDs, balances, transactions, and personal names strictly out of `docs/`, `README.md`, and code comments. Use generic examples only.

## Reading Order

| # | Document | SDLC Phase | Purpose |
|---|---|---|---|
| 01 | [Product Brief & PRD](01-product-brief-and-prd.md) | Discovery & Product | Vision, scope, non-goals, requirements with implementation status |
| 02 | [Domain Glossary](02-domain-glossary.md) | Discovery & Product | Canonical terms, entity boundaries, and current terminology overlaps |
| 03 | [High-Level Design (HLD)](03-architecture-hld.md) | Architecture | System architecture, adapter contract & parity matrix, limits |
| 04 | [Data Model & Schema](04-data-model-and-schema.md) | Architecture | ERD, all 14 tabs, keys, enums, JSON-in-cell schemas, invariants |
| 05 | [Architecture Decision Records (ADRs)](05-architecture-decisions.md) | Architecture | Key design choices, rejected alternatives, trade-offs |
| 06 | [Workflows & UX](06-workflows-and-ux.md) | Design & UX | End-to-end flows, state diagrams, UI views & edge states |
| 07 | [Testing & QA](07-testing-and-qa.md) | Quality | Current test coverage, automated test plan, manual regression matrix |
| 08 | [Operations & Migrations](08-operations-and-migrations.md) | Release & Ops | Deploy, cache-busting, backups, safe live-sheet migration runbook |
| 09 | [Security & Privacy](09-security-and-privacy.md) | Security | Public/private boundary, OAuth, XSS, formula injection, risks |
| 10 | [Gap Analysis & Roadmap](10-gap-analysis-and-roadmap.md) | Planning | Evidence-backed P0–P3 gaps, exact code refs, recommended sequence |
| — | [CHANGELOG.md](../CHANGELOG.md) | Release & Ops | Commit/version history and schema milestones |

## Keeping Docs Current
- Any change to `HEADERS`, `DEFAULT_BLUEPRINTS`, `DEFAULT_INSTITUTIONS`, `TXN_TYPES`, or `SPLIT_OWNERS` in [adapters/storage.js](../adapters/storage.js) updates [04-data-model-and-schema.md](04-data-model-and-schema.md) and [CHANGELOG.md](../CHANGELOG.md) in the same commit.
- Any structural decision adds a short ADR to [05-architecture-decisions.md](05-architecture-decisions.md).
- Any resolved or newly discovered gap updates [10-gap-analysis-and-roadmap.md](10-gap-analysis-and-roadmap.md).
