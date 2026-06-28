import { motion } from "framer-motion";

/* ------------------------------------------------------------------ *
 * Isometric blueprint diagrams. Drawn as technical schematics — visible
 * edges as hairlines, hidden edges dashed, node dots at vertices — so
 * the set reads like a drafting plate rather than a product render. Each
 * SVG auto-fits its viewBox to the generated geometry, so the art always
 * sits centered. A small mono "FIG 0.x" caption annotates each plate.
 * ------------------------------------------------------------------ */

const COS = Math.cos(Math.PI / 6); // 30°
const SIN = Math.sin(Math.PI / 6);
const S = 26;

type P = [number, number];
type Seg = { a: P; b: P; dash?: boolean; faint?: boolean };
type Face = { pts: P[]; fill: string; stroke?: string; sw?: number };
type Dot = { p: P; r: number };

function iso(x: number, y: number, z: number, s = S): P {
  return [(x - y) * COS * s, (x + y) * SIN * s - z * s];
}

/* ----- FIG 0.1 — nested wireframe cube (an X-ray of the codebase) ----- */

function cube(ox: number, oy: number, oz: number, n: number) {
  // 8 vertices indexed by bits: i = a + 2b + 4c  ->  (a,b,c)·n
  const v: P[] = [];
  for (let i = 0; i < 8; i++) {
    const a = i & 1, b = (i >> 1) & 1, c = (i >> 2) & 1;
    v.push(iso(ox + a * n, oy + b * n, oz + c * n));
  }
  // edges connect vertices differing in exactly one bit; the three edges
  // incident to vertex 0 (the occluded back-bottom corner) are hidden.
  const edges: Seg[] = [];
  for (let i = 0; i < 8; i++)
    for (const bit of [1, 2, 4]) {
      const j = i | bit;
      if (j !== i && i < j && (i & bit) === 0) {
        const hidden = i === 0;
        edges.push({ a: v[i], b: v[j], dash: hidden, faint: hidden });
      }
    }
  return { v, edges };
}

function xrayShapes() {
  const N = 3.4;
  const outer = cube(0, 0, 0, N);
  const innerN = N * 0.44;
  const off = (N - innerN) / 2;
  const inner = cube(off, off, off, innerN);
  const connectors: Seg[] = outer.v.map((p, i) => ({
    a: p,
    b: inner.v[i],
    dash: i === 0,
    faint: true,
  }));
  const dots: Dot[] = outer.v.filter((_, i) => i !== 0).map((p) => ({ p, r: 1.5 }));
  return { segs: [...outer.edges, ...inner.edges, ...connectors], dots, faces: [] as Face[] };
}

/* ----- FIG 0.2 — six agents running in parallel (a solid column block) ----- */

// A solid isometric box: its three visible faces (top lit, sides shaded),
// returned back-to-front-safe via opaque fills, plus its top-centre point.
function boxSolid(ox: number, oy: number, w: number, d: number, h: number) {
  const p = (x: number, y: number, z: number) => iso(ox + x, oy + y, z);
  const faces: Face[] = [
    { fill: "#15151A", stroke: STROKE, sw: 1, pts: [p(0, 0, h), p(w, 0, h), p(w, d, h), p(0, d, h)] }, // top
    { fill: "#0C0C0F", stroke: STROKE, sw: 1, pts: [p(w, 0, h), p(w, d, h), p(w, d, 0), p(w, 0, 0)] }, // right
    { fill: "#09090C", stroke: STROKE, sw: 1, pts: [p(0, d, h), p(w, d, h), p(w, d, 0), p(0, d, 0)] }, // left
  ];
  return { faces, top: iso(ox + w / 2, oy + d / 2, h) };
}

function columnsShapes() {
  const sp = 1.55;
  const fw = 1.05;
  const planeMax = 2 * sp + fw;
  const plane: Face = {
    fill: "rgba(255,255,255,0.014)",
    pts: [
      iso(-0.25, -0.25, 0),
      iso(planeMax + 0.25, -0.25, 0),
      iso(planeMax + 0.25, planeMax - 0.65, 0),
      iso(-0.25, planeMax - 0.65, 0),
    ],
  };
  // 3 × 2 grid of columns; height encodes each agent's "workload"
  const heights = [
    [1.5, 2.7, 1.9], // back row  (j = 0)
    [2.3, 1.35, 2.95], // front row (j = 1)
  ];
  const cells: { ox: number; oy: number; h: number }[] = [];
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 3; i++) cells.push({ ox: i * sp, oy: j * sp, h: heights[j][i] });
  // paint back-to-front so nearer columns occlude farther ones
  cells.sort((a, b) => a.ox + a.oy - (b.ox + b.oy));

  const faces: Face[] = [plane];
  const dots: Dot[] = [];
  for (const c of cells) {
    const b = boxSolid(c.ox, c.oy, fw, fw, c.h);
    faces.push(...b.faces);
    dots.push({ p: b.top, r: 1.5 });
  }
  return { faces, segs: [] as Seg[], dots };
}

/* ----- FIG 0.3 — throughput field (a wave of posts) ----- */

function fieldShapes() {
  const G = 6;
  const step = 0.78;
  const plane: Face = {
    fill: "rgba(255,255,255,0.015)",
    pts: [iso(0, 0, 0), iso(G * step, 0, 0), iso(G * step, G * step, 0), iso(0, G * step, 0)],
  };
  const segs: Seg[] = [];
  const dots: Dot[] = [];
  for (let i = 0; i <= G; i++)
    for (let j = 0; j <= G; j++) {
      const x = i * step, y = j * step;
      // a smooth ridge running across the field
      const h = 0.5 + 1.7 * (0.5 + 0.5 * Math.cos((i - G / 2) * 0.7)) * (0.45 + 0.55 * (j / G));
      segs.push({ a: iso(x, y, 0), b: iso(x, y, h), faint: (i + j) % 2 === 1 });
      dots.push({ p: iso(x, y, h), r: 1.1 });
    }
  return { segs, faces: [plane], dots };
}

