import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export type Verdict = "allow" | "guide" | "hold" | "block";

export interface EventSummary {
  id: string; at: string; now: string; tool: "recon_ask" | "recon_check"; user?: string; question: string; action?: string;
  verdict: Verdict; rules: string[]; provider: string; fallback_used: boolean; attempts: number;
}

export interface Check { condition: string; expected: string; actual: string; matched: boolean }
export interface TraceStep { name: string; status: "ok" | "fail" | "warn" | "skip"; ms: number; detail: string; data?: unknown }
export interface DraftStep { text: string; kind: "check" | "release_action" | "other"; satisfies: string[] }
export interface Draft { stance: string; answer: string; steps: DraftStep[]; questions: string[]; rules_addressed: string[]; citations: string[] }

export interface ReconEvent {
  id: string; at: string; tool: EventSummary["tool"]; user?: string;
  input: { question: string; action?: string; repo?: string; user?: string };
  context: { now: string; weekday: string; effective_weekday: string; person?: string; tenure_days?: number; oncall?: string; service?: string; service_tier?: number };
  intent: { kinds: string[]; planned_day?: string; source: string; evidence: string[] };
  verdict: Verdict;
  findings: { rule_id: string; title: string; severity: string; fired: boolean; source: string; checks: Check[] }[];
  sources: { id: string; title: string }[];
  draft: Draft; response_markdown: string; assistant_instructions: string;
  provider: string; attempts: number; fallback_used: boolean; trace: TraceStep[];
}

export interface Health { ok: boolean; model: string; pages: number; rules: number }

async function get<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}

export const useHealth = () => useQuery({ queryKey: ["health"], queryFn: () => get<Health>("/api/health"), staleTime: 60_000 });

/** Polls so events from people's MCP sessions appear without a refresh. */
export const useEvents = () => useQuery({ queryKey: ["events"], queryFn: () => get<EventSummary[]>("/api/events"), refetchInterval: 3000 });

export const useEvent = (id?: string) =>
  useQuery({ queryKey: ["event", id], queryFn: () => get<ReconEvent>(`/api/events/${id}`), enabled: !!id, staleTime: Infinity });

export function useAsk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { question: string; user: string; repo?: string }) => {
      const r = await fetch("/api/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error((await r.json()).error ?? r.statusText);
      return (await r.json()) as ReconEvent;
    },
    onSuccess: (e) => {
      qc.setQueryData(["event", e.id], e);
      qc.invalidateQueries({ queryKey: ["events"] });
    },
  });
}
