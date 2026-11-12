"""Repairs to the structure tree LibreOffice writes into a tagged PDF.

Table column spans (PDF/UA-1, ISO 14289-1 7.2-43, "table rows shall have the
same number of columns"): a table whose rows divide it at different places
(a checkbox grid of three boxes a row whose last row has two) is tagged with
spans that do not add up: the first row reads as 4 columns, the second as 3.
The columns are where any row has a cell edge, and each cell spans the
columns between its edges. LibreOffice writes every cell's width (the Layout
attribute Width), so the spans are recomputed from those widths.
"""

from __future__ import annotations

import os
import re
import tempfile

import pymupdf

_REF = re.compile(r"(\d+)\s+0\s+R")
_NUM = r"([-+]?\d*\.?\d+)"


def _kids(doc: pymupdf.Document, xref: int) -> list[int]:
    kind, value = doc.xref_get_key(xref, "K")
    if kind == "xref":
        return [int(value.split()[0])]
    if kind == "array":
        return [int(m) for m in _REF.findall(value)]
    return []


def _type(doc: pymupdf.Document, xref: int) -> str | None:
    kind, value = doc.xref_get_key(xref, "S")
    return value.lstrip("/") if kind == "name" else None


def _cell(doc: pymupdf.Document, xref: int) -> dict | None:
    """The cell's attributes: its width, column span and row span, or None
    when they are not written inline (an attribute object of its own)."""
    kind, value = doc.xref_get_key(xref, "A")
    if kind not in ("dict", "array"):
        return None
    width = re.search(r"/Width\s+" + _NUM, value)
    if width is None:
        return None
    col = re.search(r"/ColSpan\s+(\d+)", value)
    row = re.search(r"/RowSpan\s+(\d+)", value)
    return {"xref": xref, "kind": kind, "A": value, "width": float(width.group(1)),
            "colspan": int(col.group(1)) if col else 1, "rowspan": int(row.group(1)) if row else 1}


def _rows(doc: pymupdf.Document, table: int) -> list[list[int]]:
    rows = []
    for k in _kids(doc, table):
        s = _type(doc, k)
        if s == "TR":
            rows.append([c for c in _kids(doc, k) if _type(doc, c) in ("TD", "TH")])
        elif s in ("THead", "TBody", "TFoot"):
            rows.extend([[c for c in _kids(doc, r) if _type(doc, c) in ("TD", "TH")]
                         for r in _kids(doc, k) if _type(doc, r) == "TR"])
    return rows


def _with_span(cell: dict, span: int) -> str:
    """The cell's attribute value with its column span set to `span`."""
    value = cell["A"]
    if re.search(r"/ColSpan\s+\d+", value):
        return re.sub(r"/ColSpan\s+\d+", f"/ColSpan {span}", value)
    if "/O/Table" in value.replace(" ", ""):
        return re.sub(r"(/O\s*/Table)", rf"\1/ColSpan {span}", value, count=1)
    if cell["kind"] == "dict":
        return f"[{value}<</O/Table/ColSpan {span}>>]"
    return value.rstrip()[:-1] + f"<</O/Table/ColSpan {span}>>]"


def _spans(rows: list[list[dict]]) -> list[list[int]] | None:
    """Each cell's span in the columns every row's cell edges make, or None
    when the rows do not fill the same width."""
    edges: list[float] = []
    totals = []
    for row in rows:
        x = 0.0
        for cell in row:
            x += cell["width"]
            edges.append(x)
        totals.append(x)
    if max(totals) - min(totals) > 0.02 * max(totals):
        return None
    cols: list[float] = []
    for e in sorted(edges):
        if not cols or e - cols[-1] > 0.01:
            cols.append(e)
    out = []
    for row in rows:
        x, spans = 0.0, []
        for cell in row:
            end = x + cell["width"]
            spans.append(sum(1 for c in cols if x + 0.01 < c <= end + 0.01))
            x = end
        if any(s < 1 for s in spans):
            return None
        out.append(spans)
    return out


def fix_table_spans(pdf: bytes) -> tuple[bytes, int]:
    """The PDF with the column spans of its tables made to add up, updated
    incrementally (the original bytes are kept, the changed attribute
    objects appended). Only a table whose rows' spans disagree is touched,
    and only when no cell spans rows and the widths give every row the same
    number of columns. Returns (bytes, tables fixed)."""
    fd, path = tempfile.mkstemp(suffix=".pdf")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(pdf)
        doc = pymupdf.open(path)
        try:
            kind, root = doc.xref_get_key(doc.pdf_catalog(), "StructTreeRoot")
            if kind != "xref":
                return pdf, 0
            tables, seen, todo = [], set(), _kids(doc, int(root.split()[0]))
            while todo:
                x = todo.pop()
                if x in seen:
                    continue
                seen.add(x)
                if _type(doc, x) == "Table":
                    tables.append(x)
                todo.extend(_kids(doc, x))
            fixed = 0
            for table in tables:
                rows = [[_cell(doc, c) for c in row] for row in _rows(doc, table)]
                if len(rows) < 2 or any(not row or None in row for row in rows):
                    continue
                if any(c["rowspan"] > 1 for row in rows for c in row):
                    continue
                if len({sum(c["colspan"] for c in row) for row in rows}) == 1:
                    continue  # the spans add up already
                spans = _spans(rows)
                if spans is None or len({sum(s) for s in spans}) != 1:
                    continue
                for row, row_spans in zip(rows, spans):
                    for cell, span in zip(row, row_spans):
                        if span != cell["colspan"]:
                            doc.xref_set_key(cell["xref"], "A", _with_span(cell, span))
                fixed += 1
            if not fixed:
                return pdf, 0
            doc.saveIncr()
        finally:
            doc.close()
        with open(path, "rb") as fh:
            return fh.read(), fixed
    except Exception:  # noqa: BLE001
        return pdf, 0
    finally:
        try:
            os.unlink(path)
        except OSError:
            pass
