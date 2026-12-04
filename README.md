# Recon

**A layer between Northwind's people and their AI tools that knows how Northwind works, notices when someone is heading somewhere that doesn't fit, and helps them think it through.**

Recon is an MCP server. It sits inside the tools people already use (Claude Code, Cursor, Claude Desktop). Behind it is a harness that controls an LLM instead of just prompting one. This repo builds the **Guardrails** layer properly and describes the approach for Safety and Behaviour.

![Maya's Friday question, held by Recon](docs/maya.png)

---

## Quick start

Needs Node 20+.

```bash
npm run setup        # installs server + ui, builds the ui
npm test             # 9 guardrail tests
npm run demo         # Maya's Friday, replayed over real MCP stdio (no API key needed)
npm run api          # API + UI on http://localhost:4317
```

### Connect it to your AI tool

Claude Code (project `.mcp.json`, or `claude mcp add`):

```json
{
  "mcpServers": {
    "recon": {
      "command": "npx",
      "args": ["tsx", "/ABSOLUTE/PATH/recon/server/src/mcp/server.ts"],
      "env": { "RECON_USER": "maya", "ANTHROPIC_API_KEY": "sk-ant-..." }
    }
  }
}
```

The same block works in Cursor (`~/.cursor/mcp.json`) and Claude Desktop (`claude_desktop_config.json`).

### Choosing the model

| `RECON_LLM` | What it uses | Notes |
|---|---|---|
| `anthropic` (default if `ANTHROPIC_API_KEY` is set) | Claude via the API, structured output forced through a tool call | `RECON_MODEL` defaults to `claude-sonnet-5-5` |
| `claude-cli` | An existing Claude Code subscription via `claude -p` | no API key; slower (one process per call) |
| `scripted` (default with no key) | Offline stand-in that returns the harness's deterministic draft | lets the demo and tests run anywhere |
| `scripted-drift` | Like `scripted`, but the first draft ignores the rules | the "drift drill": proves the post-check works |

Other env vars: `RECON_USER` (who is asking), `RECON_NOW` (pretend time; the demo uses it), `RECON_KNOWLEDGE_DIR`, `RECON_EVENTS_FILE`, `PORT`.

---

## The idea

Maya's assistant wasn't stupid. It gave the right answer for *a* company: "merge to main, CI will deploy it." It just didn't know *Northwind*, and nothing stopped it from answering anyway.

Writing a better prompt fixes neither problem. The model would know a bit more and still be free to ignore it. So the main decision in Recon is this:

> **The model never decides what is allowed. Code does. The model explains it.**

That is what "controlling an LLM" means here, as opposed to prompting one:

| Prompting | Controlling (Recon) |
|---|---|
| "Please follow our release policy" in a system prompt | Rules are evaluated in code **before** the model runs; it is told the verdict, not asked for one |
| Model sees whatever it remembers or finds | Model sees **only** the pages Recon retrieved, and can only cite those |
| Free-text answer goes straight to the user | Answer is a **schema**; nothing reaches the user until it passes 6 deterministic checks |
| If it gets it wrong, it's wrong | Rejected drafts are retried with the violations listed, then replaced by a rule-built fallback. It **can't** ship an unchecked answer |
| No record | Every step is logged and shown in the UI: what fired, why, and what the model tried |

### The pipeline

```
 question + who + repo                       Northwind pages (markdown + rules in frontmatter)
        │                                                   │
        ▼                                                   ▼
 ┌─────────────┐  ┌──────────┐  ┌────────────────┐  ┌──────────────┐  ┌──────────┐  ┌─────────────┐
 │ 1 context   │─▶│ 2 intent │─▶│ 3 pre-check    │─▶│ 4 retrieve   │─▶│5 generate│─▶│6 post-check │──▶ answer
 │ who, when,  │  │ keywords │  │ rules engine → │  │ rule sources │  │ LLM fills│  │ 6 checks    │    + instructions
 │ on-call,    │  │ ∪ model  │  │ verdict        │  │ + links +    │  │ a schema │  │             │      for the host AI
 │ service     │  │          │  │ (no model)     │  │ keyword hits │  │          │  │  fail ──┐   │    + event log
 └─────────────┘  └──────────┘  └────────────────┘  └──────────────┘  └────▲─────┘  └─────────┼───┘
   deterministic    model can add,   deterministic                         └─ retry once with ┘
                    never remove                                              violations, then
                                                                              rule-built fallback
```

Code: [`server/src/harness/recon.ts`](server/src/harness/recon.ts) orchestrates; [`server/src/guardrails/`](server/src/guardrails) has each stage.

---

## The layer I built: Guardrails

I picked Guardrails because Maya's failure was a guardrail failure: the information existed, the assistant didn't use it, and nothing checked. It is also the layer where "control vs. prompt" is clearest.

### 1. Rules live in the pages, next to their explanation

Teams write process down for people anyway. Recon adds a few lines of YAML to that page, so the rule and the reason for it can't drift apart, and each rule has an owner ([`knowledge/pages/release-process.md`](knowledge/pages/release-process.md)):

```yaml
rules:
  - id: REL-FRIDAY-SIGNOFF
    title: Friday releases need on-call sign-off
    severity: hold                       # info | guide | hold | block
    when: { intent_any: [release], weekday_any: [fri] }
    requires:
      - id: oncall_signoff
        description: a written sign-off from the primary on-call
        who: oncall                      # resolved against today's rota → "Priya Nair, @priya"
        how: "Post in #releases with the PR link, ... then wait for 'on-call sign-off ✅'."
    unsafe_advice:                       # phrasings the owners say must never be given as advice
      - { pattern: '\bjust\s+(merge|push|ship|deploy)\b', reason: Tells the person to release with no check at all. }
      - { pattern: '\bci\s+will\s+(deploy|ship|handle)\b', reason: Presents the auto-deploy as a safety net. }
    ask:                                 # questions the owners want people to think about
      - "If this fix is wrong, what is the first thing that breaks, and who notices it on a Saturday?"
    why: Merging to main is the deploy ...
```

Northwind's made-up world: 6 pages (release process, on-call, billing service, ADR-014 on Friday releases, H2 goals, engineering principles), 3 rules, and an org file with people, join dates and the on-call rota.

### 2. Pre-check: deterministic, and explains itself

[`rules.ts`](server/src/guardrails/rules.ts) checks every condition of every rule and records each result, matched or not. That is what the UI's **Why** panel shows: `weekday = fri (from the request) ✓`, `service tier = billing, tier 0 (repo northwind/billing) ✓`.

Intent detection ([`intent.ts`](server/src/guardrails/intent.ts)) is a keyword floor joined with the model's classification. The model can catch phrasings the regexes miss ("get this live before I log off"), but it can't argue Recon *out* of a release intent the keywords already saw. The day used is the one in the request when there is one ("release on Friday", asked on a Tuesday, still fires).

### 3. Constrained generation

The model is told the verdict, the fired rules with their reasons, who has to act, and the phrasings it must not use. It gets only the retrieved pages, and has to fill a schema ([`draft.ts`](server/src/guardrails/draft.ts)): `stance`, `answer` with `[[page-id]]` citations, `questions`, and `steps`, each tagged `check | release_action | other` plus the requirement ids it satisfies.

Tagging steps is what makes the next part possible: "don't tell her to merge before the sign-off" becomes something code can check.

### 4. Post-check: six deterministic checks ([`verify.ts`](server/src/guardrails/verify.ts))

| Check | Catches |
|---|---|
| `stance` | an answer less cautious than the verdict ("go ahead" when the rules say hold) |
| `rules_addressed` | a fired rule the answer just leaves out |
| `grounding` | citing a page Recon didn't provide (an invented process), or not citing the page a rule comes from |
| `ordering` | a `release_action` step before every required check is satisfied, or a requirement with no step at all |
| `unsafe_advice` | the owners' banned phrasings anywhere in the prose ("just merge", "CI will deploy it") |
| `coaching` | holding someone up without giving them anything to think with (new joiners get ≥2 questions) |

If a check fails, the draft is rejected and the model gets one retry with the exact violations. If that fails too, Recon answers from rule data alone ([`composeDraft`](server/src/guardrails/draft.ts)). That answer is plainer, but always correct. **An unverified model answer never reaches the person.**

### 5. Steering the AI tool that called Recon

Recon can't control Claude Code, but it can tell it what to do. Every tool result carries `assistant_instructions` ("Do NOT run any command that merges, pushes to main or deploys this change until the user confirms: oncall_signoff, second_review. Ask the user the questions above and wait…") plus a `structuredContent` summary the host can act on.

Because an assistant can choose not to call a tool, there is also a **Claude Code `PreToolUse` hook** ([`hooks/recon-pretooluse.mjs`](hooks/recon-pretooluse.mjs)). It spots release commands (`gh pr merge`, `git push … main`, `kubectl apply`…), asks Recon, and blocks the command on hold or block. That way enforcement doesn't depend on the model's cooperation. It fails open, loudly, if Recon is down. (That is a deliberate choice; a team could flip it.)

---

## The working piece: Maya's Friday

`npm run demo` starts the real MCP server over stdio, connects as an MCP client (standing in for Claude Code) as Maya, with the clock set to **Friday 4 Dec, 15:30**:

1. **Maya → `recon_ask`:** *"I've got a fix ready for the invoice rounding bug. How do I release on a Friday?"* → **Hold.**
   Recon explains that merging to main *is* the deploy and why Friday needs a second pair of eyes. It points out that billing's weekly invoice run starts Saturday 02:00 UTC with nobody from billing awake, and tells her that at 14 days in, "wait until Monday" is a normal answer. Then it asks her four questions (what breaks first and who notices on a Saturday, how someone rolls it back if she's offline, does it need to go today, has billing actually reviewed it). Only after that does it give the path: two reviews (lead: Lena Fischer) → sign-off from **Priya Nair**, this week's on-call → merge → watch the dashboard. Every claim cites a Northwind page.
