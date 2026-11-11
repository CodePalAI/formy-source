"""Logo detection (perceptual hash) and replacement."""

from __future__ import annotations

import pymupdf

# 8x8 average hashes. OLD is the black emblem used on ~80% of BTL forms
# (measured on t972's 155x161 JPEG); a form carries it when the Hamming
# distance is at most MAX_DISTANCE.
OLD_EMBLEM_AHASH = "1110011111000001100000011011110110011001100001011100000111100111"
MAX_DISTANCE = 10
# Images the engine inserts are tagged with this key so a re-run sees them.
MARKER_KEY = "FormyAsset"


def ahash(pix: pymupdf.Pixmap) -> str:
    if pix.alpha:
        pix = pymupdf.Pixmap(pix, 0)
    if pix.colorspace is None or pix.colorspace.n not in (1, 3):
        pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
    gray = pymupdf.Pixmap(pymupdf.csGRAY, pix) if pix.n != 1 else pix
    small = pymupdf.Pixmap(gray, 8, 8, None)
    samples = small.samples
    avg = sum(samples) / len(samples)
    return "".join("1" if b > avg else "0" for b in samples)


def hamming(a: str, b: str) -> int:
    return sum(x != y for x, y in zip(a, b)) + abs(len(a) - len(b))


def image_marker(doc: pymupdf.Document, xref: int) -> str | None:
    try:
        kind, value = doc.xref_get_key(xref, MARKER_KEY)
    except Exception:  # noqa: BLE001
        return None
    if kind in ("null", None):
        return None
    return value.strip("()/")


def find_logos(doc: pymupdf.Document, top_fraction: float = 0.35) -> list[dict]:
    """Images in the top band of each page that look like the old or new emblem."""
    found = []
    hashes: dict[int, str | None] = {}
    for page in doc:
        limit = page.rect.y0 + page.rect.height * top_fraction
        for img in page.get_images(full=True):
            xref = img[0]
            try:
                rects = page.get_image_rects(xref)
            except Exception:  # noqa: BLE001
                continue
            rects = [r for r in rects if r.y1 <= limit and r.width >= 15 and r.height >= 15]
            if not rects:
                continue
            marker = image_marker(doc, xref)
            if marker:
                for r in rects:
                    found.append({"page": page.number + 1, "xref": xref, "bbox": _bbox(r), "kind": "new",
                                  "distance": 0, "marker": marker})
                continue
            if xref not in hashes:
                try:
                    hashes[xref] = ahash(pymupdf.Pixmap(doc, xref))
                except Exception:  # noqa: BLE001
                    hashes[xref] = None
            h = hashes[xref]
            if h is None:
                continue
            dist = hamming(h, OLD_EMBLEM_AHASH)
            if dist <= MAX_DISTANCE:
                for r in rects:
                    found.append({"page": page.number + 1, "xref": xref, "bbox": _bbox(r), "kind": "old",
                                  "distance": dist})
    return found


def _bbox(r: pymupdf.Rect) -> list[float]:
    return [round(r.x0, 2), round(r.y0, 2), round(r.x1, 2), round(r.y1, 2)]


# ---------------------------------------------------------------- replacement

import io as _io
import re as _re
from pathlib import Path as _Path

from PIL import Image as _Image

from . import content as _cs

ASSETS = _Path(__file__).resolve().parent.parent / "assets"
DEFAULT_ASSET = "builtin:btl_emblem"
DEFAULT_ALT_HE = "סמל הביטוח הלאומי"
_Image.MAX_IMAGE_PIXELS = 40_000_000
# A logo is an uploaded PNG or JPEG (bands.USER_IMAGE_FORMATS); no other decoder runs on it.
_USER_FORMATS = ("PNG", "JPEG")


def builtin_asset(name: str = DEFAULT_ASSET) -> bytes:
    return (ASSETS / "btl_emblem.png").read_bytes()


