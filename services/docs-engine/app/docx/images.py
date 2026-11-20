"""Images inside a DOCX: logo detection by perceptual hash."""

from __future__ import annotations

import posixpath

import pymupdf

from ..pdf.logo import MAX_DISTANCE, OLD_EMBLEM_AHASH, ahash, hamming
from .package import NS, Package, qn

MARKER_NAME = "formy-asset-"
# Word files often carry the emblem as an embedded OLE "Word picture" whose
# stored preview is the bare menorah, tightly cropped (t8422, t8424, t8425:
# 33x35 px), which hashes far from the framed emblem above. It counts only
# as the preview of an OLE object, and only that close.
OLE_EMBLEM_AHASH = "1111000111100000111000001110000011110001111000011110010011000000"
OLE_MAX_DISTANCE = 6


def media_targets(pkg: Package, part: str) -> dict[str, str]:
    """rId -> media part name for images referenced by a story part."""
    rels_name = posixpath.join(posixpath.dirname(part), "_rels", posixpath.basename(part) + ".rels")
    if not pkg.has(rels_name):
        return {}
    out = {}
    for rel in pkg.xml(rels_name).iter("{%s}Relationship" % NS["rel"]):
        if rel.get("Type", "").endswith("/image") and rel.get("TargetMode") != "External":
            target = posixpath.normpath(posixpath.join(posixpath.dirname(part), rel.get("Target", "")))
            out[rel.get("Id")] = target
    return out


def image_hash(data: bytes) -> str | None:
    try:
        return ahash(pymupdf.Pixmap(data))
    except Exception:  # noqa: BLE001 - EMF/WMF and broken images are simply not logos
        return None


def ole_previews(pkg: Package, part: str) -> set[str]:
    """rIds of the preview images of the OLE objects in a story part."""
    return {img.get(qn("r:id")) for obj in pkg.xml(part).iter(qn("w:object"))
            for img in obj.iter(qn("v:imagedata"))}


def find_logos(pkg: Package) -> list[dict]:
    found = []
    seen = {}
    for part in pkg.story_parts():
        ole = ole_previews(pkg, part)
        for rid, media in media_targets(pkg, part).items():
            if not pkg.has(media):
                continue
            if posixpath.basename(media).startswith(MARKER_NAME):
                found.append({"part": part, "rid": rid, "media": media, "kind": "new", "distance": 0})
                continue
            if media not in seen:
                seen[media] = image_hash(pkg.read(media))
            h = seen[media]
            if h is None:
                continue
            dist = hamming(h, OLD_EMBLEM_AHASH)
            if dist <= MAX_DISTANCE:
                found.append({"part": part, "rid": rid, "media": media, "kind": "old", "distance": dist,
                              "ole": rid in ole})
            elif rid in ole and hamming(h, OLE_EMBLEM_AHASH) <= OLE_MAX_DISTANCE:
                found.append({"part": part, "rid": rid, "media": media, "kind": "old",
                              "distance": hamming(h, OLE_EMBLEM_AHASH), "ole": True})
    return found
