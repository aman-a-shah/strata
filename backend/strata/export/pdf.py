"""Render an AnalysisReport as an investor/board-ready PDF (reportlab).

Dark, Strata-branded cover with the health score, then a clean light-on-white
body for printability. Pure-Python (reportlab) so it works anywhere.
"""
from __future__ import annotations

import io

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import (
    HRFlowable,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from ..models import AnalysisReport, Severity

_INK = colors.HexColor("#0A0A0A")
_GREEN = colors.HexColor("#30A46C")
_AMBER = colors.HexColor("#F76B15")
_RED = colors.HexColor("#E5484D")
_GREY = colors.HexColor("#555555")

_SEV_COLOR = {
    Severity.critical: _RED, Severity.high: _AMBER, Severity.medium: colors.HexColor("#C8A000"),
    Severity.low: _GREY, Severity.info: colors.HexColor("#3A7BD5"),
}


def _styles():
    ss = getSampleStyleSheet()
    ss.add(ParagraphStyle("CoverTitle", fontName="Helvetica-Bold", fontSize=42,
                          textColor=colors.white, leading=46, spaceAfter=6))
    ss.add(ParagraphStyle("CoverSub", fontName="Helvetica", fontSize=14,
                          textColor=colors.HexColor("#8A8A8A"), leading=20))
    ss.add(ParagraphStyle("Score", fontName="Helvetica-Bold", fontSize=72,
                          textColor=colors.white, leading=72))
    ss.add(ParagraphStyle("H2", fontName="Helvetica-Bold", fontSize=17, textColor=_INK,
                          spaceBefore=16, spaceAfter=6))
    ss.add(ParagraphStyle("Body2", fontName="Helvetica", fontSize=10.5, textColor=colors.HexColor("#222222"),
                          leading=15, alignment=TA_LEFT))
    ss.add(ParagraphStyle("FindTitle", fontName="Helvetica-Bold", fontSize=11, textColor=_INK,
                          spaceBefore=8, leading=14))
    ss.add(ParagraphStyle("Mono", fontName="Courier", fontSize=8.5, textColor=colors.HexColor("#444444"),
                          leading=12, backColor=colors.HexColor("#F4F4F5")))
    ss.add(ParagraphStyle("Caption", fontName="Helvetica", fontSize=8.5, textColor=_GREY))
    return ss


def _grade_color(score: int):
    if score >= 80:
        return _GREEN
    if score >= 60:
        return _AMBER
    return _RED


def report_to_pdf(report: AnalysisReport) -> bytes:
    buf = io.BytesIO()
    ss = _styles()
    m, h = report.meta, report.health

    def _esc(s: str) -> str:
        return (s or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    story = []

    # --- Cover (dark band drawn via a full-bleed table) ------------------- #
    cover = Table(
        [[Paragraph("STRATA", ss["CoverSub"])],
         [Spacer(1, 0.3 * inch)],
         [Paragraph(_esc(m.name), ss["CoverTitle"])],
         [Paragraph("AI-Powered Codebase Intelligence Report", ss["CoverSub"])],
         [Spacer(1, 0.5 * inch)],
         [Paragraph(f"{h.overall}", ss["Score"])],
         [Paragraph(f"Health score · Grade {h.grade}", ss["CoverSub"])],
         [Spacer(1, 0.3 * inch)],
         [Paragraph(_esc(h.headline or ""), ss["CoverSub"])],
         [Spacer(1, 0.4 * inch)],
         [Paragraph(f"{m.total_loc:,} LOC · {m.file_count} files · "
                    f"{report.speed.cerebras_tps:,.0f} tok/s on Cerebras · {report.speed.speedup:.0f}× vs GPU",
                    ss["Caption"])]],
        colWidths=[6.5 * inch],
    )
    cover.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), _INK),
        ("LEFTPADDING", (0, 0), (-1, -1), 28),
        ("RIGHTPADDING", (0, 0), (-1, -1), 28),
        ("TOPPADDING", (0, 0), (0, 0), 40),
        ("BOTTOMPADDING", (0, -1), (-1, -1), 40),
    ]))
    story += [cover, PageBreak()]

    # --- Executive summary ------------------------------------------------ #
    story.append(Paragraph("Executive summary", ss["H2"]))
    story.append(Paragraph(_esc(report.context.codebase_summary or h.headline or ""), ss["Body2"]))

    # dimensions table
    dim_data = [["Dimension", "Score", "Findings"]] + [
        [d.label, f"{d.score}/100", str(d.findings)] for d in h.dimensions
    ]
    dt = Table(dim_data, colWidths=[2.6 * inch, 1.2 * inch, 1.2 * inch])
    dt.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), _INK),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 9.5),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F6F6F7")]),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#E0E0E0")),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    story += [Spacer(1, 8), dt]

    # --- Architecture ----------------------------------------------------- #
    story.append(Paragraph("Architecture", ss["H2"]))
    story.append(Paragraph(_esc(report.context.architecture_overview or report.graph.summary or ""), ss["Body2"]))
    if report.graph.cycles:
        story.append(Paragraph(
            f"<b>{len(report.graph.cycles)} circular dependency cluster(s) detected.</b>", ss["Body2"]))

    # --- Critical issues -------------------------------------------------- #
    crit = [f for f in report.findings if f.severity in (Severity.critical, Severity.high)]
    story.append(Paragraph(f"Critical &amp; high-severity issues ({len(crit)})", ss["H2"]))
    for f in crit[:16]:
        loc = f" — {_esc(f.file)}:{f.line_start}" if f.file else ""
        story.append(Paragraph(
            f'<font color="#{_SEV_COLOR[f.severity].hexval()[2:]}">■</font> '
            f"<b>{_esc(f.title)}</b> ({f.severity.value.upper()}){loc}", ss["FindTitle"]))
        story.append(Paragraph(_esc(f.description), ss["Body2"]))
        if f.suggestion:
            story.append(Paragraph(f"<b>Fix:</b> {_esc(f.suggestion)}", ss["Body2"]))

    # --- Refactors -------------------------------------------------------- #
    if report.refactors:
        story.append(PageBreak())
        story.append(Paragraph(f"Refactor roadmap ({len(report.refactors)})", ss["H2"]))
        for r in report.refactors[:6]:
            story.append(Paragraph(f"<b>{_esc(r.title)}</b> — effort: {r.effort.value}", ss["FindTitle"]))
            story.append(Paragraph(_esc(r.rationale), ss["Body2"]))
            story.append(Paragraph("Before → After:", ss["Caption"]))
            story.append(Paragraph(_esc(r.before_code).replace("\n", "<br/>"), ss["Mono"]))
            story.append(Spacer(1, 2))
            story.append(Paragraph(_esc(r.after_code).replace("\n", "<br/>"), ss["Mono"]))
            story.append(Spacer(1, 6))

    # --- Onboarding ------------------------------------------------------- #
    story.append(PageBreak())
    story.append(Paragraph("Onboarding guide", ss["H2"]))
    for ln in (report.context.onboarding_guide or "").splitlines():
        if ln.strip():
            story.append(Paragraph(_esc(ln.lstrip("# ").strip()), ss["Body2"]))

    story.append(Spacer(1, 12))
    story.append(HRFlowable(width="100%", color=colors.HexColor("#DDDDDD")))
    story.append(Paragraph("Generated by Strata — Gemma 4 on Cerebras.", ss["Caption"]))

    doc = SimpleDocTemplate(buf, pagesize=LETTER, topMargin=0.6 * inch, bottomMargin=0.6 * inch,
                            leftMargin=0.75 * inch, rightMargin=0.75 * inch, title=f"Strata — {m.name}")
    doc.build(story)
    return buf.getvalue()
