import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Monitor, Camera, ImageOff, Sparkles, MousePointerClick, Loader2, ScanSearch,
} from "lucide-react";
import type { InterfaceReport, Severity, UIFinding, UIScreenshot } from "../lib/types";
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

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const hasRegion = (f: UIFinding) => !!f.region && f.region.w > 0.005 && f.region.h > 0.005;

export default function InterfacePanel({ ui, isLive = false }: { ui: InterfaceReport | null; isLive?: boolean }) {
  const shot = ui?.screenshots?.[0] ?? null;
  // natural pixel size of the full-page screenshot — needed so each zoomed crop
  // gets an exact aspect ratio (the page height isn't known ahead of time).
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    setNat(null);
    if (!shot?.data_uri) return;
    const img = new Image();
    img.onload = () => setNat({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = shot.data_uri;
  }, [shot?.id, shot?.data_uri]);

  const findings = useMemo(
    () => [...(shot?.findings ?? [])].sort((a, b) => severityRank(a.severity) - severityRank(b.severity)),
    [shot],
  );
  const located = findings.filter(hasRegion);
  const unlocated = findings.filter((f) => !hasRegion(f));

  // While the run is still streaming and we have no frame yet, show progress.
  if (isLive && !shot) {
    return (
      <div className="flex flex-col items-center justify-center text-center py-20 px-6">
        <Loader2 size={26} className="text-fg-secondary animate-spin mb-3" />
        <div className="text-[15px] text-fg-secondary font-medium">Running your app in a real browser…</div>
        <div className="text-[13px] text-fg-tertiary mt-1.5 max-w-sm">
          UXAgent renders the live server, scrolls the whole page, and reviews the screenshot with Gemma 4 vision.
        </div>
      </div>
    );
  }

  if (!ui || !ui.has_interface || !shot) {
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
  const hasImage = !!shot.data_uri;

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

      {/* full-page overview with every issue numbered + boxed */}
      <Overview shot={shot} servedUrl={ui.served_url} findings={located} onNat={setNat} method={ui.capture_method} />

      {/* the gallery: one zoomed, annotated screenshot per mistake */}
      {hasImage && located.length > 0 && (
        <div>
          <div className="flex items-center gap-2 text-[11px] font-medium text-fg-tertiary mb-3.5">
            <ScanSearch size={13} /> {located.length} issue{located.length !== 1 ? "s" : ""} located on the screen
          </div>
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {located.map((f, i) => (
              <MistakeCard key={f.id} shot={shot} finding={f} index={i} nat={nat} />
            ))}
          </div>
        </div>
      )}

      {/* findings the model couldn't pin to a region — shown as plain rows */}
      {unlocated.length > 0 && (
        <div className="space-y-2.5">
          {hasImage && located.length > 0 && (
            <div className="eyebrow">Other observations</div>
          )}
          {unlocated.map((f, i) => (
            <FindingRow key={f.id} f={f} index={located.length + i} />
          ))}
        </div>
      )}

      {findings.length === 0 && (
        <div className="rounded-card border border-line-subtle bg-ink-card/30 p-8 text-center">
          <Sparkles size={22} className="text-ok mx-auto mb-2" />
          <div className="text-[13.5px] text-fg-secondary font-medium">No issues found on this screen</div>
          <div className="text-[12px] text-fg-tertiary mt-1">The interface reads as clean and considered.</div>
        </div>
      )}
    </div>
  );
}

/* ----- full-page overview, browser-framed, all issues numbered ----- */

