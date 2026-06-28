import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Zap, Cpu, Check, Play, Loader2 } from "lucide-react";
import { startRace } from "../lib/api";
import type { RaceLane, RaceResult, WSEvent } from "../lib/types";
import { fmtMs, fmtNum, fmtTps } from "../lib/format";
import { Eyebrow } from "./primitives";

type LaneId = "cerebras" | "gpu";

interface LaneState {
  lane: RaceLane;
  text: string;
}

const ACCENT: Record<LaneId, string> = {
  cerebras: "#30A46C",
  gpu: "#E5484D",
};

const TOKEN_CAP = 220;

function emptyLane(id: LaneId): RaceLane {
  return {
    id,
    provider: id === "cerebras" ? "Cerebras" : "GPU baseline",
    model: id === "cerebras" ? "Gemma 4" : "—",
    hardware: id === "cerebras" ? "WSE-3" : "GPU",
    ttft_ms: 0,
    duration_ms: 0,
    tokens: 0,
    tokens_per_sec: 0,
    done: false,
    simulated: false,
    error: null,
  };
}

export default function RaceView() {
  const [running, setRunning] = useState(false);
  const [started, setStarted] = useState(false);
  const [promptLabel, setPromptLabel] = useState("");
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RaceResult | null>(null);
  const [lanes, setLanes] = useState<Record<LaneId, LaneState>>({
    cerebras: { lane: emptyLane("cerebras"), text: "" },
    gpu: { lane: emptyLane("gpu"), text: "" },
  });

  const connRef = useRef<{ close: () => void } | null>(null);

  // Clean up the WS on unmount.
  useEffect(() => {
    return () => {
      connRef.current?.close();
      connRef.current = null;
    };
  }, []);

  function run() {
    // Close any previous connection first.
    connRef.current?.close();
    connRef.current = null;

    setRunning(true);
    setStarted(true);
    setError(null);
    setResult(null);
    setPromptLabel("");
    setPrompt("");
    setLanes({
      cerebras: { lane: emptyLane("cerebras"), text: "" },
      gpu: { lane: emptyLane("gpu"), text: "" },
    });

    connRef.current = startRace((ev: WSEvent) => onEvent(ev));
  }

  function onEvent(ev: WSEvent) {
    switch (ev.type) {
      case "race_started": {
        const d = ev.data as { prompt_label: string; prompt: string; lanes: RaceLane[] };
        setPromptLabel(d.prompt_label ?? "");
        setPrompt(d.prompt ?? "");
        setLanes((prev) => {
          const next = { ...prev };
          for (const l of d.lanes ?? []) {
            next[l.id] = { lane: l, text: "" };
          }
          return next;
        });
        break;
      }
      case "race_token": {
        const d = ev.data as {
          lane: LaneId;
          text?: string;
          tokens: number;
          tokens_per_sec: number;
          ttft_ms: number;
          elapsed_ms: number;
          done?: boolean;
          error?: string | null;
        };
        setLanes((prev) => {
          const cur = prev[d.lane];
          if (!cur) return prev;
          return {
            ...prev,
            [d.lane]: {
              lane: {
                ...cur.lane,
                tokens: d.tokens,
                tokens_per_sec: d.tokens_per_sec,
                ttft_ms: d.ttft_ms,
                duration_ms: d.elapsed_ms,
                done: d.done ?? cur.lane.done,
                error: d.error ?? cur.lane.error,
              },
              text: d.text !== undefined ? d.text : cur.text,
            },
          };
        });
        break;
      }
      case "race_done": {
        const d = ev.data as RaceResult;
        setResult(d);
        setLanes((prev) => {
          const next = { ...prev };
          for (const l of d.lanes ?? []) {
            next[l.id] = { lane: l, text: next[l.id]?.text ?? "" };
          }
          return next;
        });
        setRunning(false);
        connRef.current?.close();
        connRef.current = null;
        break;
      }
      case "error": {
        const d = ev.data as { message?: string };
        setError(d?.message ?? "Race error.");
        setRunning(false);
        break;
      }
      default:
        break;
    }
  }

  const cerebras = lanes.cerebras;
  const gpu = lanes.gpu;
  const cerebrasWon = cerebras.lane.done && !gpu.lane.done && running;

  return (
    <div>
      <div className="flex items-start justify-between gap-4 mb-5">
        <div>
          <Eyebrow>
            <Zap size={13} style={{ color: ACCENT.cerebras }} />
            Live speed race
          </Eyebrow>
          <h2 className="text-[19px] font-semibold tracking-tighter mt-1.5">
            Cerebras vs GPU, same prompt
          </h2>
          <p className="text-[12.5px] text-fg-secondary mt-1 max-w-md leading-relaxed">
            One prompt, fired at both providers at once. Watch the tokens stream in real time.
          </p>
        </div>
        <button className="btn-primary shrink-0" onClick={run} disabled={running}>
          {running ? (
            <>
              <Loader2 size={14} className="animate-spin" />
              Racing…
            </>
          ) : (
            <>
              <Play size={14} />
              {started ? "Run again" : "Run the race"}
            </>
          )}
        </button>
      </div>

      {error && (
        <div
          className="mb-4 rounded-btn px-3.5 py-2.5 text-[12.5px]"
          style={{ background: "rgba(229,72,77,0.10)", color: "#E5484D" }}
        >
          {error}
        </div>
      )}

      {prompt && (
        <div className="mb-4 rounded-card border border-line-subtle bg-ink-card px-4 py-3">
          <div className="text-[11px] uppercase tracking-wide text-fg-tertiary font-medium mb-1.5">
            Same prompt, both providers:
          </div>
          <div className="text-[12.5px] text-fg-secondary leading-relaxed">
            {promptLabel && (
              <span className="text-fg font-medium mr-1.5">{promptLabel} —</span>
            )}
            {prompt}
          </div>
        </div>
      )}

      {result && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="mb-4 rounded-card border px-5 py-4 flex flex-wrap items-center gap-x-8 gap-y-3"
          style={{ borderColor: "rgba(48,164,108,0.28)", background: "rgba(48,164,108,0.06)" }}
        >
          <div>
            <div className="flex items-baseline gap-1.5">
              <span
                className="text-[30px] font-bold tracking-tightest tabular-nums"
                style={{ color: ACCENT.cerebras }}
              >
                {fmtTps(result.speedup)}×
              </span>
              <span className="text-[13px] text-fg-secondary">faster</span>
            </div>
            <div className="text-[11.5px] text-fg-tertiary mt-0.5">end-to-end throughput</div>
          </div>
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-[22px] font-bold tracking-tighter tabular-nums text-fg">
                {fmtTps(result.ttft_speedup)}×
              </span>
              <span className="text-[13px] text-fg-secondary">faster first token</span>
            </div>
            <div className="text-[11.5px] text-fg-tertiary mt-0.5">time-to-first-token</div>
          </div>
          <div className="text-[12px] text-fg-tertiary leading-relaxed">
            Cerebras finished in{" "}
            <span className="text-fg font-medium tabular-nums">{fmtMs(cerebras.lane.duration_ms)}</span>
            {" · "}GPU took{" "}
            <span className="text-fg font-medium tabular-nums">{fmtMs(gpu.lane.duration_ms)}</span>
          </div>
        </motion.div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        <LaneCard state={cerebras} accent={ACCENT.cerebras} icon={<Zap size={14} />} won={cerebrasWon} />
        <LaneCard state={gpu} accent={ACCENT.gpu} icon={<Cpu size={14} />} won={false} />
      </div>

      {!started && (
        <div className="text-[11.5px] text-fg-tertiary mt-4 leading-relaxed">
          Press “Run the race” to stream the same prompt through Cerebras (Gemma 4) and a GPU baseline
          side by side. Cerebras typically finishes while the GPU lane is still generating.
        </div>
      )}
    </div>
  );
}

function LaneCard({
  state,
  accent,
  icon,
  won,
}: {
  state: LaneState;
  accent: string;
  icon: React.ReactNode;
  won: boolean;
}) {
  const { lane, text } = state;
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll the streaming text to the bottom as it grows.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text]);

  const pct = lane.done ? 100 : Math.min(100, (lane.tokens / TOKEN_CAP) * 100);

  return (
    <div
      className="relative rounded-card border border-line-subtle bg-ink-card overflow-hidden"
      style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,0.04)" }}
    >
      {/* Accent edge */}
      <div className="absolute left-0 top-0 bottom-0 w-[3px]" style={{ background: accent, opacity: 0.85 }} />

      {/* Finish-line badge */}
      {won && (
        <motion.div
          initial={{ opacity: 0, scale: 0.9, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-[11.5px] font-semibold"
          style={{ background: ACCENT.cerebras, color: "#06140C" }}
        >
          <Check size={12} />
          Done — GPU still generating…
        </motion.div>
      )}

      <div className="p-4 pl-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="inline-flex items-center justify-center w-7 h-7 rounded-pill shrink-0"
              style={{ background: `${accent}1A`, color: accent }}
            >
              {icon}
            </span>
            <div className="min-w-0">
              <div className="text-[14px] font-semibold tracking-tight truncate">{lane.provider}</div>
              <div className="font-mono text-[11px] text-fg-tertiary truncate">{lane.model}</div>
            </div>
          </div>
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <span
              className="inline-flex items-center rounded-pill px-2 py-0.5 text-[11px] font-medium border"
              style={{ color: "#8A8A8E", borderColor: "#242428", background: "transparent" }}
            >
              {lane.hardware}
            </span>
            {lane.simulated && (
              <span className="rounded-pill px-2 py-0.5 text-[10.5px] text-fg-tertiary bg-ink-elevated">
                simulated
              </span>
            )}
          </div>
        </div>

        {/* Metrics row */}
        <div className="flex items-end justify-between gap-3 mb-3">
          <div>
            <div className="flex items-baseline gap-1">
              <span
                className="text-[24px] font-bold tracking-tighter tabular-nums"
                style={{ color: accent }}
              >
                {fmtTps(lane.tokens_per_sec)}
              </span>
              <span className="text-[11px] text-fg-tertiary">tok/sec</span>
            </div>
          </div>
          <div className="flex gap-5 text-right">
            <MiniMetric label="TTFT" value={lane.ttft_ms > 0 ? fmtMs(lane.ttft_ms) : "—"} />
            <MiniMetric label="tokens" value={fmtNum(lane.tokens)} />
            <MiniMetric label="elapsed" value={lane.duration_ms > 0 ? fmtMs(lane.duration_ms) : "—"} />
          </div>
        </div>

        {/* Progress bar */}
        <div className="h-[5px] rounded-full bg-ink-elevated overflow-hidden mb-3">
          <motion.div
            className="h-full rounded-full"
            style={{ background: accent }}
            animate={{ width: `${pct}%` }}
            transition={{ duration: 0.2, ease: "easeOut" }}
          />
        </div>

        {/* Streaming text */}
        <div
          ref={scrollRef}
          className="max-h-[220px] min-h-[120px] overflow-y-auto rounded-btn border border-line-subtle bg-ink-elevated px-3 py-2.5 font-mono text-[12.5px] leading-relaxed text-fg-secondary whitespace-pre-wrap break-words"
        >
          {lane.error ? (
            <span className="text-[12.5px]" style={{ color: "#E5484D" }}>
              {lane.error}
            </span>
          ) : text ? (
            <>
              {text}
              {!lane.done && (
                <span
                  className="inline-block w-[7px] h-[14px] ml-0.5 align-middle animate-pulse"
                  style={{ background: accent }}
                />
              )}
            </>
          ) : (
            <span className="text-fg-faint">
              {lane.done ? "(no output)" : "waiting for tokens…"}
            </span>
          )}
        </div>

        {/* Footer status */}
        <div className="flex items-center justify-between mt-2.5 text-[11px]">
          <span className="text-fg-tertiary">
            {lane.done ? (
              <span className="inline-flex items-center gap-1" style={{ color: accent }}>
                <Check size={11} />
                finished in {fmtMs(lane.duration_ms)}
              </span>
            ) : text ? (
              "generating…"
            ) : (
              "idle"
            )}
          </span>
        </div>
      </div>
    </div>
  );
}

function MiniMetric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[13px] font-semibold tabular-nums text-fg">{value}</div>
      <div className="text-[10.5px] uppercase tracking-wide text-fg-tertiary mt-0.5">{label}</div>
    </div>
  );
}
