# Product roadmap and release gates

## First complete study region

1. Select the region from actual data coverage and access results. A recognizable neighborhood alone is insufficient.
2. Obtain or carefully digitize one legally identified zoning sub-area, with redistribution terms recorded. Never resolve a zone from a district name or a single unreviewed point.
3. Verify every modeled clause, temporal status, building-use permission, road reserve/frontage/access condition, and applicable overlay. Record source page, provision, capture date, and interpretation separately.
4. Validate the rule profile against independent worked examples. Required comparisons include FAR, OSR, minimum land open space, boundary conditions, road height plane, large-building thresholds, and infeasible cases.
5. Add a confidence gate for authoritative plot and frontage inputs. User-drawn studies remain valid scenarios with explicit assumptions.

## Geometry and interaction hardening

- Regression set: rectangle, L/U shapes, narrow necks, disconnected offsets, reversed winding, tiny plots, invalid crossings, and zero remaining floor budget.
- Road models: distinguish centerline from reserve boundary; support multiple frontages, curves, corners, and frontage-length eligibility. The first implementation uses an explicit straight frontage.
- Candidate grammar: independent floor outlines, circulation and buildability constraints, configurable setbacks by opening/edge/use, useful optimization objectives. Passing area arithmetic alone does not make a buildable design.
- Test every interactive flow on a normal laptop and a narrow viewport. Verify no geometric or arithmetic mismatch between displayed plates and exported assessment.
- Establish a measured latency and memory budget with the actual dataset. Larger contexts should use tiled geometry and bounded candidate search.

## Shared product

- Store immutable site snapshots, rule releases, source artifacts, and assessments behind the same domain contract.
- Add identity, project permissions, tenant isolation, durable storage, audit events, and recovery before collaboration or sensitive client data.
- Add PostGIS when spatial queries need server-side coverage. Keep the pure evaluator independent of the database.
- Treat draft plans and FAR incentives as separate rule releases with explicit conditions. Add comparisons only after primary-source verification.

## Delivery

Publish only after legal scope, evidence labels, data licensing, arithmetic, interaction, performance, and deployment checks are reviewed. Keep raw research transcripts separate from the public code repository. The candidate authors their write-up and personal submission material.
