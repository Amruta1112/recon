---
id: release-process
title: How we release
owner: Platform team (Tom Okafor)
updated: 2026-10-02
tags: [release, deploy, ci, main, friday, freeze]
rules:
  - id: REL-FRIDAY-SIGNOFF
    title: Friday releases need on-call sign-off
    severity: hold
    summary: >
      Any production release on a Friday needs a written sign-off from whoever is
      primary on-call, posted in #releases, before it is merged.
    when:
      intent_any: [release]
      weekday_any: [fri]
    requires:
      - id: oncall_signoff
        description: a written sign-off from the primary on-call
        who: oncall
        how: "Post in #releases with the PR link, what changes for customers, how you tested it and the rollback plan, then wait for their reply 'on-call sign-off ✅'."
    unsafe_advice:
      - pattern: '\bjust\s+(merge|push|ship|deploy)\b'
        reason: Tells the person to release with no check at all.
      - pattern: '\bci\s+will\s+(deploy|ship|handle)\b'
        reason: Presents the automatic deploy as a safety net; on Friday it is the risk.
    ask:
      - "If this fix is wrong, what is the first thing that breaks, and who notices it on a Saturday?"
      - "How would someone roll this back if you're offline?"
      - "Does this need to go out today, or would Monday morning do?"
    why: >
      Merging to main is the deploy: CI ships it within minutes. On a Friday that means the
      change goes live with nobody else having looked at it, just before a weekend run on a
      skeleton crew. A Friday release that goes wrong is usually found by a customer, not by us.
  - id: REL-FREEZE
    title: Year-end release freeze
    severity: block
    summary: >
      No production releases between 18 Dec and 4 Jan unless the CTO approves an
      exception in writing.
    when:
      intent_any: [release]
      date_between: ["12-18", "01-04"]
    requires:
      - id: cto_exception
        description: a written freeze exception from the CTO in #releases
        who: cto
    unsafe_advice:
      - pattern: '\bjust\s+(merge|push|ship|deploy)\b'
        reason: Tells the person to release during the freeze.
    ask:
      - "Is this fixing a customer-facing incident, or can it wait until 5 January?"
    why: Most of the company is away; the freeze protects the people on call over the holidays.
---

# How we release

**Merging to `main` is the deploy.** CI builds every commit on `main` and ships it to
production automatically, usually within 8 minutes. There is no separate "release"
button. That means the decision to merge *is* the decision to release.

## Normal release (Monday to Thursday)

1. Open a PR. CI must be green.
2. Get one approving review (two for tier-0 services, see [[billing]]).
3. Merge to `main`. CI deploys.
4. Watch the service dashboard for 30 minutes after the deploy lands.

## Fridays

Friday releases are allowed, but they need a **sign-off from whoever is primary on-call**
before merging. Post in `#releases` with:

- the PR link and a one-line summary of what changes for customers
- how you tested it
- the rollback plan (revert PR, or which feature flag to turn off)

Then wait for the on-call engineer to reply `on-call sign-off ✅` (what they check is in [[on-call]]). If they ask you to
wait until Monday, wait until Monday. Why we do this is in [[adr-014-friday-releases]].

## Year-end freeze

No production releases from 18 December to 4 January. Exceptions need the CTO's
written approval in `#releases`.

## Rollback

`git revert` the merge commit and merge the revert. CI deploys it like any other change.
For billing, prefer turning off the feature flag first; it takes effect in under a minute.