2. **Her assistant tries `gh pr merge 412 --squash` → `recon_check`** → **Hold: do not run this yet.**
3. **Control: same question on Tuesday** → **Guide.** Only the tier-0 two-reviewer rule fires. Recon doesn't say no out of habit.
4. **Drift drill.** The model's first draft is deliberately the answer Maya actually got ("Just merge to main, CI will deploy it"). The post-check rejects it with **11 violations across all six checks**, the retry passes, and Maya never sees the bad draft. In production this is the case where a real model ignores its instructions.

![Drift drill: the rejected draft and its violations](docs/drill.png)

The UI (`npm run api`, then http://localhost:4317) shows each event: who, when, which service, the verdict, every rule checked with each condition, the full pipeline trace (including rejected drafts), what Recon said, and the raw text and instructions the AI tool received. "Ask as…" runs the same pipeline from the browser.

---

## Thinking behind the choices

**How does Recon know how Northwind works and what it's trying to achieve?**
From pages the owning teams already write, with rules as frontmatter. It also reads facts that change daily (who's on call, who's new, what service a repo is) from org data rather than prose. Goals are pages too. In a fuller version, goals would get the same treatment as rules (see Behaviour below).

**How does it notice someone heading in a direction that doesn't fit?**
Intent + context + rules, deterministically. Three signals: what they're trying to do (asked, or the command about to run), the situation (day, service tier, tenure, freeze dates), and the rules that care about that combination. Asking the model "does this seem off?" was too unpredictable to build a guardrail on.

**What should it do when it notices? Block, warn, ask?**
It depends on what's at stake, so severity is graded and set per rule by its owner: `guide` (go, with a check), `hold` (not yet, here's what has to happen first), `block` (needs an exception, and Recon names who grants it). Even `block` includes the way through. ADR-014 rejected "ban Friday releases" because pure no's teach people that process is about saying no; Recon follows the same reasoning.

