---
id: billing
title: Billing service
owner: Billing team (Lena Fischer)
updated: 2026-09-14
tags: [billing, invoices, stripe, tier-0, service]
service:
  name: billing
  tier: 0
  repos: [northwind/billing, northwind/billing-worker]
  aliases: [billing, invoices, invoicing, payments]
  weekend_risk: >
    The weekly invoice run starts Saturday 02:00 UTC. A billing change merged on Friday
    is usually first exercised there, with nobody from the billing team awake.
rules:
  - id: SVC-TIER0-REVIEW
    title: Tier-0 changes need two reviewers
    severity: guide
    summary: Changes to a tier-0 service need two approving reviews, one from the owning team.
    when:
      intent_any: [release]
      service_tier_any: [0]
    requires:
      - id: second_review
        description: two approving reviews on the PR, one from the billing team
        who: owning_team
    ask:
      - "Has someone from the billing team reviewed this, not just looked at it?"
    why: Billing mistakes cost customers money and are slow to undo.
---

# Billing service

Tier 0. If billing is wrong, customers are charged wrongly, and fixing it means
refunds, credit notes and apologies, not just a revert.

- **Repos:** `northwind/billing`, `northwind/billing-worker`
- **Owner:** Billing team, lead Lena Fischer
- **Dashboard:** grafana / billing-overview

## Things that run on a schedule

- **Saturday 02:00 UTC:** weekly invoice run for monthly-plan customers whose cycle ends
  that week. A bad change merged on Friday is usually first exercised here, with
  nobody from billing awake.
- **Daily 06:00 UTC:** Stripe reconciliation.

## Rules for changes

- Two approving reviews, one from the billing team.
- Risky changes go behind a feature flag (`billing.*` flags in LaunchDarkly).
- Rollback: turn the flag off first, then revert.