/* ---------------------------- renderer ---------------------------- */

function bbox(faces: Face[], segs: Seg[], dots: Dot[]) {
  const pts: P[] = [
    ...faces.flatMap((f) => f.pts),
    ...segs.flatMap((s) => [s.a, s.b]),
    ...dots.map((d) => d.p),
  ];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const pad = 16;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  return { minX, minY, w: Math.max(...xs) - minX + pad, h: Math.max(...ys) - minY + pad };
}

const poly = (pts: P[]) => pts.map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(" ");
const STROKE = "rgba(255,255,255,0.34)";
const FAINT = "rgba(255,255,255,0.15)";

function Schematic({ faces, segs, dots }: { faces: Face[]; segs: Seg[]; dots: Dot[] }) {
  const vb = bbox(faces, segs, dots);
  return (
    <svg
      viewBox={`${vb.minX} ${vb.minY} ${vb.w} ${vb.h}`}
      preserveAspectRatio="xMidYMid meet"
      className="w-full h-full overflow-visible"
    >
      {faces.map((f, i) => (
        <polygon
          key={`f${i}`}
          points={poly(f.pts)}
          fill={f.fill}
          stroke={f.stroke ?? FAINT}
          strokeWidth={f.sw ?? 0.44}
          strokeLinejoin="round"
        />
      ))}
      {segs.map((s, i) => (
        <line
          key={`s${i}`}
          x1={s.a[0]}
          y1={s.a[1]}
          x2={s.b[0]}
          y2={s.b[1]}
          stroke={s.faint ? FAINT : STROKE}
          strokeWidth={0.55}
          strokeDasharray={s.dash ? "2.5 3" : undefined}
          strokeLinecap="round"
        />
      ))}
      {dots.map((d, i) => (
        <circle key={`d${i}`} cx={d.p[0]} cy={d.p[1]} r={d.r} fill="#0A0A0A" stroke={STROKE} strokeWidth={0.55} />
      ))}
    </svg>
  );
}

function Row({
  fig,
  index,
  title,
  body,
  flip,
  children,
}: {
  fig: string;
  index: string;
  title: string;
  body: string;
  flip?: boolean;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
      className="grid md:grid-cols-2 gap-6 md:gap-16 items-center py-12 md:py-16"
    >
      {/* diagram — sits in a faintly-lit plate so it reads as a drafting plate */}
      <div className={`relative ${flip ? "md:order-2" : ""}`}>
        <div className="relative h-[260px] md:h-[320px] flex items-center justify-center rounded-card bg-dots overflow-hidden">
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              WebkitMaskImage: "radial-gradient(80% 80% at 50% 50%, #000 50%, transparent 100%)",
              maskImage: "radial-gradient(80% 80% at 50% 50%, #000 50%, transparent 100%)",
              background: "#0A0A0A",
            }}
          />
          <div className="absolute top-4 left-5 fig-label">{fig}</div>
          <div className="relative w-[78%] h-[78%] flex items-center justify-center">{children}</div>
        </div>
      </div>

      {/* copy */}
      <div className={`md:px-2 ${flip ? "md:order-1" : ""}`}>
        <div className="font-mono text-[12px] tracking-[0.2em] text-fg-faint mb-4">{index}</div>
        <h3 className="text-[22px] md:text-[28px] font-bold tracking-tight leading-[1.12] text-display">{title}</h3>
        <p className="text-[15px] md:text-[16px] text-fg-secondary leading-relaxed mt-4 max-w-[46ch]">{body}</p>
      </div>
    </motion.div>
  );
}

export default function FigDiagrams() {
  const xray = xrayShapes();
  const columns = columnsShapes();
  const field = fieldShapes();

  return (
    <section className="max-w-[1180px] mx-auto px-6 md:px-10 py-20 border-t border-line-subtle">
      <div className="mb-4 px-1">
        <div className="eyebrow mb-3">Principles</div>
        <h2 className="text-[30px] md:text-[40px] font-bold tracking-tighter leading-[1.08] max-w-[20ch]">
          <span className="text-display">Built like the systems</span>{" "}
          <span className="text-fg-faint">it reads.</span>
        </h2>
      </div>
      <div className="mt-6 divide-y divide-line-subtle border-y border-line-subtle">
        <Row
          fig="FIG 0.1"
          index="01"
          title="An X-ray, not a summary"
          body="Strata models a repository as a structure you can see through — every module, edge and layer mapped, not just skimmed."
        >
          <Schematic faces={xray.faces} segs={xray.segs} dots={xray.dots} />
        </Row>
        <Row
          fig="FIG 0.2"
          index="02"
          flip
          title="A coordinated agent swarm"
          body="A Supervisor plans the run and dispatches nine specialists in waves; a Verifier cross-checks their work — coordination, not just parallelism."
        >
          <Schematic faces={columns.faces} segs={columns.segs} dots={columns.dots} />
        </Row>
        <Row
          fig="FIG 0.3"
          index="03"
          title="Built for throughput"
          body="On Cerebras the whole swarm runs in parallel at ~2,000 tokens/sec — a full architectural pass in under a minute."
        >
          <Schematic faces={field.faces} segs={field.segs} dots={field.dots} />
        </Row>
      </div>
    </section>
  );
}