def pad_to_aspect(png: bytes, aspect: float, max_px: int | None = None,
                  background: tuple[int, int, int] | None = None) -> bytes:
    """Pad (never stretch) an image with transparency to width/height == aspect,
    optionally downscaled so its larger side is at most max_px. With a
    background colour, the image is laid on it and comes out opaque."""
    img = _Image.open(_io.BytesIO(png), formats=_USER_FORMATS)
    img.load()
    img = img.convert("RGBA")
    if max_px and max(img.size) > max_px:
        scale = max_px / max(img.size)
        img = img.resize((max(1, round(img.width * scale)), max(1, round(img.height * scale))), _Image.LANCZOS)
    w, h = img.size
    if w <= 0 or h <= 0 or aspect <= 0:
        raise ValueError("bad image or aspect")
    if w / h > aspect:
        new_w, new_h = w, int(round(w / aspect))
    else:
        new_w, new_h = int(round(h * aspect)), h
    if background is not None:
        canvas = _Image.new("RGBA", (new_w, new_h), (*background, 255))
        canvas.alpha_composite(img, ((new_w - w) // 2, (new_h - h) // 2))
    else:
        canvas = _Image.new("RGBA", (new_w, new_h), (255, 255, 255, 0))
        canvas.paste(img, ((new_w - w) // 2, (new_h - h) // 2))
    out = _io.BytesIO()
    canvas.save(out, format="PNG", optimize=True)
    return out.getvalue()


def opaque_background(doc: pymupdf.Document, xref: int) -> tuple[int, int, int] | None:
    """The colour to lay the new emblem on when the old picture hid what lies
    under it: one with no soft mask, mask or stencil paints its whole box.
    The new one must then paint it too, or the swap uncovers whatever the
    form drew there (words a white emblem box was put over). The colour is
    the old picture's own border (its median), so the box looks as before.
    None when the old picture lets the page show through."""
    import numpy

    for key in ("SMask", "Mask"):
        if doc.xref_get_key(xref, key)[0] != "null":
            return None
    if doc.xref_get_key(xref, "ImageMask")[1] == "true":
        return None
    try:
        pix = pymupdf.Pixmap(doc, xref)
        if pix.alpha:
            return None
        if pix.colorspace is None or pix.colorspace.n != 3:
            pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
        px = numpy.frombuffer(pix.samples, dtype=numpy.uint8).reshape(pix.height, pix.width, pix.n)[:, :, :3]
        border = numpy.concatenate([px[0], px[-1], px[:, 0], px[:, -1]])
        return tuple(int(v) for v in numpy.median(border, axis=0).round())
    except Exception:  # noqa: BLE001 - a picture MuPDF cannot decode: it painted its box all the same
        return (255, 255, 255)


def _image_mcids(page: pymupdf.Page, name: str) -> list[int]:
    """MCIDs of the marked-content sections that draw XObject `name`."""
    try:
        _ops, _secs, instrs = _cs.walk(page.read_contents())
    except Exception:  # noqa: BLE001
        return []
    stack: list[int | None] = []
    out = []
    for ins in instrs:
        if ins.op in ("BDC", "BMC"):
            mcid = None
            if ins.op == "BDC" and len(ins.operands) >= 2 and isinstance(ins.operands[1], dict):
                v = ins.operands[1].get("MCID")
                mcid = v if isinstance(v, int) else None
            stack.append(mcid)
        elif ins.op == "EMC":
            if stack:
                stack.pop()
        elif ins.op == "Do" and ins.operands and str(ins.operands[0]) == name:
            for mcid in reversed(stack):
                if mcid is not None:
                    out.append(mcid)
                    break
    return out


def _parent_tree_elements(doc: pymupdf.Document, page: pymupdf.Page) -> list[int | None]:
    kind, value = doc.xref_get_key(page.xref, "StructParents")
    if kind != "int":
        return []
    key = int(value)
    cat = doc.pdf_catalog()
    k, root = doc.xref_get_key(cat, "StructTreeRoot")
    if k != "xref":
        return []
    root_xref = int(root.split()[0])
    k, pt = doc.xref_get_key(root_xref, "ParentTree")
    if k != "xref":
        return []
    return _number_tree_lookup(doc, int(pt.split()[0]), key, depth=0)


def _number_tree_lookup(doc: pymupdf.Document, node: int, key: int, depth: int) -> list[int | None]:
    if depth > 12:
        return []
    k, nums = doc.xref_get_key(node, "Nums")
    if k == "array":
        inner = nums.strip()
        if inner.startswith("[") and inner.endswith("]"):
            inner = inner[1:-1]
        flat = _re.findall(r"\d+\s+0\s+R|\d+|\[[^\]]*\]", inner)
        i = 0
        while i + 1 < len(flat):
            n = flat[i]
            if n.isdigit() and int(n) == key:
                target = flat[i + 1]
                if target.startswith("["):
                    return _ref_list(target)
                if target.endswith("R"):
                    ref = int(target.split()[0])
                    obj = doc.xref_object(ref, compressed=True).strip()
                    return _ref_list(obj) if obj.startswith("[") else [ref]
            i += 2
        return []
    k, kids = doc.xref_get_key(node, "Kids")
    if k == "array":
        for ref in _re.findall(r"(\d+)\s+0\s+R", kids):
            kid = int(ref)
            kk, limits = doc.xref_get_key(kid, "Limits")
            if kk == "array":
                lo_hi = [int(v) for v in _re.findall(r"-?\d+", limits)[:2]]
                if len(lo_hi) == 2 and not lo_hi[0] <= key <= lo_hi[1]:
                    continue
            found = _number_tree_lookup(doc, kid, key, depth + 1)
            if found:
                return found
    return []


def _ref_list(array_src: str) -> list[int | None]:
    out: list[int | None] = []
    for tok in _re.findall(r"\d+\s+0\s+R|null", array_src):
        out.append(None if tok == "null" else int(tok.split()[0]))
    return out


def set_alt_text(doc: pymupdf.Document, page: pymupdf.Page, image_name: str, alt: str) -> bool:
    mcids = _image_mcids(page, image_name)
    if not mcids:
        return False
    elements = _parent_tree_elements(doc, page)
    done = False
    for mcid in mcids:
        if 0 <= mcid < len(elements) and elements[mcid]:
            doc.xref_set_key(elements[mcid], "Alt", pymupdf.get_pdf_str(alt))
            done = True
    return done


def old_logo_places(doc: pymupdf.Document) -> list[dict]:
    """The old emblems find_logos finds (in the top band of a page), and every
    other place the same image is drawn: replacing the image changes them all.
    One entry per place: an image drawn twice at the same spot counts once.
    Each has a stable occurrence suffix: the first place of an image on a page
    has none, the others -2, -3, ... A place another image object already
    has (two identical image objects, which MuPDF reports at each other's
    places) is marked `dup`: its image is replaced, but it is no change of
    its own."""
    out: list[dict] = []
    seen: dict[tuple[int, int], list[pymupdf.Rect]] = {}
    on_page: dict[int, list[pymupdf.Rect]] = {}

    def same(r: pymupdf.Rect, rect: pymupdf.Rect) -> bool:
        return (abs(r.x0 - rect.x0) < 0.5 and abs(r.y0 - rect.y0) < 0.5 and abs(r.x1 - rect.x1) < 0.5
                and abs(r.y1 - rect.y1) < 0.5)

    def add(page_no: int, xref: int, rect: pymupdf.Rect, base: dict) -> None:
        here = seen.setdefault((page_no, xref), [])
        if any(same(r, rect) for r in here):
            return
        here.append(rect)
        page_places = on_page.setdefault(page_no, [])
        dup = any(same(r, rect) for r in page_places)
        page_places.append(rect)
        out.append({**base, "page": page_no, "xref": xref, "bbox": _bbox(rect),
                    "suffix": "" if len(here) == 1 else f"-{len(here)}", "dup": dup})

    found = [lg for lg in find_logos(doc) if lg["kind"] == "old"]
    for lg in found:
        add(lg["page"], lg["xref"], pymupdf.Rect(lg["bbox"]), lg)
    for xref in dict.fromkeys(lg["xref"] for lg in found):
        base = next(lg for lg in found if lg["xref"] == xref)
        for pno, rect in placements(doc, xref):
            if rect.width >= 1 and rect.height >= 1:
                add(pno + 1, xref, rect, base)
    return out


def replace_logos(doc: pymupdf.Document, image_png: bytes, alt_he: str, rule_id: str,
                  marker: str = "btl-emblem") -> tuple[list[dict], list[dict]]:
    """Replace every old emblem: one op for every place the replaced image is
    drawn. Every replaced image gets the alt text on every page that draws
    it, a place another identical image object shares included (MuPDF
    reports such objects at each other's places, so which one a place names
    is not the one drawn there). Returns (ops, skipped)."""
    ops, skipped = [], []
    done: dict[int, bool] = {}
    alt_pages: dict[tuple[int, int], bool] = {}
    places = old_logo_places(doc)
    for logo in places:
        page = doc[logo["page"] - 1]
        xref = logo["xref"]
        rect = pymupdf.Rect(logo["bbox"])
        if xref not in done:
            try:
                # About 300 dpi at the size the form shows it; opaque where the old one was.
                padded = pad_to_aspect(image_png, rect.width / max(rect.height, 0.01),
                                       max_px=int(max(rect.width, rect.height) * 300 / 72),
                                       background=opaque_background(doc, xref))
                replace_image_object(doc, xref, padded, marker)
                done[xref] = True
            except Exception as exc:  # noqa: BLE001
                done[xref] = False
                skipped.append({"occurrence_id": f"{rule_id}-logo-{xref}", "rule_id": rule_id,
                                "reason": f"logo replacement failed: {exc}", "reason_code": "logo_failed",
                                "reason_he": "החלפת הלוגו נכשלה", "requested": True})
                continue
        key = (logo["page"], xref)
        if done[xref] and key not in alt_pages:
            names = [img[7] for img in page.get_images(full=True) if img[0] == xref]
            alt_pages[key] = any(set_alt_text(doc, page, n, alt_he) for n in names) if alt_he else False
    for logo in places:
        xref = logo["xref"]
        if not done.get(xref) or logo["dup"]:
            continue
        here = pymupdf.Rect(logo["bbox"])
        sharing = {o["xref"] for o in places if o["page"] == logo["page"] and done.get(o["xref"])
                   and max(abs(a - b) for a, b in zip(pymupdf.Rect(o["bbox"]), here)) < 0.5}
        alt = any(alt_pages.get((logo["page"], x), False) for x in sharing | {xref})
        ops.append({"occurrence_id": f"{rule_id}-logo-p{logo['page']}-{xref}{logo['suffix']}", "rule_id": rule_id,
                    "type": "replace_logo", "page": logo["page"], "bbox": logo["bbox"], "before": "old_emblem",
                    "after": marker, "method": "replace_image", "alt_text": alt, "xref": xref})
    return ops, skipped


def replace_image_object(doc: pymupdf.Document, xref: int, png: bytes, marker: str) -> None:
    """Rewrite the image XObject in place: same object number, so every page
    that draws it shows the new image and no content stream changes.

    (PyMuPDF's Page.replace_image inserts the image on a page first, which
    wraps that page's content and leaves a duplicate image object behind.)
    """
    img = _Image.open(_io.BytesIO(png), formats=("PNG",))
    img.load()
    img = img.convert("RGBA")
    w, h = img.size
    rgb = img.convert("RGB").tobytes()
    alpha = img.getchannel("A").tobytes()
    smask = None
    if any(b != 255 for b in alpha):
        smask = doc.get_new_xref()
        doc.update_object(smask, f"<< /Type /XObject /Subtype /Image /Width {w} /Height {h} "
                                 f"/ColorSpace /DeviceGray /BitsPerComponent 8 >>")
        doc.update_stream(smask, alpha, compress=True)
    extra = f" /SMask {smask} 0 R" if smask else ""
    doc.update_object(xref, f"<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB "
                            f"/BitsPerComponent 8{extra} /{MARKER_KEY} {pymupdf.get_pdf_str(marker)} >>")
    doc.update_stream(xref, rgb, compress=True)


def placements(doc: pymupdf.Document, xref: int) -> list[tuple[int, pymupdf.Rect]]:
    """Every place an image XObject is drawn: replace_image changes them all."""
    out = []
    for page in doc:
        try:
            for r in page.get_image_rects(xref):
                out.append((page.number, pymupdf.Rect(r)))
        except Exception:  # noqa: BLE001
            continue
    return out


# ---------------------------------------------------------------- emblems drawn as a font glyph

GLYPH_FONT_MARKERS = ("leumi",)
GLYPH_MIN_SIZE = 20.0


def find_glyph_logos(doc: pymupdf.Document) -> list[dict]:
    """Some Distiller forms draw the old emblem as one large glyph of a custom
    font ("Leumi", 36 pt) instead of an image."""
    from . import textmodel

    out = []
    for page in doc:
        chars, _ = textmodel.extract_chars(page)
        for ch in chars:
            name = ch.span.font.lower()
            if ch.size >= GLYPH_MIN_SIZE and ch.c.strip() and any(m in name for m in GLYPH_FONT_MARKERS):
                out.append({"page": page.number + 1, "bbox": _bbox(pymupdf.Rect(ch.bbox)), "kind": "old",
                            "type": "glyph", "distance": 0, "_char": ch})
    return out


def _ink(before: pymupdf.Pixmap, after: pymupdf.Pixmap, clip: pymupdf.Rect) -> pymupdf.Rect | None:
    import numpy as np

    a = np.frombuffer(before.samples, dtype=np.uint8).reshape(before.height, before.width, before.n)
    b = np.frombuffer(after.samples, dtype=np.uint8).reshape(after.height, after.width, after.n)
    ys, xs = np.nonzero(np.abs(a.astype(np.int16) - b.astype(np.int16)).max(axis=2) > 24)
    if not len(xs):
        return None
    sx, sy = clip.width / before.width, clip.height / before.height
    return pymupdf.Rect(clip.x0 + xs.min() * sx, clip.y0 + ys.min() * sy,
                        clip.x0 + (xs.max() + 1) * sx, clip.y0 + (ys.max() + 1) * sy)


def replace_glyph_logos(doc: pymupdf.Document, image_png: bytes, alt_he: str, rule_id: str, tagged: bool,
                        marker: str = "btl-emblem") -> tuple[list[dict], list[dict], dict[int, list]]:
    """Remove the glyph, then draw the new emblem where the glyph's ink was.
    Returns (ops, skipped, edited lines per page for the QA expectation)."""
    from . import fonts as fl
    from .pagecontent import PageContent

    ops, skipped, lines = [], [], {}
    for lg in find_glyph_logos(doc):
        page = doc[lg["page"] - 1]
        ch = lg["_char"]
        clip = (pymupdf.Rect(ch.bbox) + (-40, -40, 40, 40)) & page.rect
        content = PageContent(doc, page, fl.PageFonts(doc, page))
        ref = content.locate(ch)
        if ref is None:
            skipped.append({"occurrence_id": f"{rule_id}-logo-glyph-p{lg['page']}", "rule_id": rule_id,
                            "reason": "emblem glyph not located", "reason_code": "logo_not_located",
                            "reason_he": "לא ניתן לאתר את הלוגו הישן", "requested": True})
            continue
        before = page.get_pixmap(clip=clip, dpi=144, alpha=False)
        content.remove([ref])
        after = page.get_pixmap(clip=clip, dpi=144, alpha=False)
        ink = _ink(before, after, clip) or pymupdf.Rect(ch.bbox)
        padded = pad_to_aspect(image_png, ink.width / max(ink.height, 0.01),
                               max_px=int(max(ink.width, ink.height) * 300 / 72))
        n_before = len(page.get_contents())
        xref = page.insert_image(ink, stream=padded)
        doc.xref_set_key(xref, MARKER_KEY, pymupdf.get_pdf_str(marker))
        tagged_ok = False
        if tagged:
            from .insert import _max_mcid, _tag

            contents = page.get_contents()
            data = b"\n".join(doc.xref_stream(x) or b"" for x in contents)
            mcid = _max_mcid(data) + 1
            if len(contents) > n_before and _tag(doc, page, mcid, "Figure", alt_he):
                last = contents[-1]
                doc.update_stream(last, f"/Figure <</MCID {mcid}>> BDC\n".encode() + (doc.xref_stream(last) or b"")
                                  + b"\nEMC\n")
                tagged_ok = True
        ops.append({"occurrence_id": f"{rule_id}-logo-glyph-p{lg['page']}", "rule_id": rule_id,
                    "type": "replace_logo", "page": lg["page"], "bbox": _bbox(ink | pymupdf.Rect(ch.bbox)),
                    "before": "old_emblem_glyph", "after": marker, "method": "glyph_to_image",
                    "alt_text": tagged_ok})
        lines.setdefault(page.number, []).append((ch, ink))
    return ops, skipped, lines