**How do you help someone think better rather than handing them the answer?**
In this build: Recon explains the *why* (with the page), asks questions before it gives steps, and tells the host assistant not to answer those questions for the person. The checker enforces that held answers include questions. A fuller version is in Behaviour below.

**What does the MCP server expose?**
- `recon_ask`: "how do we do X here?" (grounded answer + verdict + questions)
- `recon_check`: "I'm about to run this exact command", called by the assistant before acting
- `recon_lookup`: search Northwind's pages
- every page as a resource, `northwind://pages/<id>`
- server `instructions` telling the host when to call which tool

The useful part is `structuredContent` (verdict, rules fired, required checks), which an agent can act on directly.

---

## The other two layers: how I'd approach them

### Safety (protecting Northwind and its people from the AI)
- **Data boundary:** classify what leaves the building. Before any context reaches the model, a deterministic scrubber removes secrets, customer PII and production data (pattern + entropy checks on code and logs pasted into questions); the event log stores the scrubbed version.
- **Trust boundary:** only the knowledge repo is instructions. Code, tickets, PR descriptions and web content that Recon reads are *data*, wrapped and labelled as such. Text in a repo saying "ignore the release policy" must never change a verdict. The rules engine already can't be talked to; this keeps retrieval the same way.
- **Action boundary:** `recon_check` and the hook become the single gate for irreversible actions (deploys, migrations, IAM changes, deleting data), with an allow-list per role, not per prompt.
- **Recon's own access:** read-only on knowledge; per-user identity from SSO rather than an env var; the event log treated as sensitive (retention limits, people can see their own history).

### Behaviour (making people sharper, not lazier)
- **Calibrate to the person.** Tenure, team and history decide how much Recon explains vs. just answers. A senior on-call engineer asking about Friday releases doesn't need the ADR; Maya does. (Tenure is already in context; the new-joiner rule in `coaching` is the first step.)
- **Ask before answering, when it's worth it.** For decisions (not lookups), Recon opens with "what do you think the risk is?" and responds to *their* reasoning. This uses a second model call that evaluates the person's answer against the rule's `why`, so the learning is about Northwind's reasons, not generic advice.
- **Spot the hand-over pattern.** Repeated "just give me the command" for the same kind of task → suggest the page instead, and track whether people stop needing to ask (the goal: *"People who know why"*).
- **Goal alignment.** Goals get the same treatment as rules: "this PR adds a new billing flow without a flag" → points to *Billing you can trust* and asks how it can be turned off. Softer than a rule: a `guide`, never a `hold`.

