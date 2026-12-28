# Lean Bulks 4.0 — Member experience redesign (review candidate)

## Product direction
Motivation, accountability, structure, and knowledge. Adult gym members first; no nutrition logger or separate exercise library. Mobile-first web app, with native mobile apps deferred until the member experience is validated.

## Delivered in this branch
- Today dashboard with next action, unique completed training days in the current local calendar week, and real measurement snapshot. Unmeasured values remain unknown. No third-party telemetry.
- Five primary destinations, with History, Recovery, Coaching and Learn accessible from Today or More. Desktop navigation adapts to a sidebar.
- Focused exercise logging, next unfinished exercise, optional all-exercise view, existing prior sets and rest timer. Contextual form cues are general education, not medical advice.
- Revised visual system, larger touch targets, responsive onboarding, progress check-ins and education cards. Existing mandatory readiness assessment, personalized generator and account revision / RLS safeguards retained.
- Pure-function regression tests and pull-request CI. No database changes, new services, billing, or production deployment.

## Role workstreams / launch gates
| Workstream | Next acceptance gate |
|---|---|
| Product / CTO | Confirm requirements and measure task completion with consenting beta testers |
| Design & frontend | Test login, onboarding, Train, Progress, Learn at 320, 390, 430 and desktop widths; keyboard, screen reader, contrast and reduced motion |
| Backend | Preserve existing account isolation, optimistic revision and private photo policies; plan normalized multi-gym tenant and membership schema in staging |
| Fitness | Qualified human review of exercise selection, readiness deferral, progression and constraints across ages and experience; no fabricated measurements |
| Security | Run existing two-account privacy SQL and browser tests against disposable staging accounts; threat-model role and consent flows |
| QA | CI, real browser keyboard/touch tests, account relaunch, conflict and offline behavior, photo permissions, backups and rollback |
| DevOps | Separate staging deployment from main, no production migration until approval; monitoring with no health values or identifiers in logs |
| Analytics | Define activation, distinct weekly training days, return rate and feature adoption; aggregate only, privacy thresholds before gym reporting |
| Education | Review source-linked guidance with qualified professionals, add reviewed movement-specific instructions over time |

## Production readiness boundaries
The existing closed beta remains unchanged. No live member data was accessed. Not a public launch: enrollment, gym membership verification, trainer role verification, multi-tenant gym reporting, native iOS/Android, push notifications, reliable offline sync, deletion self-service and production monitoring remain backlog items. The existing account flow stays invitation-only. Existing account data and policies are reused without a migration. No claim that a separate AI team was spawned; the workstreams describe review responsibilities.

## Test plan
Run `node --check site/app.js`, `node tests/member-experience.mjs`, existing build and smoke checks, then the privacy suite documented in README. A draft pull request is not authorization to merge. Validate real iPhone standalone behavior and return from email links before opening enrollment. Use synthetic records only.
