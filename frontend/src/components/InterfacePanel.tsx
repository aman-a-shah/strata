import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Monitor, Smartphone, Camera, ImageOff, Sparkles, MousePointerClick, Loader2,
  Play, Pause, Film, Image as ImageIcon, Type,
} from "lucide-react";
import type { InterfaceReport, Severity, UIFinding, UIRecording, UIScreenshot } from "../lib/types";
import { EmptyState, SeverityBadge, Tag } from "./primitives";
import HealthRing from "./HealthRing";
import { SEVERITY_META, SEVERITY_ORDER } from "../lib/format";

const CATEGORY_COLOR: Record<string, string> = {
  "AI slop": "#E5484D",
  Hierarchy: "#9D7CD8",
  Contrast: "#E0AF68",
  Spacing: "#7AA2F7",
  Copy: "#7DCFFF",
  Consistency: "#30A46C",
  Accessibility: "#F76B15",
  Responsive: "#5BB98B",
  Polish: "#8A8A8E",
};

const METHOD_META: Record<string, { label: string; dot: string; hint: string }> = {
  live: { label: "Live browser capture", dot: "#30A46C", hint: "Rendered in headless Chromium" },
  "repo-image": { label: "From repo screenshots", dot: "#7AA2F7", hint: "Images committed to the repository" },
  simulated: { label: "Heuristic review", dot: "#E0B015", hint: "Live render unavailable — grounded heuristics" },
  none: { label: "No capture", dot: "#56565C", hint: "" },
};

function severityRank(s: Severity) {
  return SEVERITY_ORDER.indexOf(s);
}

