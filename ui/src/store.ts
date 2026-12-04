import { create } from "zustand";
import type { Verdict } from "./api";

export type Filter = "all" | Verdict;

/** UI state only. Server data lives in TanStack Query's cache, never copied in here. */
interface UIState {
  selectedId?: string;
  filter: Filter;
  askOpen: boolean;
  ask: { question: string; user: string; repo: string };
  select: (id?: string) => void;
  setFilter: (f: Filter) => void;
  setAskOpen: (open: boolean) => void;
  setAsk: (patch: Partial<UIState["ask"]>) => void;
}

export const useUI = create<UIState>((set) => ({
  filter: "all",
  askOpen: false,
  ask: { question: "How do I release on a Friday?", user: "maya", repo: "northwind/billing" },
  select: (selectedId) => set({ selectedId }),
  setFilter: (filter) => set({ filter }),
  setAskOpen: (askOpen) => set({ askOpen }),
  setAsk: (patch) => set((s) => ({ ask: { ...s.ask, ...patch } })),
}));
