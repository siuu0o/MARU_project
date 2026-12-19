"""Installation report PDF for one layout (ADR-0005).

Pure function of already-authorized data: no DB/S3 access here. Plan coordinates follow the 2D
editor (x to the right, z downward, meters); floor footprints are rotated the same way the editor
draws them, so the printed plan matches the screen.
"""
from __future__ import annotations

import io
from datetime import datetime, timedelta, timezone
from math import cos, hypot, radians, sin

from reportlab.graphics.shapes import Drawing, Line, Polygon, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

FONT = "HYSMyeongJo-Medium"   # Adobe Korean CID font supplied by PDF viewers; nothing to install/embed.
pdfmetrics.registerFont(UnicodeCIDFont(FONT))

KST = timezone(timedelta(hours=9))
H1 = ParagraphStyle("h1", fontName=FONT, fontSize=16, leading=20, spaceAfter=4)
H2 = ParagraphStyle("h2", fontName=FONT, fontSize=12, leading=16, spaceBefore=6, spaceAfter=4)
BODY = ParagraphStyle("body", fontName=FONT, fontSize=9, leading=12)
NOTE = ParagraphStyle("note", fontName=FONT, fontSize=8, leading=10, textColor=colors.HexColor("#555555"))
WALL_ART = colors.HexColor("#b0623a")
FLOOR_ART = colors.HexColor("#3a6fb0")


def _cm(value) -> str:
    return "-" if value is None else f"{value:.2f}"


def _wall_frame(wall: dict):
    dx, dz = wall["p2"]["xM"] - wall["p1"]["xM"], wall["p2"]["zM"] - wall["p1"]["zM"]
    length = hypot(dx, dz) or 1.0
    return wall["p1"]["xM"], wall["p1"]["zM"], dx / length, dz / length


def _floor_corners(p: dict):
    a = radians(-p["rotationDeg"])  # same as the 2D editor's Konva rotation (screen y down)
    out = []
    for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        u, v = u * p["widthM"] / 2, v * p["depthM"] / 2
        out.append((p["xM"] + u * cos(a) - v * sin(a), p["zM"] + u * sin(a) + v * cos(a)))
    return out


def plan_drawing(geometry: dict, rows: list[dict], heatmap: dict | None = None,
                 max_w: float = 250 * mm, max_h: float = 150 * mm) -> Drawing:
    width_m, depth_m = geometry["widthM"], geometry["depthM"]
    scale = min(max_w / width_m, max_h / depth_m)
    pad = 6 * mm
    d = Drawing(width_m * scale + 2 * pad, depth_m * scale + 2 * pad)

    def pt(x, z):
        return pad + x * scale, pad + (depth_m - z) * scale

    d.add(Rect(pad, pad, width_m * scale, depth_m * scale, fillColor=colors.HexColor("#fbf7ef"), strokeColor=None))
    if heatmap and heatmap.get("counts"):
        top = max(heatmap["counts"]) or 1
        cell = heatmap["cellSizeM"]
        for i, value in enumerate(heatmap["counts"]):
            if value <= 0:
                continue
            r, c = divmod(i, heatmap["cols"])
            x, y = pt(c * cell, (r + 1) * cell)
            shade = 0.25 + 0.75 * value / top
            d.add(Rect(x, y, cell * scale, cell * scale, strokeColor=None,
                       fillColor=colors.Color(0.85, 0.2, 0.1, alpha=0.15 + 0.6 * shade)))
    walls = {w["id"]: w for w in geometry["walls"]}
    for w in geometry["walls"]:
        d.add(Line(*pt(w["p1"]["xM"], w["p1"]["zM"]), *pt(w["p2"]["xM"], w["p2"]["zM"]),
                   strokeColor=colors.HexColor("#5b4a3d"), strokeWidth=max(1.2, w["thicknessM"] * scale)))
    for door in geometry["doors"]:
        w = walls.get(door["wallId"])
        if not w:
            continue
        x1, z1, tx, tz = _wall_frame(w)
        a, b = door["offsetM"], door["offsetM"] + door["widthM"]
        d.add(Line(*pt(x1 + a * tx, z1 + a * tz), *pt(x1 + b * tx, z1 + b * tz),
                   strokeColor=colors.HexColor("#4caf50"), strokeWidth=max(3, w["thicknessM"] * scale + 2)))
    for row in rows:
        p = row["placement"]
        if p["mode"] == "wall" and p.get("wallId") in walls:
            w = walls[p["wallId"]]
            x1, z1, tx, tz = _wall_frame(w)
            nx, nz = -tz * p["side"], tx * p["side"]
            off = w["thicknessM"] / 2 + 0.08
            cx, cz = x1 + p["offsetM"] * tx + nx * off, z1 + p["offsetM"] * tz + nz * off
            half = p["widthM"] / 2
            d.add(Line(*pt(cx - half * tx, cz - half * tz), *pt(cx + half * tx, cz + half * tz),
                       strokeColor=WALL_ART, strokeWidth=4))
            lx, ly = pt(cx + nx * 0.45, cz + nz * 0.45)
        elif p["mode"] == "floor":
            corners = _floor_corners(p)
            flat = [v for x, z in corners for v in pt(x, z)]
            d.add(Polygon(flat, fillColor=colors.Color(0.23, 0.44, 0.69, alpha=0.35), strokeColor=FLOOR_ART))
            lx, ly = pt(p["xM"], p["zM"])
        else:
            continue
        d.add(String(lx, ly - 3, str(row["no"]), fontName=FONT, fontSize=8, textAnchor="middle"))
    return d


