import { motion } from "framer-motion";
import { Monitor, MousePointerClick } from "lucide-react";

/* ------------------------------------------------------------------ *
 * Marketing counterpart to <CodeDiff>: a browser-framed screenshot of
 * a generic, one-shot "AI slop" landing page with Strata's annotations
 * pinned over the problems — the exact treatment the Interface tab
 * gives a real captured app. Built from divs (no asset) so it stays
 * crisp and on-brand.
 * ------------------------------------------------------------------ */

type Pin = { n: number; x: number; y: number; label: string; sev: string };

const PINS: Pin[] = [
  { n: 1, x: 50, y: 30, label: "Placeholder hero copy", sev: "#E5484D" },
  { n: 2, x: 50, y: 46, label: "Low-contrast body text", sev: "#F76B15" },
  { n: 3, x: 24, y: 72, label: "Emoji used as icons", sev: "#E0B015" },
  { n: 4, x: 50, y: 56, label: "Default, unstyled CTA", sev: "#E0B015" },
];

const ISSUES = [
  { n: 1, cat: "AI slop", text: "“Welcome to Your Company” is placeholder copy that never got replaced.", color: "#E5484D" },
  { n: 2, cat: "Contrast", text: "Grey-on-gradient body text fails the WCAG AA 4.5:1 ratio.", color: "#F76B15" },
  { n: 3, cat: "AI slop", text: "Emoji stand in for real icons and render inconsistently.", color: "#E0B015" },
  { n: 4, cat: "Polish", text: "The primary action is a flat default button with no states.", color: "#E0B015" },
];

export default function UIReview() {
  return (
    <section className="max-w-[1180px] mx-auto px-6 md:px-10 py-20 border-t border-line-subtle">
      <div className="grid md:grid-cols-2 gap-8 mb-12">
        <div>
          <div className="eyebrow">From screenshot to fix</div>
          <h2 className="text-[30px] md:text-[40px] font-bold tracking-tighter leading-[1.08] mt-3">
            <span className="text-display">See your interface</span>{" "}
            <span className="text-fg-faint">through fresh eyes.</span>
          </h2>
        </div>
        <div className="md:pt-2">
          <p className="text-[16px] text-fg-secondary leading-relaxed">
            For any app with a UI, Strata opens it in a real browser, screenshots it, and reviews the result with
            Gemma 4 vision — pinning the “AI slop” a discerning designer would catch: placeholder copy, emoji icons,
            low contrast, weak hierarchy and stock gradients, each located right on the screen.
          </p>
          <div className="mt-5 inline-flex items-center gap-1.5 text-[13px] text-fg-secondary font-mono">
            EX 0.3 · UXAgent <Monitor size={13} className="text-fg-tertiary" />
          </div>
        </div>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 18 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-80px" }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        className="fade-card overflow-hidden grid lg:grid-cols-[1.4fr_1fr]"
      >
        {/* browser-framed mock with annotation pins */}
        <div className="border-b lg:border-b-0 lg:border-r border-line-subtle">
          <div className="flex items-center gap-2 px-3.5 h-9 border-b border-line-subtle">
            <span className="w-2.5 h-2.5 rounded-full bg-[#E5484D]/70" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#E0B015]/60" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#30A46C]/60" />
            <span className="ml-2 font-mono text-[11px] text-fg-tertiary">localhost:5173</span>
            <Monitor size={13} className="text-fg-tertiary ml-auto" />
          </div>
          <div className="p-3">
            <div className="relative rounded-md overflow-hidden border border-line-subtle">
              <SlopMock />
              {PINS.map((p) => (
                <span
                  key={p.n}
                  className="absolute -translate-x-1/2 -translate-y-1/2"
                  style={{ left: `${p.x}%`, top: `${p.y}%` }}
                >
                  <span
                    className="w-[18px] h-[18px] rounded-full flex items-center justify-center text-[10px] font-bold text-black tabular-nums ring-2 ring-black/30"
                    style={{ background: p.sev }}
                  >
                    {p.n}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* issue list */}
        <div className="p-4 sm:p-5">
          <div className="flex items-center gap-2 text-[11px] font-medium text-fg-tertiary mb-3.5">
            <MousePointerClick size={13} /> {ISSUES.length} interface issues found
          </div>
          <div className="space-y-2.5">
            {ISSUES.map((it) => (
              <div key={it.n} className="flex items-start gap-2.5">
                <span
                  className="shrink-0 mt-0.5 w-[18px] h-[18px] rounded-full flex items-center justify-center text-[10px] font-bold text-black tabular-nums"
                  style={{ background: it.color }}
                >
                  {it.n}
                </span>
                <div className="min-w-0">
                  <span
                    className="inline-flex items-center rounded-pill px-2 py-0.5 text-[10.5px] font-medium border"
                    style={{ color: it.color, borderColor: `${it.color}33`, background: `${it.color}12` }}
                  >
                    {it.cat}
                  </span>
                  <p className="text-[12.5px] text-fg-secondary leading-relaxed mt-1">{it.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </motion.div>
    </section>
  );
}

/* a deliberately generic, slop-y landing page, drawn with divs */
function SlopMock() {
  return (
    <div className="aspect-[16/10] w-full flex flex-col" style={{ background: "#000000" }}>
      <div className="flex items-center justify-between px-4 py-2.5">
        <span className="text-[11px] font-bold text-white/90">🛒 YourBrand</span>
        <div className="flex gap-2.5">
          {["Home", "Products", "About"].map((l) => (
            <span key={l} className="text-[9px] text-white/45">
              {l}
            </span>
          ))}
        </div>
      </div>
      <div className="flex-1 flex flex-col items-center justify-center text-center px-6">
        <div className="text-[17px] font-bold text-white/95">Welcome to Your Company</div>
        <div className="text-[9.5px] text-white/35 max-w-[28ch] mt-1.5 leading-relaxed">
          Lorem ipsum dolor sit amet, consectetur adipiscing elit. Synergize scalable solutions today.
        </div>
        <div className="mt-3 px-3.5 py-1.5 rounded text-[9.5px] text-white/70" style={{ background: "#5b67c8" }}>
          Click Here
        </div>
      </div>
      <div className="flex gap-2.5 px-6 pb-5">
        {["🚀", "💡", "✨"].map((e, i) => (
          <div key={i} className="flex-1 rounded p-2.5" style={{ background: "rgba(255,255,255,0.07)" }}>
            <div className="text-[15px]">{e}</div>
            <div className="h-1.5 w-2/3 rounded-full bg-white/15 mt-1.5" />
            <div className="h-1 w-full rounded-full bg-white/8 mt-1" />
          </div>
        ))}
      </div>
    </div>
  );
}
