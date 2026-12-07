"""A small PDF content-stream tokenizer and walker.

Used to find, for each text-showing operator, the marked-content section
(MCID) and the coordinate system it lives in, so new text can be spliced
into the section the old text came from (tagged PDFs keep their tags).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

WHITESPACE = b"\x00\t\n\x0c\r "
DELIMS = b"()<>[]{}/%"
_NUM = re.compile(rb"[+-]?(?:\d+\.?\d*|\.\d+)")

TEXT_SHOW = {"Tj", "TJ", "'", '"'}
# MuPDF's texttrace "seqno" counts every drawing call: path painting, shading,
# XObjects, inline images and text-showing operators.
DRAWING = TEXT_SHOW | {"f", "F", "f*", "S", "s", "B", "B*", "b", "b*", "sh", "Do", "BI"}


class Name(str):
    """A PDF name, stored without the leading slash."""


@dataclass
class Instr:
    op: str
    operands: list
    start: int
    end: int


def _skip_ws(data: bytes, i: int) -> int:
    n = len(data)
    while i < n:
        c = data[i]
        if c in WHITESPACE:
            i += 1
        elif c == 0x25:  # % comment
            while i < n and data[i] not in b"\r\n":
                i += 1
        else:
            break
    return i


def _read_string(data: bytes, i: int) -> tuple[bytes, int]:
    # data[i] == '('
    depth = 0
    out = bytearray()
    n = len(data)
    i += 1
    while i < n:
        c = data[i]
        if c == 0x5C:  # backslash
            i += 1
            if i >= n:
                break
            e = data[i]
            mapping = {0x6E: 0x0A, 0x72: 0x0D, 0x74: 0x09, 0x62: 0x08, 0x66: 0x0C}
            if e in mapping:
                out.append(mapping[e])
                i += 1
            elif 0x30 <= e <= 0x37:
                j = i
                while j < n and j < i + 3 and 0x30 <= data[j] <= 0x37:
                    j += 1
                out.append(int(data[i:j], 8) & 0xFF)
                i = j
            elif e in b"\r\n":
                i += 1
                if e == 0x0D and i < n and data[i] == 0x0A:
                    i += 1
            else:
                out.append(e)
                i += 1
            continue
        if c == 0x28:
            depth += 1
        elif c == 0x29:
            if depth == 0:
                return bytes(out), i + 1
            depth -= 1
        out.append(c)
        i += 1
    return bytes(out), i


def _read_hex(data: bytes, i: int) -> tuple[bytes, int]:
    j = data.index(b">", i)
    raw = re.sub(rb"\s", b"", data[i + 1:j])
    if len(raw) % 2:
        raw += b"0"
    return bytes.fromhex(raw.decode("ascii")), j + 1


def _read_token(data: bytes, i: int):
    """Return (value, kind, next_index). kind: 'val', 'op', 'end_array', 'end_dict'."""
    c = data[i]
    if c == 0x2F:  # name
        j = i + 1
        while j < len(data) and data[j] not in WHITESPACE and data[j] not in DELIMS:
            j += 1
        raw = data[i + 1:j]
        name = re.sub(rb"#([0-9A-Fa-f]{2})", lambda m: bytes([int(m.group(1), 16)]), raw)
        return Name(name.decode("latin-1")), "val", j
    if c == 0x28:
        s, j = _read_string(data, i)
        return s, "val", j
    if c == 0x3C:
        if data[i + 1:i + 2] == b"<":
            return None, "begin_dict", i + 2
        s, j = _read_hex(data, i)
        return s, "val", j
    if c == 0x3E and data[i + 1:i + 2] == b">":
        return None, "end_dict", i + 2
    if c == 0x5B:
        return None, "begin_array", i + 1
    if c == 0x5D:
        return None, "end_array", i + 1
    m = _NUM.match(data, i)
    if m and (m.end() >= len(data) or data[m.end()] in WHITESPACE or data[m.end()] in DELIMS):
        txt = m.group(0)
        val = float(txt) if b"." in txt else int(txt)
        return val, "val", m.end()
    j = i
    while j < len(data) and data[j] not in WHITESPACE and data[j] not in DELIMS:
        j += 1
    if j == i:
        j = i + 1
    word = data[i:j].decode("latin-1")
    if word == "true":
        return True, "val", j
    if word == "false":
        return False, "val", j
    if word == "null":
        return None, "val", j
    return word, "op", j


_TOKEN = re.compile(
    rb"(?P<ws>[\x00\t\n\x0c\r ]+|%[^\r\n]*)"
    rb"|(?P<name>/[^\x00\t\n\x0c\r ()<>\[\]{}/%]*)"
    rb"|(?P<num>[+-]?(?:\d+\.?\d*|\.\d+))(?=[\x00\t\n\x0c\r ()<>\[\]{}/%]|$)"
    rb"|(?P<dopen><<)|(?P<dclose>>>)"
    rb"|(?P<hex><[0-9A-Fa-f\x00\t\n\x0c\r ]*>)"
    rb"|(?P<str>\()"
    rb"|(?P<aopen>\[)|(?P<aclose>\])"
    rb"|(?P<word>[^\x00\t\n\x0c\r ()<>\[\]{}/%]+)"
    rb"|(?P<other>.)",
    re.S,
)
_NAME_ESC = re.compile(rb"#([0-9A-Fa-f]{2})")
_BI_ID = re.compile(rb"\sID[\s]")
_BI_EI = re.compile(rb"\sEI(?=[\s]|$)")


def tokenize(data: bytes):
    """Yield Instr for every operator. Inline images (BI..ID..EI) are skipped whole."""
    i = 0
    n = len(data)
    stack: list = [[]]
    start = None
    match = _TOKEN.match
    while i < n:
        m = match(data, i)
        if m is None:  # pragma: no cover - the pattern matches any byte
            i += 1
            continue
        kind = m.lastgroup
        j = m.end()
        if kind == "ws":
            i = j
            continue
        if start is None:
            start = i
        if kind == "num":
            txt = m.group(kind)
            stack[-1].append(float(txt) if b"." in txt else int(txt))
        elif kind == "name":
            raw = m.group(kind)[1:]
            if b"#" in raw:
                raw = _NAME_ESC.sub(lambda mm: bytes([int(mm.group(1), 16)]), raw)
            stack[-1].append(Name(raw.decode("latin-1")))
        elif kind == "hex":
            hexs = re.sub(rb"\s", b"", m.group(kind)[1:-1])
            if len(hexs) % 2:
                hexs += b"0"
            stack[-1].append(bytes.fromhex(hexs.decode("ascii")))
        elif kind == "str":
            value, j = _read_string(data, i)
            stack[-1].append(value)
        elif kind == "aopen":
            stack.append([])
        elif kind == "dopen":
            stack.append(["__dict__"])
        elif kind == "aclose":
            if len(stack) > 1 and (not stack[-1] or stack[-1][0] != "__dict__"):
                arr = stack.pop()
                stack[-1].append(arr)
        elif kind == "dclose":
            if len(stack) > 1 and stack[-1] and stack[-1][0] == "__dict__":
                items = stack.pop()[1:]
                d = {}
                for k in range(0, len(items) - 1, 2):
                    d[str(items[k])] = items[k + 1]
                stack[-1].append(d)
        elif kind == "word":
            word = m.group(kind).decode("latin-1")
            if word == "true":
                stack[-1].append(True)
            elif word == "false":
                stack[-1].append(False)
            elif word == "null":
                stack[-1].append(None)
            elif len(stack) > 1:
                stack[-1].append(word)  # e.g. "R" inside an array of references
            elif word == "BI":
                mid = _BI_ID.search(data, j)
                if not mid:
                    return
                e = _BI_EI.search(data, mid.end())
                end = e.end() if e else n
                yield Instr("BI", [], start, end)
                stack = [[]]
                start = None
                i = end
                continue
            else:
                yield Instr(word, stack[0], start, j)
                stack = [[]]
                start = None
        i = j


def mat_mul(a: tuple, b: tuple) -> tuple:
    a0, a1, a2, a3, a4, a5 = a
    b0, b1, b2, b3, b4, b5 = b
    return (a0 * b0 + a1 * b2, a0 * b1 + a1 * b3, a2 * b0 + a3 * b2, a2 * b1 + a3 * b3,
            a4 * b0 + a5 * b2 + b4, a4 * b1 + a5 * b3 + b5)


IDENTITY = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)


@dataclass
class TextOp:
    seqno: int
    instr: Instr
    font: str | None
    size: float
    ctm: tuple
    mcid: int | None
    artifact: bool
    section_start: int | None  # byte offset of the BDC that opened the innermost MCID section
    marked: list = field(default_factory=list)
    # Where the operator starts drawing, in PDF default user space, when the
    # text position is known (it is unknown after an earlier show in the same
    # BT block without repositioning, because that needs glyph widths).
    origin: tuple[float, float] | None = None


@dataclass
class Section:
    mcid: int | None
    tag: str
    bdc_start: int
    bdc_end: int
    emc_start: int | None = None
    emc_end: int | None = None
    ctm_at_open: tuple = IDENTITY
    depth_q: int = 0
    has_text: bool = False


def walk(data: bytes) -> tuple[list[TextOp], list[Section], list[Instr]]:
    """Text-showing ops with their MCID/CTM, and all marked-content sections.

    TextOp.seqno matches MuPDF's texttrace "seqno" for the same operator.
    """
    instrs = list(tokenize(data))
    ops: list[TextOp] = []
    sections: list[Section] = []
    open_sections: list[Section] = []
    gstack: list[tuple] = []
    ctm = IDENTITY
    font, size = None, 0.0
    seq = 0
    tm = tlm = IDENTITY
    leading = 0.0
    hscale = 1.0
    known = False
    for ins in instrs:
        op = ins.op
        if op == "BT":
            tm = tlm = IDENTITY
            known = True
        elif op == "Tm" and len(ins.operands) == 6:
            try:
                tm = tlm = tuple(float(v) for v in ins.operands)
                known = True
            except (TypeError, ValueError):
                known = False
        elif op in ("Td", "TD") and len(ins.operands) == 2:
            try:
                tx, ty = float(ins.operands[0]), float(ins.operands[1])
                tlm = mat_mul((1.0, 0.0, 0.0, 1.0, tx, ty), tlm)
                tm = tlm
                if op == "TD":
                    leading = -ty
            except (TypeError, ValueError):
                known = False
        elif op == "T*":
            tlm = mat_mul((1.0, 0.0, 0.0, 1.0, 0.0, -leading), tlm)
            tm = tlm
        elif op == "TL" and ins.operands:
            try:
                leading = float(ins.operands[0])
            except (TypeError, ValueError):
                pass
        elif op == "Tz" and ins.operands:
            try:
                hscale = float(ins.operands[0]) / 100.0
            except (TypeError, ValueError):
                pass
        if op in ("'", '"'):
            tlm = mat_mul((1.0, 0.0, 0.0, 1.0, 0.0, -leading), tlm)
            tm = tlm
        if op == "q":
            gstack.append(ctm)
        elif op == "Q":
            if gstack:
                ctm = gstack.pop()
        elif op == "cm" and len(ins.operands) == 6:
            try:
                ctm = mat_mul(tuple(float(v) for v in ins.operands), ctm)
            except (TypeError, ValueError):
                pass
        elif op == "Tf" and len(ins.operands) >= 2:
            font = str(ins.operands[0])
            try:
                size = float(ins.operands[1])
            except (TypeError, ValueError):
                size = 0.0
        elif op in ("BDC", "BMC"):
            tag = str(ins.operands[0]) if ins.operands else ""
            mcid = None
            if op == "BDC" and len(ins.operands) >= 2 and isinstance(ins.operands[1], dict):
                v = ins.operands[1].get("MCID")
                mcid = v if isinstance(v, int) else None
            sec = Section(mcid, tag, ins.start, ins.end, ctm_at_open=ctm, depth_q=len(gstack))
            open_sections.append(sec)
            sections.append(sec)
        elif op == "EMC":
            if open_sections:
                sec = open_sections.pop()
                sec.emc_start, sec.emc_end = ins.start, ins.end
        if op in TEXT_SHOW:
            mcid = None
            artifact = False
            sec_start = None
            for sec in reversed(open_sections):
                if sec.mcid is not None and mcid is None:
                    mcid = sec.mcid
                    sec_start = sec.bdc_start
                if sec.tag == "Artifact":
                    artifact = True
            for sec in open_sections:
                sec.has_text = True
            origin = None
            if known:
                dx = 0.0
                if op == "TJ" and ins.operands and isinstance(ins.operands[0], list):
                    arr = ins.operands[0]
                    if arr and isinstance(arr[0], (int, float)):
                        dx = -float(arr[0]) / 1000.0 * size * hscale
                trm = mat_mul((1.0, 0.0, 0.0, 1.0, dx, 0.0), mat_mul(tm, ctm))
                origin = (trm[4], trm[5])
            ops.append(TextOp(seq, ins, font, size, ctm, mcid, artifact, sec_start, origin=origin))
            known = False
        if op in DRAWING:
            seq += 1
    return ops, sections, instrs


def section_by_mcid(sections: list[Section], mcid: int) -> Section | None:
    for sec in sections:
        if sec.mcid == mcid:
            return sec
    return None