def build_layout_report(*, exhibition_title: str, layout: dict, geometry: dict, rows: list[dict],
                        simulation: dict | None = None, now: datetime | None = None) -> bytes:
    """rows: [{no, title, kind, placement(placement_dto)}]; simulation: {runId, engineVersion, params, metrics, heatmap}."""
    now = (now or datetime.now(timezone.utc)).astimezone(KST)
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=landscape(A4), leftMargin=12 * mm, rightMargin=12 * mm,
                            topMargin=10 * mm, bottomMargin=10 * mm, title=f"MARU 설치안 - {layout['name']}",
                            author="MARU", subject="layout installation report")
    wall_no = {w["id"]: i + 1 for i, w in enumerate(geometry["walls"])}
    wall_kind = {w["id"]: ("외곽" if w["isBoundary"] else "내부") for w in geometry["walls"]}
    story = [
        Paragraph(f"MARU 설치안 보고서 — {exhibition_title}", H1),
        Paragraph(f"시안 <b>{layout['name']}</b> | 시안 버전 {layout['version']} | 공간 버전 {geometry['geometryVersion']} | "
                  f"공간 {geometry['widthM']:g} × {geometry['depthM']:g} m | 생성 {now:%Y-%m-%d %H:%M} KST", BODY),
        Spacer(1, 4 * mm),
        plan_drawing(geometry, rows),
        Paragraph("갈색 굵은 선: 벽면 작품 | 파란 사각형: 바닥 작품(조각) | 초록 선: 출입구 | 번호는 아래 표의 번호. 좌표 단위 m.", NOTE),
        PageBreak(),
        Paragraph("배치 표", H2),
    ]
    header = ["번호", "작품", "종류", "방식", "벽 / 위치 (m)", "중심 높이 (m)", "크기 W×H×D (m)", "회전 (°)"]
    data = [header]
    for row in rows:
        p = row["placement"]
        if p["mode"] == "wall":
            where = f"벽 {wall_no.get(p['wallId'], '?')}({wall_kind.get(p['wallId'], '?')}) 시작점에서 {_cm(p['offsetM'])} | 면 {p['side']:+d}"
            height = _cm(p.get("centerYM"))
        else:
            where, height = f"x {_cm(p['xM'])}, z {_cm(p['zM'])}", "-"
        data.append([str(row["no"]), Paragraph(row["title"] or "-", BODY), {"painting": "회화", "photo": "사진",
                     "sculpture": "조각"}.get(row["kind"], row["kind"] or "-"), "벽" if p["mode"] == "wall" else "바닥",
                     Paragraph(where, BODY), height,
                     f"{_cm(p['widthM'])}×{_cm(p['heightM'])}×{_cm(p['depthM'])}", f"{p['rotationDeg']:g}"])
    if len(data) == 1:
        data.append(["-", "배치된 작품이 없습니다.", "", "", "", "", "", ""])
    table = Table(data, repeatRows=1, colWidths=[12 * mm, 55 * mm, 15 * mm, 13 * mm, 80 * mm, 22 * mm, 37 * mm, 16 * mm])
    table.setStyle(TableStyle([("FONT", (0, 0), (-1, -1), FONT, 8), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eee6da")),
                               ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#b9ab9b")), ("VALIGN", (0, 0), (-1, -1), "MIDDLE")]))
    story += [table, Paragraph("값은 서버 저장값(CSV/JSON 출력과 동일)을 1cm 단위로 반올림해 표시. 벽 번호는 편집 화면의 '연결 벽' 번호와 같다.", NOTE)]
    if simulation:
        story += _simulation_section(simulation, geometry, rows)
    doc.build(story)
    return buffer.getvalue()


def _simulation_section(sim: dict, geometry: dict, rows: list[dict]) -> list:
    m, prm = sim["metrics"], sim["params"]
    titles = {row["placement"]["artworkId"]: (row["no"], row["title"]) for row in rows}

    def fmt(key, unit, digits=2):
        if key not in m:
            return "-"
        spread = m.get(f"std_{key}")
        return f"{m[key]:.{digits}f} {unit}" + (f" (반복 간 ±{spread:.{digits}f})" if spread is not None else "")

    summary = [["지표", "값"],
               ["평균 이동 거리", fmt("meanTravelDistanceM", "m")], ["평균 이동 시간", fmt("meanTravelTimeSec", "초")],
               ["평균 혼잡 대기", fmt("meanCongestionWaitSec", "초")], ["완료 관람객", fmt("completedVisitors", "명", 0)]]
    per_art = [["번호", "작품", "방문율", "평균 감상 시간"]]
    for key in sorted(k for k in m if k.startswith("visitRate_")):
        art = key[len("visitRate_"):]
        no, title = titles.get(art, ("-", art))
        per_art.append([str(no), Paragraph(title or "-", BODY), f"{m[key] * 100:.0f}%", f"{m.get('meanStaySec_' + art, 0):.1f} 초"])
    style = TableStyle([("FONT", (0, 0), (-1, -1), FONT, 8), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eee6da")),
                        ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#b9ab9b"))])
    t1, t2 = Table(summary, colWidths=[34 * mm, 72 * mm]), Table(per_art, colWidths=[11 * mm, 50 * mm, 18 * mm, 27 * mm])
    t1.setStyle(style); t2.setStyle(style)
    # Tables and heatmap side by side so the section fits one landscape page.
    side_by_side = Table([[[t1, Spacer(1, 3 * mm), t2], plan_drawing(geometry, rows, sim.get("heatmap"), max_w=150 * mm, max_h=105 * mm)]],
                         colWidths=[112 * mm, 160 * mm])
    side_by_side.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
    return [PageBreak(), Paragraph("시뮬레이션 결과 (이 시안)", H2),
            Paragraph(f"실행 {sim['runId']} | 엔진 {sim['engineVersion']} | 관람객 {prm.get('visitorCount')}명 × "
                      f"{prm.get('repetitions')}회 반복 | seed {prm.get('seed')} | 격자 {prm.get('cellSizeM')} m | "
                      f"감상 {prm.get('minStaySec')}~{prm.get('maxStaySec')}초 | 시간당 입장 {prm.get('arrivalsPerHour')}", BODY),
            Spacer(1, 2 * mm), side_by_side, Spacer(1, 2 * mm),
            Paragraph("붉은 칸: 반복 평균 누적 점유(진할수록 혼잡). 에이전트 모델의 추정이며 실제 관람객 흐름이나 안전을 보장하지 않는다. "
                      "다른 엔진 버전의 결과와 직접 비교하지 않는다.", NOTE)]
