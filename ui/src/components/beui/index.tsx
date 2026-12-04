/**
 * Stand-ins for beUI Pro components.
 *
 * beUI Pro (pro.beui.dev) is a paid, licence-gated shadcn registry and was not reachable
 * from the environment this was built in. These follow beUI's conventions (Motion +
 * Tailwind, copy-in components under components/beui) and the same props shape, so with
 * a licence each one is replaced by `npx shadcn add <beui-pro-url>` and the import kept.
 *   Badge      -> beUI Animated Badge
 *   Tabs       -> beUI Expandable Tabs
 *   Accordion  -> beUI Bouncy Accordion
 *   Card, Button, Spinner -> beUI primitives
 */
import { AnimatePresence, motion } from "motion/react";
import clsx from "clsx";
import { useState, type ReactNode } from "react";

export const cn = clsx;

const TONES = {
  neutral: "bg-stone-100 text-stone-700 ring-stone-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-rose-50 text-rose-700 ring-rose-200",
  blue: "bg-sky-50 text-sky-800 ring-sky-200",
  green: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  violet: "bg-violet-50 text-violet-800 ring-violet-200",
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ tone = "neutral", children, pulse, className }: { tone?: Tone; children: ReactNode; pulse?: boolean; className?: string }) {
  return (
    <motion.span
      layout
      initial={{ scale: 0.85, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 500, damping: 30 }}
      className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset whitespace-nowrap", TONES[tone], className)}
    >
      {pulse && (
        <span className="relative flex size-1.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-50" />
          <span className="relative inline-flex size-1.5 rounded-full bg-current" />
        </span>
      )}
      {children}
    </motion.span>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-2xl border border-stone-200/80 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]", className)}>{children}</div>;
}

export function Button({ children, onClick, disabled, variant = "primary", type = "button" }: {
  children: ReactNode; onClick?: () => void; disabled?: boolean; variant?: "primary" | "ghost"; type?: "button" | "submit";
}) {
  return (
    <motion.button
      type={type}
      whileTap={{ scale: 0.96 }}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors disabled:opacity-50",
        variant === "primary" ? "bg-stone-900 text-stone-50 hover:bg-stone-700" : "text-stone-600 hover:bg-stone-100",
      )}
    >
      {children}
    </motion.button>
  );
}

export function Tabs<T extends string>({ items, value, onChange }: { items: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-full bg-stone-100 p-1">
      {items.map((it) => (
        <button key={it.value} onClick={() => onChange(it.value)} className="relative rounded-full px-3 py-1 text-xs font-medium">
          {value === it.value && (
            <motion.span layoutId="beui-tab-pill" className="absolute inset-0 rounded-full bg-white shadow-sm" transition={{ type: "spring", stiffness: 450, damping: 32 }} />
          )}
          <span className={cn("relative", value === it.value ? "text-stone-900" : "text-stone-500")}>
            {it.label}
            {it.count != null && <span className="ml-1 tabular-nums text-stone-400">{it.count}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

export function Accordion({ title, children, defaultOpen = false, right }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean; right?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-stone-100 last:border-0">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 py-2.5 text-left">
        <motion.span animate={{ rotate: open ? 90 : 0 }} transition={{ type: "spring", stiffness: 400, damping: 20 }} className="text-stone-400">›</motion.span>
        <span className="min-w-0 flex-1 text-sm">{title}</span>
        {right}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 26 }}
            className="overflow-hidden"
          >
            <div className="pb-3 pl-6">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Spinner() {
  return <motion.span className="inline-block size-3.5 rounded-full border-2 border-current border-r-transparent" animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.7, ease: "linear" }} />;
}