export default function InterfacePanel({ ui, isLive = false }: { ui: InterfaceReport | null; isLive?: boolean }) {
  const screens = ui?.screenshots ?? [];
  const [activeIdx, setActiveIdx] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);

  const active = screens[Math.min(activeIdx, Math.max(0, screens.length - 1))];

  const sortedFindings = useMemo(() => {
    const f = active?.findings ?? [];
    return [...f].sort((a, b) => severityRank(a.severity) - severityRank(b.severity));
  }, [active]);

  // While the run is still streaming and we don't yet have any frames, show a
  // capture-in-progress state rather than the terminal "no interface" verdict.
  if (isLive && screens.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center text-center py-20 px-6">
        <Loader2 size={26} className="text-fg-secondary animate-spin mb-3" />
        <div className="text-[15px] text-fg-secondary font-medium">Capturing the interface…</div>
        <div className="text-[13px] text-fg-tertiary mt-1.5 max-w-sm">
          UXAgent is rendering the app in a headless browser and reviewing the screenshots with vision.
        </div>
      </div>
    );
  }

  if (!ui || !ui.has_interface) {
    return (
      <EmptyState
        icon={<Monitor size={30} />}
        title="No interface detected"
        sub={
          ui?.notes ||
          "This repository doesn't appear to ship a web interface. UXAgent renders front-end apps in a real browser and reviews the screenshots for design issues."
        }
      />
    );
  }

  const method = METHOD_META[ui.capture_method] ?? METHOD_META.none;

  return (
    <div className="space-y-7">
      {/* header: score + summary + capture provenance */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-6">
        <div className="flex items-center gap-5">
          <HealthRing score={ui.score} grade={ui.grade || "—"} size={104} stroke={3} />
          <div>
            <div className="eyebrow mb-1.5">Interface quality</div>
            <p className="text-[13px] text-fg-secondary leading-relaxed max-w-[52ch]">{ui.summary}</p>
          </div>
        </div>
        <div className="lg:ml-auto flex flex-wrap items-center gap-2 shrink-0">
          {ui.framework && <Tag>{ui.framework}</Tag>}
          <span
            className="inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-[11.5px] font-medium border border-line-subtle bg-ink-card"
            title={method.hint}
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: method.dot }} />
            {method.label}
          </span>
          <Tag color="#E5484D">
            {ui.finding_count} issue{ui.finding_count !== 1 ? "s" : ""}
          </Tag>
        </div>
      </div>

      {/* modalities Gemma 4 reasoned over — text + image + video, one model */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="eyebrow mr-1">Gemma 4 read</span>
        <Modality icon={<Type size={12} />} label="Code & copy" on />
        <Modality icon={<ImageIcon size={12} />} label={`${screens.length} screenshot${screens.length !== 1 ? "s" : ""}`} on={screens.length > 0} />
        <Modality
          icon={<Film size={12} />}
          label={ui.recording ? `Interaction recording${ui.recording.captured ? "" : " (synthesized)"}` : "No recording"}
          on={!!ui.recording}
        />
      </div>

      {/* explain why we couldn't render live, when that's the case */}
      {ui.capture_method !== "live" && ui.notes && (
        <div className="flex items-start gap-2 rounded-lg border border-line-subtle bg-ink-card/40 px-3.5 py-2.5 text-[12px] text-fg-tertiary">
          <span className="text-fg-faint shrink-0 mt-px">ⓘ</span>
          <span>
            {ui.capture_method === "simulated"
              ? "Live render unavailable — this review is heuristic. "
              : ui.capture_method === "repo-image"
                ? "Reviewed screenshots committed to the repo. "
                : ""}
            {ui.notes}
          </span>
        </div>
      )}

      {/* screen selector */}
      {screens.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {screens.map((s, i) => (
            <button
              key={s.id}
              onClick={() => {
                setActiveIdx(i);
                setSelected(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium whitespace-nowrap border transition-colors ${
                i === activeIdx
                  ? "border-line-strong bg-ink-card text-fg"
                  : "border-line-subtle bg-ink-card/40 text-fg-tertiary hover:text-fg-secondary"
              }`}
            >
              {s.viewport === "mobile" ? <Smartphone size={13} /> : <Monitor size={13} />}
              {s.label}
              {s.findings.length > 0 && <span className="text-fg-tertiary tabular-nums">{s.findings.length}</span>}
            </button>
          ))}
        </div>
      )}

      {/* viewer + findings */}
      <div className="grid lg:grid-cols-[1fr_minmax(320px,400px)] gap-6 items-start">
        {active && (
          <Screenshot
            shot={active}
            method={ui.capture_method}
            servedUrl={ui.served_url}
            findings={sortedFindings}
            selected={selected}
            onSelect={setSelected}
          />
        )}

        <div className="space-y-2.5">
          {sortedFindings.length === 0 ? (
            <div className="rounded-card border border-line-subtle bg-ink-card/30 p-6 text-center">
              <Sparkles size={22} className="text-ok mx-auto mb-2" />
              <div className="text-[13.5px] text-fg-secondary font-medium">No issues on this screen</div>
              <div className="text-[12px] text-fg-tertiary mt-1">This view reads as clean and considered.</div>
            </div>
          ) : (
            sortedFindings.map((f, i) => (
              <FindingRow
                key={f.id}
                f={f}
                index={i}
                active={selected === f.id}
                onHover={() => setSelected(f.id)}
                onLeave={() => setSelected((s) => (s === f.id ? null : s))}
              />
            ))
          )}
        </div>
      </div>

      {/* VIDEO modality — temporal critique of a scripted interaction recording */}
      {ui.recording && <RecordingPlayer recording={ui.recording} />}
    </div>
  );
}

function Modality({ icon, label, on }: { icon: React.ReactNode; label: string; on: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-[11.5px] font-medium border ${
        on ? "border-line bg-ink-card text-fg-secondary" : "border-line-subtle bg-ink-card/30 text-fg-faint"
      }`}
    >
      <span style={{ color: on ? "#7DCFFF" : undefined }}>{icon}</span>
      {label}
    </span>
  );
}

/* ----- the video modality: interaction recording playback + temporal critique ----- */

function RecordingPlayer({ recording }: { recording: UIRecording }) {
  const frames = recording.frames ?? [];
  const hasFrames = frames.length > 0;
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(hasFrames);

  useEffect(() => {
    if (!playing || !hasFrames) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % frames.length), 1000 / (recording.fps || 2));
    return () => clearInterval(t);
  }, [playing, hasFrames, frames.length, recording.fps]);

  const findings = useMemo(
    () => [...recording.findings].sort((a, b) => severityRank(a.severity) - severityRank(b.severity)),
    [recording.findings],
  );
  const step = recording.script[idx] || recording.script[recording.script.length - 1] || "interaction";

  return (
    <div className="space-y-4 pt-2">
      <div className="flex items-center gap-2">
        <Film size={15} className="text-fg-secondary" />
        <span className="eyebrow">Interaction recording — video critique</span>
        <span
          className="rounded-pill px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide"
          style={{ color: "#7DCFFF", background: "#7DCFFF1a" }}
        >
          video
        </span>
      </div>
      <p className="text-[13px] text-fg-secondary leading-relaxed max-w-[68ch]">{recording.summary}</p>

      <div className="grid lg:grid-cols-[1fr_minmax(300px,380px)] gap-6 items-start">
        {/* player */}
        <div className="fade-card overflow-hidden">
          <div className="flex items-center gap-2 px-3.5 h-9 border-b border-line-subtle">
            <span className="w-2.5 h-2.5 rounded-full bg-[#E5484D]/70" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#E0B015]/60" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#30A46C]/60" />
            <span className="ml-2 font-mono text-[11px] text-fg-tertiary truncate">
              {recording.script.join(" → ") || "load → scroll → interact"}
            </span>
          </div>

          {hasFrames ? (
            <div className="bg-ink-elevated/40 p-3">
              <div className="relative mx-auto overflow-hidden rounded-md border border-line-subtle bg-ink">
                <img src={frames[idx]} alt={`frame ${idx}`} className="w-full block select-none" draggable={false} />
                <span className="absolute top-2 left-2 rounded-md bg-black/60 px-2 py-0.5 text-[10.5px] font-mono text-white/90">
                  {step}
                </span>
              </div>
              {/* filmstrip */}
              <div className="flex items-center gap-1.5 mt-3 overflow-x-auto no-scrollbar">
                {frames.map((f, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      setIdx(i);
                      setPlaying(false);
                    }}
                    className={`relative shrink-0 w-16 h-10 rounded-md overflow-hidden border transition-colors ${
                      i === idx ? "border-line-strong" : "border-line-subtle opacity-60 hover:opacity-100"
                    }`}
                  >
                    <img src={f} alt="" className="w-full h-full object-cover object-top" draggable={false} />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <SyntheticFilmstrip script={recording.script} />
          )}

          <div className="flex items-center gap-3 px-3.5 py-2 border-t border-line-subtle">
            {hasFrames && (
              <button
                onClick={() => setPlaying((p) => !p)}
                className="inline-flex items-center gap-1.5 text-[12px] text-fg-secondary hover:text-fg"
              >
                {playing ? <Pause size={13} /> : <Play size={13} />}
                {playing ? "Pause" : "Play"}
              </button>
            )}
            <span className="text-[11.5px] text-fg-tertiary">
              {hasFrames
                ? `${frames.length} keyframes · sampled to Gemma 4 as an image sequence`
                : "Synthesized — enable live capture (Playwright) for a real recording"}
            </span>
          </div>
        </div>

        {/* temporal findings */}
        <div className="space-y-2.5">
          {findings.length === 0 ? (
            <div className="rounded-card border border-line-subtle bg-ink-card/30 p-6 text-center">
              <Sparkles size={22} className="text-ok mx-auto mb-2" />
              <div className="text-[13.5px] text-fg-secondary font-medium">Smooth interaction</div>
              <div className="text-[12px] text-fg-tertiary mt-1">No temporal issues across the flow.</div>
            </div>
          ) : (
            findings.map((f, i) => <FindingRow key={f.id} f={f} index={i} active={false} onHover={() => {}} onLeave={() => {}} />)
          )}
        </div>
      </div>
    </div>
  );
}

function SyntheticFilmstrip({ script }: { script: string[] }) {
  const steps = script.length ? script : ["load", "scroll", "interact"];
  return (
    <div className="bg-ink-elevated/40 p-3">
      <div className="grid grid-cols-3 gap-2">
        {steps.slice(0, 6).map((s, i) => (
          <div
            key={i}
            className="aspect-[16/10] rounded-md border border-line-subtle bg-dots flex flex-col items-center justify-center gap-1 text-fg-tertiary"
          >
            <Film size={16} />
            <span className="text-[10.5px] font-mono">{s}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ----- screenshot with annotated region overlays ----- */

function Screenshot({
  shot,
  method,
  servedUrl,
  findings,
  selected,
  onSelect,
}: {
  shot: UIScreenshot;
  method: string;
  servedUrl?: string | null;
  findings: UIFinding[];
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const hasImage = !!shot.data_uri;
  const isMobile = shot.viewport === "mobile";
  const url = servedUrl || (shot.route?.startsWith("/") ? `localhost${shot.route}` : shot.label);
  const withRegion = findings.filter((f) => f.region && f.region.w > 0 && f.region.h > 0);

  return (
    <div className="fade-card overflow-hidden">
      {/* browser chrome */}
      <div className="flex items-center gap-2 px-3.5 h-9 border-b border-line-subtle">
        <span className="w-2.5 h-2.5 rounded-full bg-[#E5484D]/70" />
        <span className="w-2.5 h-2.5 rounded-full bg-[#E0B015]/60" />
        <span className="w-2.5 h-2.5 rounded-full bg-[#30A46C]/60" />
        <div className="ml-2 flex-1 flex items-center">
          <span className="font-mono text-[11px] text-fg-tertiary truncate bg-ink-elevated/60 rounded-md px-2 py-0.5 max-w-full">
            {url}
          </span>
        </div>
        {isMobile ? <Smartphone size={13} className="text-fg-tertiary" /> : <Monitor size={13} className="text-fg-tertiary" />}
      </div>

      <div className={`bg-ink-elevated/40 ${isMobile ? "px-[18%] py-4" : "p-3"}`}>
        <div className="relative mx-auto overflow-hidden rounded-md border border-line-subtle bg-ink">
          {hasImage ? (
            <img src={shot.data_uri} alt={shot.label} className="w-full block select-none" draggable={false} />
          ) : (
            <PlaceholderRender method={method} />
          )}

          {/* region annotations (only meaningful over a real image) */}
          {hasImage &&
            withRegion.map((f, i) => {
              const r = f.region!;
              const color = SEVERITY_META[f.severity].dot;
              const on = selected === f.id;
              return (
                <button
                  key={f.id}
                  onMouseEnter={() => onSelect(f.id)}
                  onMouseLeave={() => onSelect(null)}
                  className="absolute group"
                  style={{
                    left: `${r.x * 100}%`,
                    top: `${r.y * 100}%`,
                    width: `${r.w * 100}%`,
                    height: `${r.h * 100}%`,
                  }}
                >
                  <span
                    className="absolute inset-0 rounded-[3px] transition-all duration-150"
                    style={{
                      border: `1.5px solid ${color}`,
                      background: on ? `${color}26` : `${color}10`,
                      boxShadow: on ? `0 0 0 2px ${color}55, 0 8px 24px -8px ${color}` : "none",
                    }}
                  />
                  <span
                    className="absolute -top-2 -left-2 w-[18px] h-[18px] rounded-full flex items-center justify-center text-[10px] font-bold text-black tabular-nums"
                    style={{ background: color, boxShadow: "0 1px 3px rgba(0,0,0,0.5)" }}
                  >
                    {findings.indexOf(f) + 1}
                  </span>
                </button>
              );
            })}
        </div>
      </div>

      <div className="flex items-center gap-2 px-3.5 py-2 border-t border-line-subtle text-[11.5px] text-fg-tertiary">
        <MousePointerClick size={12} />
        {hasImage ? "Hover an issue to locate it on the screen" : "Heuristic review — live render unavailable for this repo"}
      </div>
    </div>
  );
}

function PlaceholderRender({ method }: { method: string }) {
  const Icon = method === "simulated" ? Camera : ImageOff;
  return (
    <div className="aspect-[16/10] w-full bg-dots flex flex-col items-center justify-center gap-2 text-fg-tertiary">
      <Icon size={26} />
      <div className="text-[12.5px]">No rendered frame</div>
      <div className="text-[11px] text-fg-faint max-w-[36ch] text-center px-4">
        UXAgent reviewed this interface from heuristics. Enable live capture (Playwright) to screenshot it in a real browser.
      </div>
    </div>
  );
}

/* ----- a single UI finding row ----- */

function FindingRow({
  f,
  index,
  active,
  onHover,
  onLeave,
}: {
  f: UIFinding;
  index: number;
  active: boolean;
  onHover: () => void;
  onLeave: () => void;
}) {
  const sev = SEVERITY_META[f.severity];
  const catColor = CATEGORY_COLOR[f.category] || "#8A8A8E";
  return (
    <motion.div
      layout
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      className={`rounded-lg border p-3.5 transition-colors cursor-default ${
        active ? "border-line-strong bg-ink-card" : "border-line-subtle bg-ink-card/30 hover:border-line"
      }`}
    >
      <div className="flex items-start gap-2.5">
        <span
          className="shrink-0 mt-0.5 w-[18px] h-[18px] rounded-full flex items-center justify-center text-[10px] font-bold text-black tabular-nums"
          style={{ background: sev.dot }}
        >
          {index + 1}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[13.5px] font-semibold">{f.title}</span>
          </div>
          <div className="flex items-center gap-1.5 mt-1.5">
            <SeverityBadge severity={f.severity} small />
            <Tag color={catColor}>{f.category}</Tag>
          </div>
          <p className="text-[12.5px] text-fg-secondary leading-relaxed mt-2">{f.description}</p>
          {f.suggestion && (
            <p className="text-[12.5px] text-fg-tertiary leading-relaxed mt-1.5">
              <span className="text-fg-secondary font-medium">Fix: </span>
              {f.suggestion}
            </p>
          )}
        </div>
      </div>
    </motion.div>
  );
}
