"""Contact sheet of inserted lines: where insert_line put the WhatsApp line.

Applies the full demo plan to a random sample of the corpus, then shows a
before/after crop around each inserted line with the placement chosen, about
the same number per placement, for a human to review.

    python tools/insert_sheet.py --corpus <dir> [--out out/insert-sheet] [--n 40] [--sample 200]
"""

from __future__ import annotations

import argparse
import base64
import html
import json
import os
import random
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools"))


def crop(path: str) -> dict | None:
    import pymupdf

    from app.pdf import apply as pdf_apply
    from run_corpus import DEMO_PLAN

    data = Path(path).read_bytes()
    try:
        res = pdf_apply.apply(data, DEMO_PLAN, {}, {}, previews=False)
    except Exception as exc:  # noqa: BLE001
        return {"file": os.path.basename(path), "error": str(exc)[:200]}
    row = {"file": os.path.basename(path), "grade": res["qa"]["grade"],
           "codes": [s.get("reason_code") for s in res["skipped"] if s.get("requested")]}
    ops = [o for o in res["ops"] if o["type"] == "insert_line"]
    if not ops or "_output" not in res:
        return row
    op = ops[0]
    row["placement"] = op.get("placement")
    x0, y0, x1, y1 = op["bbox"]
    before = pymupdf.open(stream=data, filetype="pdf")
    after = pymupdf.open(stream=res["_output"], filetype="pdf")
    page = after[op["page"] - 1]
    clip = pymupdf.Rect(max(page.rect.x0, x0 - 160), max(page.rect.y0, y0 - 55),
                        min(page.rect.x1, x1 + 30), min(page.rect.y1, y1 + 40))
    for name, doc in (("before", before), ("after", after)):
        pix = doc[op["page"] - 1].get_pixmap(dpi=110, clip=clip, alpha=False)
        row[name] = base64.b64encode(pix.tobytes("png")).decode("ascii")
    # Where the line sits on the page, for a quick sense of the layout.
    row["page_pos"] = [round(y0 / page.rect.height, 3), round(x1 / page.rect.width, 3)]
    return row


def _grids(chosen: list[dict], out: Path) -> None:
    """The after-crops as PNG files too: one labelled column per placement."""
    import io

    from PIL import Image, ImageDraw

    crops = out / "crops"
    crops.mkdir(exist_ok=True)
    by_place = defaultdict(list)
    for i, r in enumerate(sorted(chosen, key=lambda r: (r["placement"], r["file"]))):
        for side in ("before", "after"):
            (crops / f"{i:02d}_{r['placement']}_{side}.png").write_bytes(base64.b64decode(r[side]))
        by_place[r["placement"]].append(r)
    for place, items in by_place.items():
        tiles = []
        for r in items:
            im = Image.open(io.BytesIO(base64.b64decode(r["after"]))).convert("RGB")
            canvas = Image.new("RGB", (im.width, im.height + 16), "white")
            canvas.paste(im, (0, 16))
            ImageDraw.Draw(canvas).text((4, 2), f"{r['file'][-40:]}  {r['grade']}", fill=(180, 0, 0))
            tiles.append(canvas)
        width = max(t.width for t in tiles)
        grid = Image.new("RGB", (width, sum(t.height + 8 for t in tiles)), (235, 235, 235))
        y = 0
        for t in tiles:
            grid.paste(t, (0, y))
            y += t.height + 8
        grid.save(out / f"grid_{place}.png")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--out", default=str(ROOT / "out" / "insert-sheet"))
    ap.add_argument("--n", type=int, default=40, help="crops on the sheet")
    ap.add_argument("--sample", type=int, default=200, help="documents to try")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--jobs", type=int, default=4)
    args = ap.parse_args()
    files = sorted(str(p) for p in Path(args.corpus).iterdir() if p.suffix.lower() == ".pdf")
    rnd = random.Random(args.seed)
    picked = rnd.sample(files, min(args.sample, len(files)))
    rows = []
    with ProcessPoolExecutor(max_workers=args.jobs) as pool:
        for fut in as_completed([pool.submit(crop, f) for f in picked]):
            row = fut.result()
            if row:
                rows.append(row)
    by_place = defaultdict(list)
    for r in rows:
        if r.get("placement"):
            by_place[r["placement"]].append(r)
    # About the same number per placement, randomly chosen, up to --n.
    chosen: list[dict] = []
    pools = {k: rnd.sample(v, len(v)) for k, v in sorted(by_place.items())}
    while len(chosen) < args.n and any(pools.values()):
        for k in list(pools):
            if pools[k] and len(chosen) < args.n:
                chosen.append(pools[k].pop())
    counts = Counter(r.get("placement") or ("error" if r.get("error") else "not_inserted") for r in rows)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    body = ["<!doctype html><meta charset=utf-8><title>insert_line placements</title>",
            "<style>body{font:13px system-ui;margin:16px} .row{display:flex;gap:12px;align-items:flex-start;"
            "border-bottom:1px solid #ddd;padding:10px 0} img{border:1px solid #ccc;max-width:520px} "
            ".meta{width:260px} .p{font-weight:600}</style>",
            f"<h1>insert_line placements: {len(chosen)} of {len(rows)} documents tried</h1>",
            "<p>" + ", ".join(f"{html.escape(k)}: {v}" for k, v in counts.most_common()) + "</p>"]
    for r in sorted(chosen, key=lambda r: (r["placement"], r["file"])):
        body.append(
            f"<div class=row><div class=meta><div class=p>{html.escape(r['placement'])}</div>"
            f"<div>{html.escape(r['file'])}</div><div>grade: {r['grade']}</div>"
            f"<div>top at {r['page_pos'][0]:.0%} of the page height</div></div>"
            f"<div><div>before</div><img src='data:image/png;base64,{r['before']}'></div>"
            f"<div><div>after</div><img src='data:image/png;base64,{r['after']}'></div></div>")
    (out / "index.html").write_text("\n".join(body), encoding="utf-8")
    _grids(chosen, out)
    summary = {"tried": len(rows), "placements": dict(counts),
               "sheet": [{k: r[k] for k in ("file", "placement", "grade")} for r in chosen]}
    (out / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({"tried": len(rows), "placements": dict(counts)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
