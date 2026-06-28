import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import type { Severity } from "../lib/types";
import { SEVERITY_META } from "../lib/format";

export function Logo({ size = 26, withWord = true }: { size?: number; withWord?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
        <path d="M16 4L28 10L16 16L4 10L16 4Z" stroke="white" strokeWidth="0.63" strokeLinejoin="round" />
        <path d="M4 16L16 22L28 16" stroke="white" strokeWidth="0.63" strokeLinejoin="round" opacity="0.6" />
        <path d="M4 22L16 28L28 22" stroke="white" strokeWidth="0.63" strokeLinejoin="round" opacity="0.32" />
      </svg>
      {withWord && <span className="text-[17px] font-semibold tracking-tighter">Strata</span>}
    </div>
  );
}

export function Eyebrow({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`eyebrow ${className}`}>{children}</div>;
}

export function SeverityBadge({ severity, small = false }: { severity: Severity; small?: boolean }) {
  const m = SEVERITY_META[severity];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-pill font-medium ${
        small ? "px-1.5 py-0.5 text-[11px]" : "px-2 py-[3px] text-[12px]"
      }`}
      style={{ background: m.bg, color: m.color }}
    >
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: m.dot }} />
      {m.label}
    </span>
  );
}

export function Tag({ children, color }: { children: React.ReactNode; color?: string }) {
  return (
    <span
      className="inline-flex items-center rounded-pill px-2 py-0.5 text-[11px] font-medium border"
      style={{
        color: color || "#8A8A8E",
        borderColor: color ? `${color}33` : "#242428",
        background: color ? `${color}12` : "transparent",
      }}
    >
      {children}
    </span>
  );
}

export function CopyButton({ text, label = "Copy", className = "" }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className={`btn-outline px-2.5 py-1.5 text-[12px] ${className}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        } catch {
          /* noop */
        }
      }}
    >
      {copied ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
      {copied ? "Copied" : label}
    </button>
  );
}

/** Smoothly animates a number toward `value`. */
export function useCountUp(value: number, durationMs = 700) {
  const [display, setDisplay] = useState(0);
  const fromRef = useRef(0);
  const startRef = useRef<number | null>(null);
  useEffect(() => {
    fromRef.current = display;
    startRef.current = null;
    let raf = 0;
    const tick = (t: number) => {
      if (startRef.current === null) startRef.current = t;
      const p = Math.min(1, (t - startRef.current) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(fromRef.current + (value - fromRef.current) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, durationMs]);
  return display;
}

export function Stat({ label, value, sub, accent }: { label: string; value: React.ReactNode; sub?: string; accent?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="text-[11px] uppercase tracking-wide text-fg-tertiary font-medium">{label}</div>
      <div className="text-[22px] font-semibold tabular-nums" style={accent ? { color: accent } : undefined}>
        {value}
      </div>
      {sub && <div className="text-[12px] text-fg-tertiary">{sub}</div>}
    </div>
  );
}

export function Spinner({ size = 14 }: { size?: number }) {
  return (
    <svg className="animate-spin" width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" opacity="0.2" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function EmptyState({ icon, title, sub }: { icon?: React.ReactNode; title: string; sub?: string }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-20 px-6">
      {icon && <div className="text-fg-faint mb-3">{icon}</div>}
      <div className="text-[15px] text-fg-secondary font-medium">{title}</div>
      {sub && <div className="text-[13px] text-fg-tertiary mt-1.5 max-w-sm">{sub}</div>}
    </div>
  );
}
