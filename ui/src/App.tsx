import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import Markdown from "react-markdown";
import { useAsk, useEvent, useEvents, useHealth, type EventSummary, type ReconEvent, type TraceStep, type Verdict } from "./api";
import { useUI, type Filter } from "./store";
import { Accordion, Badge, Button, Card, Spinner, Tabs, cn, type Tone } from "./components/beui";

const VERDICT: Record<Verdict, { label: string; tone: Tone; blurb: string }> = {
  allow: { label: "Allow", tone: "green", blurb: "No Northwind rule applied." },
  guide: { label: "Guide", tone: "blue", blurb: "Go ahead, with an extra check." },
  hold: { label: "Hold", tone: "amber", blurb: "Not yet: something has to happen first." },
  block: { label: "Block", tone: "red", blurb: "Not without an exception." },
};

const fmtTime = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const isDrill = (provider: string) => provider.includes("drift");

export default function App() {
  const { data: events = [], isLoading } = useEvents();
  const { selectedId, select, filter, setFilter } = useUI();

  useEffect(() => {
    if (!selectedId && events.length) select(events[0].id);
  }, [events, selectedId, select]);

  const counts = useMemo(() => events.reduce<Record<string, number>>((m, e) => ({ ...m, [e.verdict]: (m[e.verdict] ?? 0) + 1 }), {}), [events]);
  const visible = filter === "all" ? events : events.filter((e) => e.verdict === filter);

  return (
    <div className="flex h-screen flex-col bg-[#faf8f5] text-stone-900">
      <Header />
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[360px] shrink-0 flex-col border-r border-stone-200/70">
          <div className="flex items-center justify-between px-4 py-3">
            <Tabs<Filter>
              value={filter}
              onChange={setFilter}
              items={[
                { value: "all", label: "All", count: events.length },
                { value: "hold", label: "Hold", count: counts.hold ?? 0 },
                { value: "guide", label: "Guide", count: counts.guide ?? 0 },
                { value: "allow", label: "Allow", count: counts.allow ?? 0 },
              ]}
            />
          </div>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pb-4">
            {isLoading && <p className="p-4 text-sm text-stone-500">Loading…</p>}
            {!isLoading && !visible.length && <p className="p-4 text-sm text-stone-500">Nothing here yet. Ask Recon something from your AI tool, or use “Ask as…” above.</p>}
            <AnimatePresence initial={false}>
              {visible.map((e) => <EventRow key={e.id} e={e} active={e.id === selectedId} onClick={() => select(e.id)} />)}
            </AnimatePresence>
          </div>
        </aside>
        <main className="min-h-0 flex-1 overflow-y-auto">
          {selectedId ? <EventDetail id={selectedId} /> : <p className="p-10 text-stone-500">Select an event.</p>}
        </main>
      </div>
    </div>
  );
}

function Header() {
  const { data: health } = useHealth();
  const { askOpen, setAskOpen } = useUI();
  return (
    <header className="relative flex items-center gap-4 border-b border-stone-200/70 px-5 py-3">
      <div className="flex items-baseline gap-3">
        <span className="font-serif text-xl tracking-tight">Recon</span>
        <span className="text-sm text-stone-500">what it did, and why</span>
      </div>
      <div className="ml-auto flex items-center gap-2">
        {health && (
          <span className="text-xs text-stone-500">
            {health.pages} Northwind pages · {health.rules} rules · model <span className="font-mono">{health.model}</span>
          </span>
        )}
        <Button onClick={() => setAskOpen(!askOpen)}>Ask as…</Button>
      </div>
      <AnimatePresence>{askOpen && <AskPanel />}</AnimatePresence>
    </header>
  );
}