function Overview({
  shot,
  servedUrl,
  findings,
  onNat,
  method,
}: {
  shot: UIScreenshot;
  servedUrl?: string | null;
  findings: UIFinding[];
  onNat: (n: { w: number; h: number }) => void;
  method: string;
}) {
  const url = servedUrl || (shot.route?.startsWith("/") ? `localhost${shot.route}` : shot.label);
  const hasImage = !!shot.data_uri;

  return (
    <div className="fade-card overflow-hidden">
      <div className="flex items-center gap-2 px-3.5 h-9 border-b border-line-subtle">
        <span className="w-2.5 h-2.5 rounded-full bg-[#E5484D]/70" />
        <span className="w-2.5 h-2.5 rounded-full bg-[#E0B015]/60" />
        <span className="w-2.5 h-2.5 rounded-full bg-[#30A46C]/60" />
        <div className="ml-2 flex-1 flex items-center">
          <span className="font-mono text-[11px] text-fg-tertiary truncate bg-ink-elevated/60 rounded-md px-2 py-0.5 max-w-full">
            {url}
          </span>
        </div>
        <Monitor size={13} className="text-fg-tertiary" />
      </div>

      <div className="bg-ink-elevated/40 p-3">
        <div className="relative mx-auto overflow-hidden rounded-md border border-line-subtle bg-ink max-h-[560px] overflow-y-auto no-scrollbar">
          {hasImage ? (
            <div className="relative">
              <img
                src={shot.data_uri}
                alt={shot.label}
                className="w-full block select-none"
                draggable={false}
                onLoad={(e) => onNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              />
              {findings.map((f, i) => {
                const r = f.region!;
                const color = SEVERITY_META[f.severity].dot;
                return (
                  <div
                    key={f.id}
                    className="absolute"
                    style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
                  >
                    <span className="absolute inset-0 rounded-[3px]" style={{ border: `1.5px solid ${color}`, background: `${color}12` }} />
                    <span
                      className="absolute -top-2 -left-2 w-[18px] h-[18px] rounded-full flex items-center justify-center text-[10px] font-bold text-black tabular-nums"
                      style={{ background: color, boxShadow: "0 1px 3px rgba(0,0,0,0.5)" }}
                    >
                      {i + 1}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <PlaceholderRender method={method} />
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 px-3.5 py-2 border-t border-line-subtle text-[11.5px] text-fg-tertiary">
        <MousePointerClick size={12} />
        {hasImage ? "Full-page capture — each numbered box is detailed below" : "Heuristic review — live render unavailable for this repo"}
      </div>
    </div>
  );
}

/* ----- one zoomed, annotated screenshot of a single mistake ----- */

const DISPLAY_ASPECT = 1.62; // pixel w/h of each crop card

function MistakeCard({
  shot,
  finding,
  index,
  nat,
}: {
  shot: UIScreenshot;
  finding: UIFinding;
  index: number;
  nat: { w: number; h: number } | null;
}) {
  const r = finding.region!;
  const color = SEVERITY_META[finding.severity].dot;
  const catColor = CATEGORY_COLOR[finding.category] || "#8A8A8E";

  // Build a crop window around the region with breathing room, sized to the
  // card's aspect so the whole image stays correctly aligned.
  const imgAspect = nat ? nat.w / nat.h : 1.4;
  const ratioF = DISPLAY_ASPECT / imgAspect; // target cw/ch in image fractions
  const padX = Math.max(0.05, r.w * 0.75);
  const padY = Math.max(0.04, r.h * 0.75);
  let cw = Math.min(1, r.w + padX * 2);
  let ch = Math.min(1, r.h + padY * 2);
  if (cw / ch < ratioF) cw = Math.min(1, ch * ratioF);
  else ch = Math.min(1, cw / ratioF);
  const cx = clamp(r.x + r.w / 2 - cw / 2, 0, 1 - cw);
  const cy = clamp(r.y + r.h / 2 - ch / 2, 0, 1 - ch);
  // exact aspect once we know the image's true pixel dims; fall back before load
  const cardAspect = nat ? (cw * nat.w) / (ch * nat.h) : DISPLAY_ASPECT;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(index * 0.04, 0.3) }}
      className="fade-card overflow-hidden flex flex-col"
    >
      <div className="relative overflow-hidden bg-ink" style={{ aspectRatio: cardAspect }}>
        <img
          src={shot.data_uri}
          alt={finding.title}
          draggable={false}
          className="absolute select-none"
          style={{ width: `${100 / cw}%`, left: `${(-100 * cx) / cw}%`, top: `${(-100 * cy) / ch}%`, maxWidth: "none" }}
        />
        {/* the square calling out the mistake, with a spotlight dim outside it */}
        <div
          className="absolute rounded-[3px]"
          style={{
            left: `${(100 * (r.x - cx)) / cw}%`,
            top: `${(100 * (r.y - cy)) / ch}%`,
            width: `${(100 * r.w) / cw}%`,
            height: `${(100 * r.h) / ch}%`,
            border: `2px solid ${color}`,
            boxShadow: `0 0 0 4000px rgba(8,8,11,0.55), 0 0 0 1px rgba(0,0,0,0.4) inset`,
          }}
        />
        <span
          className="absolute top-2 left-2 inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[10.5px] font-bold text-black tabular-nums"
          style={{ background: color }}
        >
          {index + 1}
          <span className="font-medium opacity-80">{finding.category}</span>
        </span>
      </div>

      <div className="p-3.5 flex-1">
        <div className="flex items-center gap-1.5 mb-1.5">
          <SeverityBadge severity={finding.severity} small />
          <Tag color={catColor}>{finding.category}</Tag>
        </div>
        <div className="text-[13.5px] font-semibold leading-snug">{finding.title}</div>
        <p className="text-[12.5px] text-fg-secondary leading-relaxed mt-1.5">{finding.description}</p>
        {finding.suggestion && (
          <p className="text-[12.5px] text-fg-tertiary leading-relaxed mt-1.5">
            <span className="text-fg-secondary font-medium">Fix: </span>
            {finding.suggestion}
          </p>
        )}
      </div>
    </motion.div>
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

/* ----- a finding with no locatable region (plain text row) ----- */

function FindingRow({ f, index }: { f: UIFinding; index: number }) {
  const sev = SEVERITY_META[f.severity];
  const catColor = CATEGORY_COLOR[f.category] || "#8A8A8E";
  return (
    <div className="rounded-lg border border-line-subtle bg-ink-card/30 p-3.5">
      <div className="flex items-start gap-2.5">
        <span
          className="shrink-0 mt-0.5 w-[18px] h-[18px] rounded-full flex items-center justify-center text-[10px] font-bold text-black tabular-nums"
          style={{ background: sev.dot }}
        >
          {index + 1}
        </span>
        <div className="min-w-0 flex-1">
          <span className="text-[13.5px] font-semibold">{f.title}</span>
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
    </div>
  );
}
