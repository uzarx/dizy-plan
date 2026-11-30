"""dizyCAD browser CAD core. Runs inside an isolated Pyodide worker."""
import base64, io, json, math, tempfile, zipfile
from pathlib import Path
import ezdxf
from ezdxf import path as cadpath
from ezdxf.math import Matrix44
from ezdxf.disassemble import recursive_decompose

def read_doc(data):
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "plan.dxf"
        p.write_bytes(data)
        return ezdxf.readfile(p)


def doc_bytes(doc):
    stream = io.StringIO()
    doc.write(stream)
    return stream.getvalue().encode(doc.output_encoding, errors="dxfreplace")


def xy(p):
    return [round(float(p[0]), 4), round(float(p[1]), 4)]


def primitives(entity):
    result = []
    for e in recursive_decompose([entity]):
        t = e.dxftype()
        try:
            if t in ("TEXT", "MTEXT", "ATTRIB", "ATTDEF"):
                text = e.plain_text() if hasattr(e, "plain_text") else e.dxf.text
                height = e.dxf.char_height if t == "MTEXT" else e.dxf.height
                rotation = (
                    e.get_rotation() if t == "MTEXT" else e.dxf.get("rotation", 0)
                )
                pos = e.dxf.insert
                if t != "MTEXT" and (e.dxf.get("halign", 0) or e.dxf.get("valign", 0)):
                    pos = e.dxf.get("align_point", pos)
                result.append(
                    {
                        "kind": "text",
                        "p": xy(pos),
                        "text": text,
                        "height": height,
                        "rotation": rotation,
                        "align": (
                            "center"
                            if t != "MTEXT" and e.dxf.get("halign", 0) in (1, 4)
                            else "left"
                        ),
                        "top": t == "MTEXT",
                    }
                )
            elif t == "HATCH":
                for p in cadpath.from_hatch(e):
                    pts = [xy(v) for v in p.flattening(5)]
                    if pts:
                        result.append(
                            {
                                "kind": "path",
                                "points": pts,
                                "closed": True,
                                "fill": True,
                            }
                        )
            elif t in ("SOLID", "TRACE", "3DFACE"):
                pts = (
                    [xy(v) for v in e.wcs_vertices()]
                    if hasattr(e, "wcs_vertices")
                    else [xy(v) for v in e.vertices()]
                )
                result.append(
                    {"kind": "path", "points": pts, "closed": True, "fill": True}
                )
            else:
                p = cadpath.make_path(e)
                pts = [xy(v) for v in p.flattening(3)]
                if pts:
                    result.append(
                        {"kind": "path", "points": pts, "closed": p.is_closed}
                    )
        except (TypeError, AttributeError, ValueError, NotImplementedError):
            continue
    return result


def scene(data, name):
    doc = read_doc(data)
    entities = []
    unsupported = []
    for e in doc.modelspace():
        shapes = primitives(e)
        if not shapes:
            unsupported.append(e.dxftype())
            continue
        points = []
        for s in shapes:
            if s["kind"] == "path":
                points.extend(s["points"])
            else:
                x, y = s["p"]
                h = s["height"]
                w = min(100, max(map(len, s["text"].splitlines() or [""]))) * h * 0.65
                points.extend([[x, y - h], [x + w, y + h]])
        if not points:
            continue
        bounds = [
            min(p[0] for p in points),
            min(p[1] for p in points),
            max(p[0] for p in points),
            max(p[1] for p in points),
        ]
        entities.append(
            {
                "id": e.dxf.handle,
                "type": e.dxftype(),
                "layer": e.dxf.layer,
                "name": e.dxf.name if e.dxftype() == "INSERT" else e.dxftype(),
                "bounds": bounds,
                "shapes": shapes,
            }
        )
    units = {0: "birlik", 1: "inch", 2: "ft", 4: "mm", 5: "cm", 6: "m"}
    return {
        "version": 1,
        "name": name,
        "source": base64.b64encode(data).decode(),
        "entities": entities,
        "layers": [
            {"name": l.dxf.name, "visible": not l.is_off() and not l.is_frozen()}
            for l in doc.layers
        ],
        "units": units.get(doc.units, f"unit {doc.units}"),
        "unitCode": doc.units,
        "warnings": (
            [
                f"{len(unsupported)} ta obyekt ekranda ko‘rsatilmaydi, lekin eksportda saqlanadi."
            ]
            if unsupported
            else []
        ),
        "edits": {},
        "additions": [],
        "notes": [],
        "brief": "",
    }


