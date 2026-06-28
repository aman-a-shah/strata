import { motion } from "framer-motion";
import { FileCode2, ShieldAlert, ArrowRight } from "lucide-react";
import { tokenize, TOKEN_COLOR } from "../lib/highlight";

/* ------------------------------------------------------------------ *
 * A Linear-style structural diff: a file header, an attached agent
 * comment, then two syntax-highlighted columns — the current code on
 * the left (removed, red) and Strata's suggested rewrite on the right
 * (added, green). The whole panel dissolves into the page at the
 * bottom via the shared .fade-card treatment.
 * ------------------------------------------------------------------ */

// Side-by-side rows. `change` marks a line Strata rewrites; everything
// else is shared context shown identically on both sides.
const ROWS: { left: string; right: string; change: boolean }[] = [
  { left: "from db import connection", right: "from db import connection", change: false },
  { left: "", right: "", change: false },
  { left: "def get_order(order_id):", right: "def get_order(order_id: int) -> Order | None:", change: true },
  { left: "    cur = connection.cursor()", right: "    cur = connection.cursor()", change: false },
  {
    left: '    query = "SELECT * FROM orders WHERE id = " + order_id',
    right: '    query = "SELECT * FROM orders WHERE id = %s"',
    change: true,
  },
  { left: "    cur.execute(query)", right: "    cur.execute(query, (order_id,))", change: true },
  { left: "    return cur.fetchone()", right: "    return cur.fetchone()", change: false },
  { left: "", right: "", change: false },
  { left: "def list_orders(user):", right: "def list_orders(user: User):", change: true },
  { left: "    cur = connection.cursor()", right: "    cur = connection.cursor()", change: false },
  { left: "    cur.execute(", right: "    cur.execute(", change: false },
  {
    left: `        "SELECT * FROM orders WHERE user = '%s'" % user`,
    right: `        "SELECT * FROM orders WHERE user = %s", (user.id,)`,
    change: true,
  },
  { left: "    )", right: "    )", change: false },
  { left: "    return cur.fetchall()", right: "    return cur.fetchall()", change: false },
];

/* Syntax highlighting is shared with the in-product Refactors diff via
   ../lib/highlight, so marketing and product render code identically. */

function Code({ src }: { src: string }) {
  if (!src) return <span>&nbsp;</span>;
  return (
    <>
      {tokenize(src, "python").map((tk, i) => (
        <span key={i} style={{ color: TOKEN_COLOR[tk.c] }}>
          {tk.t}
        </span>
      ))}
    </>
  );
}

function Column({ side }: { side: "left" | "right" }) {
  const removed = side === "left";
  const accent = removed ? "#E5484D" : "#30A46C";
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2 px-4 h-9 border-b border-line-subtle">
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: accent }} />
        <span className="font-mono text-[10.5px] tracking-[0.16em] uppercase text-fg-tertiary">
          {removed ? "Before · current" : "After · Strata suggests"}
        </span>
      </div>
      <div className="overflow-x-auto no-scrollbar py-2">
        {ROWS.map((r, idx) => {
          const code = removed ? r.left : r.right;
          const changed = r.change;
          const bg = changed ? (removed ? "rgba(229,72,77,0.07)" : "rgba(48,164,108,0.08)") : "transparent";
          return (
            <div
              key={idx}
              className="flex items-stretch leading-[1.55]"
              style={{ background: bg, borderLeft: `2px solid ${changed ? accent + "99" : "transparent"}` }}
            >
              <span className="select-none shrink-0 w-9 pr-2 text-right font-mono text-[11px] text-fg-faint tabular-nums">
                {String(idx + 1).padStart(2, "0")}
              </span>
              <code className="font-mono text-[12.5px] whitespace-pre pr-4">
                <Code src={code} />
              </code>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function CodeDiff() {
  return (
    <section className="max-w-[1180px] mx-auto px-6 md:px-10 py-20 border-t border-line-subtle">
      <div className="grid md:grid-cols-2 gap-8 mb-12">
        <div>
          <Eyebrow />
          <h2 className="text-[30px] md:text-[40px] font-bold tracking-tighter leading-[1.08] mt-3">
            <span className="text-display">Every finding ships</span>{" "}
            <span className="text-fg-faint">with the fix.</span>
          </h2>
        </div>
        <div className="md:pt-2">
          <p className="text-[16px] text-fg-secondary leading-relaxed">
            Strata doesn't stop at a warning. RefactorAgent rewrites the offending code into a concrete,
            copy-paste-ready patch — mapped to a CWE, with the reasoning attached — so you can read the
            change at a glance and merge it.
          </p>
          <div className="mt-5 inline-flex items-center gap-1.5 text-[13px] text-fg-secondary font-mono">
            EX 0.2 · RefactorAgent <ArrowRight size={13} className="text-fg-tertiary" />
          </div>
        </div>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 18 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-80px" }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        className="fade-card overflow-hidden"
      >
        {/* file header */}
        <div className="flex items-center justify-between gap-3 px-4 h-12 border-b border-line-subtle">
          <div className="flex items-center gap-2 font-mono text-[12.5px] text-fg-secondary min-w-0">
            <FileCode2 size={14} className="text-fg-tertiary shrink-0" />
            <span className="truncate">services/api/orders.py</span>
          </div>
          <span className="flex items-center gap-1.5 shrink-0 text-[11px] font-medium px-2 py-1 rounded-pill" style={{ color: "#E5484D", background: "rgba(229,72,77,0.12)" }}>
            <span className="w-1.5 h-1.5 rounded-full bg-sev-critical" /> Critical · SQL injection
          </span>
        </div>

        {/* attached agent feedback */}
        <div className="flex items-start gap-2.5 px-4 py-3 border-b border-line-subtle" style={{ background: "rgba(229,72,77,0.035)" }}>
          <ShieldAlert size={15} className="text-sev-critical mt-[1px] shrink-0" />
          <div className="text-[12.5px] leading-relaxed">
            <span className="font-semibold">VulnAgent</span>
            <span className="text-fg-tertiary"> · CWE-89 · line 5</span>
            <p className="text-fg-secondary mt-0.5">
              <code className="font-mono text-[12px] text-fg">order_id</code> is concatenated directly into the
              query string — an attacker can inject arbitrary SQL. Bind the input as a parameter instead.
            </p>
          </div>
        </div>

        {/* side-by-side diff */}
        <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-line-subtle">
          <Column side="left" />
          <Column side="right" />
        </div>
      </motion.div>
    </section>
  );
}

function Eyebrow() {
  return <div className="eyebrow">From finding to patch</div>;
}
