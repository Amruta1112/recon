---
id: on-call
title: On-call
owner: Platform team (Tom Okafor)
updated: 2026-08-20
tags: [on-call, sign-off, pager, weekend, rota]
---

# On-call

One primary on-call engineer per week, Monday 09:00 to Monday 09:00 (London time).
The current rota is in PagerDuty and mirrored in `#on-call`'s topic.

## Giving a Friday sign-off

When someone asks for a Friday sign-off in `#releases`, the on-call engineer checks:

- Is the rollback plan real (a revert or a flag), and does the author know how to do it?
- Will the author be reachable for two hours after the deploy?
- Does it touch a tier-0 service ([[billing]])? If so, is a second reviewer from the owning team on the PR?

Then reply `on-call sign-off ✅`, or ask them to wait until Monday. "Wait until Monday"
is a normal answer, not a rejection.

## New joiners

In your first month you are not on the rota, but you will ask on-call for sign-offs.
That is expected. Asking is the process working, not you being slow.
