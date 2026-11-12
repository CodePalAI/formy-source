"""PDF/UA 7.2-43: the column spans LibreOffice tags a table with, made to add up."""

from __future__ import annotations

import re

import pymupdf

from app.pdf import tagfix


def _tagged(rows: list[list[tuple[float, int, int]]], second: list | None = None) -> bytes:
    """A one-page PDF whose structure tree holds a table per `rows` list:
    each cell (Width, ColSpan, RowSpan) as LibreOffice writes it."""
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), "table")
    root = doc.get_new_xref()
    sect = doc.get_new_xref()
    tables = []
    for spec in [rows] + ([second] if second else []):
        table = doc.get_new_xref()
        trs = []
        for row in spec:
            tr = doc.get_new_xref()
            tds = []
            for width, colspan, rowspan in row:
                td = doc.get_new_xref()
                layout = f"<</O/Layout/Placement/Inline/WritingMode/RlTb/Width {width}/Height .361>>"
                extra = "".join(f"/{k} {v}" for k, v in (("ColSpan", colspan), ("RowSpan", rowspan)) if v != 1)
                attrs = f"[{layout}<</O/Table{extra}>>]" if extra else layout
                doc.update_object(td, f"<</Type/StructElem/S/TD/P {tr} 0 R/A{attrs}>>")
                tds.append(td)
            doc.update_object(tr, f"<</Type/StructElem/S/TR/P {table} 0 R/K[{' '.join(f'{t} 0 R' for t in tds)}]>>")
            trs.append(tr)
        doc.update_object(table, f"<</Type/StructElem/S/Table/P {sect} 0 R/K[{' '.join(f'{t} 0 R' for t in trs)}]>>")
        tables.append(table)
    doc.update_object(sect, f"<</Type/StructElem/S/Document/P {root} 0 R/K[{' '.join(f'{t} 0 R' for t in tables)}]>>")
    doc.update_object(root, f"<</Type/StructTreeRoot/K[{sect} 0 R]>>")
    doc.xref_set_key(doc.pdf_catalog(), "StructTreeRoot", f"{root} 0 R")
    return doc.tobytes()


def _spans(data: bytes) -> list[list[int]]:
    doc = pymupdf.open(stream=data, filetype="pdf")
    out = []
    for x in range(1, doc.xref_length()):
        if doc.xref_get_key(x, "S")[1] != "/TR":
            continue
        row = []
        for td in re.findall(r"(\d+) 0 R", doc.xref_get_key(x, "K")[1]):
            m = re.search(r"/ColSpan\s+(\d+)", doc.xref_get_key(int(td), "A")[1])
            row.append(int(m.group(1)) if m else 1)
        out.append(row)
    return out


def test_a_checkbox_grid_with_a_shorter_last_row_adds_up():
    """Three boxes a row, then two: LibreOffice tags the rows as 1+2+1 and
    2+1 columns. From the cells' widths the columns are 4 (the edges at a
    third, a half and two thirds), and the last row is 2+2. Only that
    attribute changes; the file keeps its bytes and gains an update."""
    data = _tagged([[(3.402, 1, 1), (3.402, 2, 1), (3.402, 1, 1)], [(5.103, 2, 1), (5.103, 1, 1)]])
    out, fixed = tagfix.fix_table_spans(data)
    assert fixed == 1 and out.startswith(data) and len(out) > len(data)
    assert _spans(out) == [[1, 2, 1], [2, 2]]


def test_tables_that_add_up_or_span_rows_are_left_alone():
    even = [[(5.0, 1, 1), (5.0, 1, 1)], [(5.0, 1, 1), (5.0, 1, 1)]]
    out, fixed = tagfix.fix_table_spans(_tagged(even))
    assert fixed == 0
    merged = [[(3.0, 1, 2), (7.0, 1, 1)], [(7.0, 1, 1)]]  # a cell spanning rows: the widths do not tell
    data = _tagged(merged)
    assert tagfix.fix_table_spans(data) == (data, 0)
    assert tagfix.fix_table_spans(b"%PDF-1.4 not a pdf") == (b"%PDF-1.4 not a pdf", 0)