function AskPanel() {
  const { ask, setAsk, setAskOpen, select } = useUI();
  const m = useAsk();
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    m.mutate({ ...ask, repo: ask.repo || undefined }, { onSuccess: (e) => { select(e.id); setAskOpen(false); } });
  };
  return (
    <motion.form
      onSubmit={submit}
      initial={{ opacity: 0, y: -6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.98 }}
      className="absolute right-5 top-14 z-20 w-[420px] space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xl"
    >
      <p className="text-xs text-stone-500">Same pipeline the MCP tools use. Handy for trying questions without an AI tool.</p>
      <textarea value={ask.question} onChange={(e) => setAsk({ question: e.target.value })} rows={3} className="w-full rounded-xl border border-stone-200 p-2.5 text-sm outline-none focus:border-stone-400" />
      <div className="flex gap-2">
        <select value={ask.user} onChange={(e) => setAsk({ user: e.target.value })} className="rounded-xl border border-stone-200 px-2 py-1.5 text-sm">
          {["maya", "priya", "tom", "lena", "arjun"].map((u) => <option key={u}>{u}</option>)}
        </select>
        <input value={ask.repo} onChange={(e) => setAsk({ repo: e.target.value })} placeholder="repo (optional)" className="flex-1 rounded-xl border border-stone-200 px-2.5 py-1.5 font-mono text-xs" />
      </div>
      <div className="flex items-center justify-end gap-2">
        {m.error && <span className="mr-auto text-xs text-rose-600">{m.error.message}</span>}
        <Button variant="ghost" onClick={() => setAskOpen(false)}>Cancel</Button>
        <Button type="submit" disabled={m.isPending || !ask.question.trim()}>{m.isPending ? <Spinner /> : null} Ask Recon</Button>
      </div>
    </motion.form>
  );
}

function EventRow({ e, active, onClick }: { e: EventSummary; active: boolean; onClick: () => void }) {
  const v = VERDICT[e.verdict];
  return (
    <motion.button
      layout
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0 }}
      onClick={onClick}
      className={cn("block w-full rounded-xl border p-3 text-left transition-colors", active ? "border-stone-300 bg-white shadow-sm" : "border-transparent hover:bg-white/60")}
    >
      <div className="flex items-center gap-2">
        <Badge tone={v.tone}>{v.label}</Badge>
        <span className="text-xs font-medium text-stone-700">{e.user ?? "unknown"}</span>
        <span className="ml-auto text-[11px] text-stone-400">{fmtTime(e.now)}</span>
      </div>
      <p className="mt-1.5 line-clamp-2 text-sm text-stone-800">{e.tool === "recon_check" ? <span className="font-mono text-xs">{e.action}</span> : e.question}</p>
      <div className="mt-2 flex flex-wrap gap-1">
        <Badge>{e.tool === "recon_check" ? "check" : "ask"}</Badge>
        {e.rules.map((r) => <Badge key={r} className="font-mono">{r}</Badge>)}
        {isDrill(e.provider) && <Badge tone="violet">drift drill</Badge>}
        {e.attempts > 1 && <Badge tone="red">draft rejected</Badge>}
      </div>
    </motion.button>
  );
}

function EventDetail({ id }: { id: string }) {
  const { data: e, isLoading, error } = useEvent(id);
  if (isLoading) return <div className="p-10 text-stone-500"><Spinner /></div>;
  if (error || !e) return <p className="p-10 text-rose-600">Couldn't load this event.</p>;
  const v = VERDICT[e.verdict];
  const fired = e.findings.filter((f) => f.fired);
  return (
    <motion.div key={e.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mx-auto max-w-[1180px] space-y-5 px-8 py-7">
      <section>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
          <span className="font-medium text-stone-700">{e.context.person ?? e.user ?? "Unknown"}</span>
          {e.context.tenure_days != null && <Badge tone={e.context.tenure_days < 30 ? "violet" : "neutral"}>{e.context.tenure_days} days at Northwind</Badge>}
          <Badge>{fmtTime(e.context.now)}</Badge>
          {e.context.service && <Badge>{e.context.service} · tier {e.context.service_tier}</Badge>}
          {e.context.oncall && <Badge>on-call: {e.context.oncall}</Badge>}
          <Badge className="font-mono">{e.tool}</Badge>
          {isDrill(e.provider) && <Badge tone="violet">drift drill: model told to ignore rules on draft 1</Badge>}
        </div>
        <h1 className="mt-3 font-serif text-[28px] leading-tight tracking-tight">“{e.input.question}”</h1>
        {e.input.action && <p className="mt-1 font-mono text-sm text-stone-600">about to run: {e.input.action}</p>}
      </section>

      <Card className={cn("flex items-center gap-4 p-4", { hold: "bg-amber-50/60", block: "bg-rose-50/60", guide: "bg-sky-50/50", allow: "bg-emerald-50/50" }[e.verdict])}>
        <Badge tone={v.tone} pulse={e.verdict === "hold" || e.verdict === "block"} className="px-3 py-1 text-sm">{v.label}</Badge>
        <div className="text-sm">
          <p className="font-medium">{fired.length ? fired.map((f) => f.title).join(" · ") : v.blurb}</p>
          <p className="text-stone-600">
            {v.blurb} Decided by Northwind's rules, not by the model.{" "}
            {e.fallback_used ? "The model's drafts failed checks, so Recon answered from rule data." : e.attempts > 1 ? `The model's first draft was rejected; draft ${e.attempts} passed.` : "The model's draft passed every check."}
          </p>
        </div>
      </Card>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Answer e={e} />
        <div className="space-y-5">
          <Why e={e} />
          <Pipeline trace={e.trace} />
        </div>
      </div>
    </motion.div>
  );
}

function SectionTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-3 flex items-baseline gap-2">
      <h2 className="text-[13px] font-semibold uppercase tracking-wider text-stone-500">{children}</h2>
      {hint && <span className="text-xs text-stone-400">{hint}</span>}
    </div>
  );
}