def number(n):
    n = float(n)
    if not math.isfinite(n) or abs(n) > 1e10:
        raise ValueError("Koordinata noto‘g‘ri.")
    return n


def export_doc(project):
    doc = read_doc(base64.b64decode(project["source"], validate=True))
    msp = doc.modelspace()
    handles = {e.dxf.handle: e for e in msp}
    for key, edit in project.get("edits", {}).items():
        e = handles.get(key)
        if e is None:
            raise ValueError("Asl obyekt topilmadi: " + key)
        if edit.get("deleted"):
            msp.delete_entity(e)
            continue
        dx, dy = number(edit.get("dx", 0)), number(edit.get("dy", 0))
        angle = math.radians(number(edit.get("rotation", 0)))
        cx, cy = map(number, edit.get("center", [0, 0]))
        matrix = Matrix44.chain(
            Matrix44.translate(-cx, -cy, 0),
            Matrix44.z_rotate(angle),
            Matrix44.translate(cx + dx, cy + dy, 0),
        )
        try:
            e.transform(matrix)
        except (AttributeError, NotImplementedError) as exc:
            raise ValueError(f"{e.dxftype()} obyektini o‘zgartirib bo‘lmadi.") from exc
    for layer, color in [("DIZY-EDIT", 3), ("DIZY-NOTES", 30)]:
        if layer not in doc.layers:
            doc.layers.new(layer, dxfattribs={"color": color})
    for a in project.get("additions", []):
        if a.get("deleted"):
            continue
        pts = [tuple(map(number, p)) for p in a["points"]]
        if a["type"] == "line" and len(pts) == 2:
            msp.add_line(pts[0], pts[1], dxfattribs={"layer": "DIZY-EDIT"})
        elif a["type"] == "rect" and len(pts) == 2:
            (x, y), (x2, y2) = pts
            msp.add_lwpolyline(
                [(x, y), (x2, y), (x2, y2), (x, y2)],
                close=True,
                dxfattribs={"layer": "DIZY-EDIT"},
            )
        else:
            raise ValueError("Chizilgan shakl noto‘g‘ri.")
    # Notes are visible in CAD too; full instructions also live in the handoff.
    for i, n in enumerate(project.get("notes", []), 1):
        x, y = map(number, n["p"])
        h = number(project.get("noteHeight", 150))
        msp.add_circle((x, y), h * 0.8, dxfattribs={"layer": "DIZY-NOTES"})
        msp.add_mtext(
            f"{i}. {str(n['text'])}",
            dxfattribs={
                "insert": (x + h, y + h),
                "char_height": h * 0.65,
                "width": h * 20,
                "layer": "DIZY-NOTES",
            },
        )
    return doc


def instructions(project):
    lines = [
        "# " + project.get("name", "Plan"),
        "",
        "## Vazifa",
        project.get("brief", "") or "Quyidagi izohlar bo‘yicha planni yangilang.",
        "",
        "## Plandagi izohlar",
    ]
    for i, n in enumerate(project.get("notes", []), 1):
        lines.append(f"{i}. ({n['p'][0]:.1f}, {n['p'][1]:.1f}): {n['text']}")
    lines += [
        "",
        "## CAD o‘zgarishlari",
        "Koordinata birligi: " + project.get("units", "mm"),
    ]
    for handle, e in project.get("edits", {}).items():
        lines.append(f"- Handle {handle}: " + json.dumps(e, ensure_ascii=False))
    lines.append(f"- Yangi shakllar: {len(project.get('additions',[]))}")
    return "\n".join(lines) + "\n"