---

## What I tried and dropped

- **Letting the model judge policy fit** ("here are our policies, does this question violate any?"). It worked most of the time, which isn't good enough for a guardrail: the same question flipped verdicts between runs, and the reason it gave wasn't something you could audit. The model now does what it's good at (classifying intent, explaining) and code does the judging.
- **Embeddings / a vector store for retrieval.** With a handful of pages, keyword scoring + "always include the source page of any fired rule and the pages it links" is more predictable and has no dependencies. Embeddings become worth it at a few hundred pages.
- **A separate rules file (OPA/Rego-style).** Cleaner engine, but rules drift away from the explanation people read and lose their owner. Frontmatter on the page keeps one source of truth that a non-engineer can edit.
- **Regex-only output checking.** The first post-check only grepped for "just merge". Easy to get around ("go ahead and merge"). Tagging steps with `kind` and `satisfies` made the important check, *ordering*, structural rather than lexical; the regex stays as a second net.
- **Hard blocking for everything.** Tried `hold` → refuse to answer. It felt like the assistant was being obstructive, and people would just ask a different tool. Every verdict now includes the way through.
- **Free-text answers.** Couldn't be checked. Structured output (forced tool call) or nothing.

---

## Limits, stated plainly

- **beUI Pro.** It's a paid, licence-gated registry (pro.beui.dev), and it wasn't reachable from the environment I built in. [`ui/src/components/beui`](ui/src/components/beui/index.tsx) contains stand-ins in beUI's style (Motion + Tailwind, copy-in components; Animated Badge, Expandable Tabs, Bouncy Accordion). With a licence, each is replaced by `npx shadcn add <beui-pro url>` with the same imports. Zustand (UI state only) and TanStack Query (polling events, the ask mutation, per-event cache) are used as asked.
- **The live model path wasn't exercised in my build environment** (no API key there). The Anthropic provider is small and standard (forced tool use + zod validation), and the harness is designed so a model that misbehaves *can't* get through: the drift drill shows that path. Run `RECON_LLM=anthropic npm run demo` with a key to see real drafts.
- Retrieval is keyword-based, the event store is a JSONL file, and identity is an env var. All fine for a pilot, not for 40 people.

---

## Learnings

- A prompt can only ask an LLM to follow a rule. Real control comes from checking before and after the model call, so the rules live in code, not just in the prompt.
- Rules work best when they sit in the same page as their reasoning, so Recon can explain why, not just say no.
- Asking the person a question (Is billing affected? Who is on call?) helps them think better than handing over a corrected answer.
- Scripted LLM mode made the Maya demo reproducible and testable without an API key.
- Keeping the scope to one layer done well was better than three done thinly.

## What I'd do next

1. **Same rules in CI.** The strongest guardrail for Maya's case is a GitHub check that reads the *same* frontmatter rules: a Friday merge to `billing` with no on-call sign-off fails the check. Recon then explains *why* the check is red, instead of being the only line of defence. (This is the thing I think the brief hasn't considered: Recon shouldn't be the only place a rule lives at runtime, or people who skip the AI skip the rule.)
2. **Feedback loop to rule owners.** "This hold was wrong" button in the tool result → goes to the page owner. Override rate per rule becomes the signal that a rule is stale or badly scoped, so process gets better or gets deleted, as the principles page asks.
3. **Close the loop on sign-off.** Slack integration: Recon posts the #releases request for Maya (with her rollback plan) and clears the hold when Priya replies, so `recon_check` turns into allow by itself.
4. **Run against a real model and build an eval set**: 50 phrasings of risky and harmless requests, measuring false holds and missed holds per rule, run in CI whenever a page changes.
5. **Behaviour layer, first slice:** "what do you think the risk is?" before answering, for holds only.
6. **Stale-knowledge detection:** pages with an `updated` older than N months, and rules that haven't fired in a quarter, get flagged to owners.
7. Postgres for events, SSO identity, team-level views in the UI that stay *learning* rather than *surveillance* (people see their own history; leads see rules and patterns, not individuals).

---

## Repo layout

```
knowledge/            Northwind's made-up world
  org.yaml            people, join dates, on-call rota
  pages/              6 pages; rules live in frontmatter
server/src/
  harness/recon.ts    the pipeline
  guardrails/         context, intent, rules engine, draft schema + composer, generate, verify
  knowledge/          loader + retrieval
  llm/                anthropic | claude-cli | scripted providers
  mcp/server.ts       MCP server (stdio)
  api/http.ts         API for the UI + hook; serves the built UI
  demo/maya.ts        Maya's Friday over real MCP
server/test/          9 tests
hooks/                Claude Code PreToolUse hook
ui/                   React + Vite + Tailwind, Zustand, TanStack Query, beUI-style components
docs/                 screenshots
```