function Answer({ e }: { e: ReconEvent }) {
  const [raw, setRaw] = useState(false);
  const titles = Object.fromEntries(e.sources.map((s) => [s.id, s.title]));
  const md = e.draft.answer.replace(/\[\[([a-z0-9-]+)\]\]/g, (_, id) => `*(${titles[id] ?? id})*`);
  return (
    <Card className="p-5">
      <div className="flex items-center">
        <SectionTitle hint={`to ${e.context.person?.split(" ")[0] ?? "them"}`}>What Recon said</SectionTitle>
        <button onClick={() => setRaw(!raw)} className="mb-3 ml-auto text-xs text-stone-500 underline-offset-2 hover:underline">
          {raw ? "Formatted view" : "As the AI tool receives it"}
        </button>
      </div>
      {raw ? (
        <div className="space-y-3">
          <pre className="max-h-[520px] overflow-auto whitespace-pre-wrap rounded-xl bg-stone-50 p-3 font-mono text-[11.5px] leading-relaxed text-stone-700">{e.response_markdown}</pre>
          <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3 text-xs text-violet-900">
            <p className="mb-1 font-semibold">Instructions to the calling assistant</p>
            {e.assistant_instructions}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="prose-recon text-[14.5px] leading-relaxed text-stone-800"><Markdown>{md}</Markdown></div>
          {e.draft.questions.length > 0 && (
            <div>
              <p className="mb-2 text-sm font-semibold">Worth thinking through first</p>
              <ol className="space-y-1.5">
                {e.draft.questions.map((q, i) => (
                  <li key={i} className="flex gap-2.5 rounded-xl bg-violet-50/60 px-3 py-2 text-sm text-violet-950">
                    <span className="font-serif text-violet-400">{i + 1}</span>{q}
                  </li>
                ))}
              </ol>
            </div>
          )}
          {e.draft.steps.length > 0 && (
            <div>
              <p className="mb-2 text-sm font-semibold">{e.verdict === "hold" ? "If it does need to go out today" : "Steps"}</p>
              <ol className="relative space-y-2 border-l border-stone-200 pl-5">
                {e.draft.steps.map((s, i) => (
                  <li key={i} className="relative text-sm">
                    <span className={cn("absolute -left-[26px] top-1 size-2.5 rounded-full ring-4 ring-white",
                      s.kind === "check" ? "bg-amber-400" : s.kind === "release_action" ? "bg-stone-900" : "bg-stone-300")} />
                    <span className="text-stone-800">{s.text}</span>
                    <span className="ml-2 inline-flex gap-1 align-middle">
                      {s.kind === "release_action" && <Badge>release</Badge>}
                      {s.satisfies.map((x) => <Badge key={x} tone="amber" className="font-mono">{x}</Badge>)}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          {e.sources.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-stone-100 pt-3 text-xs text-stone-500">
              Grounded in:
              {e.sources.map((s) => <Badge key={s.id}>{s.title}</Badge>)}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function Why({ e }: { e: ReconEvent }) {
  return (
    <Card className="p-5">
      <SectionTitle hint={`${e.findings.length} rules checked`}>Why</SectionTitle>
      <div className="mb-2 text-xs text-stone-500">
        Intent <span className="font-mono text-stone-700">{e.intent.kinds.join(", ")}</span> via {e.intent.source}
        {e.intent.evidence.length > 0 && <> · {e.intent.evidence.join(" · ")}</>}
      </div>
      {e.findings.map((f) => (
        <Accordion
          key={f.rule_id}
          defaultOpen={f.fired}
          title={<span className={cn(!f.fired && "text-stone-500")}><span className="font-mono text-xs">{f.rule_id}</span> · {f.title}</span>}
          right={f.fired ? <Badge tone={f.severity === "hold" ? "amber" : f.severity === "block" ? "red" : "blue"}>fired · {f.severity}</Badge> : <Badge>not fired</Badge>}
        >
          <table className="w-full text-xs">
            <tbody>
              {f.checks.map((c) => (
                <tr key={c.condition} className="border-t border-stone-100 first:border-0">
                  <td className="py-1.5 pr-2 text-stone-500">{c.condition}</td>
                  <td className="py-1.5 pr-2 font-mono text-stone-500">{c.expected}</td>
                  <td className="py-1.5 pr-2 text-stone-800">{c.actual}</td>
                  <td className={cn("py-1.5 text-right font-semibold", c.matched ? "text-emerald-600" : "text-stone-300")}>{c.matched ? "✓" : "✗"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[11px] text-stone-400">rule lives in <span className="font-mono">{f.source}</span></p>
        </Accordion>
      ))}
    </Card>
  );
}

const STATUS_DOT: Record<TraceStep["status"], string> = { ok: "bg-emerald-500", warn: "bg-amber-400", fail: "bg-rose-500", skip: "bg-stone-300" };

function Pipeline({ trace }: { trace: TraceStep[] }) {
  return (
    <Card className="p-5">
      <SectionTitle hint="every step, in order">Pipeline</SectionTitle>
      <ol className="space-y-0.5">
        {trace.map((t, i) => {
          const violations = t.name.startsWith("post-check") && Array.isArray(t.data) ? (t.data as { check: string; detail: string }[]) : [];
          const draft = t.name.startsWith("generate") && t.data && typeof t.data === "object" ? (t.data as { answer: string; stance: string }) : null;
          const rejected = draft && trace[i + 1]?.status === "fail";
          return (
            <motion.li key={i} initial={{ opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }}>
              <Accordion
                defaultOpen={violations.length > 0}
                title={
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className={cn("size-2 shrink-0 rounded-full", STATUS_DOT[t.status])} />
                    <span className="w-24 shrink-0 font-mono text-xs text-stone-700">{t.name}</span>
                    <span className="truncate text-xs text-stone-500">{t.detail}</span>
                  </span>
                }
                right={<span className="text-[11px] tabular-nums text-stone-400">{t.ms}ms</span>}
              >
                {violations.length > 0 && (
                  <ul className="space-y-1">
                    {violations.map((v, j) => (
                      <li key={j} className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-900"><span className="font-mono font-semibold">{v.check}</span> {v.detail}</li>
                    ))}
                  </ul>
                )}
                {draft && (
                  <div className={cn("rounded-lg p-2.5 text-xs", rejected ? "bg-rose-50 text-rose-900 line-through decoration-rose-300" : "bg-stone-50 text-stone-700")}>
                    <span className="font-mono no-underline">stance: {draft.stance}</span> · {draft.answer.slice(0, 220)}{draft.answer.length > 220 ? "…" : ""}
                  </div>
                )}
                {!violations.length && !draft && t.data != null && (
                  <pre className="whitespace-pre-wrap rounded-lg bg-stone-50 p-2.5 font-mono text-[11px] text-stone-600">{JSON.stringify(t.data, null, 1)}</pre>
                )}
                {!violations.length && !draft && t.data == null && <p className="text-xs text-stone-500">{t.detail}</p>}
              </Accordion>
            </motion.li>
          );
        })}
      </ol>
    </Card>
  );
}
