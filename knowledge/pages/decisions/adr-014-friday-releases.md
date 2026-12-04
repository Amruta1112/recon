---
id: adr-014-friday-releases
title: "ADR-014: Friday releases need on-call sign-off"
owner: Arjun Mehta (CTO)
updated: 2026-04-09
status: accepted
tags: [decision, friday, release, on-call]
---

# ADR-014: Friday releases need on-call sign-off

**Status:** accepted, April 2026

## Context

In March 2026 two Friday-afternoon releases caused weekend incidents (a broken export
and a double-charge in billing). In both cases the author had gone offline and the
on-call engineer had never seen the change.

## Options we considered

1. **Ban Friday releases.** Rejected: it pushes work to Monday, creates a Monday pile-up,
   and teaches people that process is about saying no.
2. **Do nothing.** Rejected: the cost lands on customers and on whoever is on call.
3. **Friday releases need the on-call engineer's sign-off.** Accepted.

## Decision

On Fridays, the person who will be woken up gets to see the change first and can say
"Monday". The sign-off is a conversation, not a rubber stamp.

## Consequences

Friday releases are a little slower. On-call engineers are never surprised by a weekend
change. New joiners learn the reasons for the rule by asking for a sign-off.
