"""Safe reading and writing of OOXML (zip) packages.

Untrusted input: entry count, total and per-entry inflated sizes and the
compression ratio are capped before anything is inflated, and XML is parsed
without DTDs, entity expansion or network access. Parts the editor does not
touch are written back byte for byte.
"""

from __future__ import annotations

import io
import zipfile

from lxml import etree

from ..errors import EngineError, corrupt

MAX_ENTRIES = 3000
MAX_TOTAL_INFLATED = 250 * 1024 * 1024
MAX_ENTRY_INFLATED = 80 * 1024 * 1024
MAX_RATIO = 250

NS = {
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "pic": "http://schemas.openxmlformats.org/drawingml/2006/picture",
    "mc": "http://schemas.openxmlformats.org/markup-compatibility/2006",
    "v": "urn:schemas-microsoft-com:vml",
    "wps": "http://schemas.microsoft.com/office/word/2010/wordprocessingShape",
    "cp": "http://schemas.openxmlformats.org/package/2006/metadata/core-properties",
    "dc": "http://purl.org/dc/elements/1.1/",
    "dcterms": "http://purl.org/dc/terms/",
    "ep": "http://schemas.openxmlformats.org/officeDocument/2006/extended-properties",
    "rel": "http://schemas.openxmlformats.org/package/2006/relationships",
    "ct": "http://schemas.openxmlformats.org/package/2006/content-types",
    "xml": "http://www.w3.org/XML/1998/namespace",
}
W = "{%s}" % NS["w"]


def qn(tag: str) -> str:
    prefix, local = tag.split(":")
    return "{%s}%s" % (NS[prefix], local)


def xml_parser() -> etree.XMLParser:
    return etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False, dtd_validation=False,
                           huge_tree=False, remove_blank_text=False)


def parse_xml(data: bytes, name: str = "") -> etree._Element:
    head = data[:4096]
    if b"<!DOCTYPE" in head or b"<!ENTITY" in head:
        raise corrupt(f"{name}: DTDs are not allowed in OOXML parts")
    try:
        return etree.fromstring(data, parser=xml_parser())
    except etree.XMLSyntaxError as exc:
        raise corrupt(f"{name}: malformed XML: {exc}") from exc


def serialize(root: etree._Element) -> bytes:
    return etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)


class Package:
    def __init__(self, data: bytes):
        try:
            self._zip = zipfile.ZipFile(io.BytesIO(data))
        except zipfile.BadZipFile as exc:
            raise corrupt(f"not a zip package: {exc}") from exc
        infos = self._zip.infolist()
        if len(infos) > MAX_ENTRIES:
            raise corrupt(f"package has {len(infos)} entries")
        total = 0
        for info in infos:
            name = info.filename
            if name.startswith("/") or ".." in name.split("/") or "\\" in name:
                raise corrupt(f"suspicious entry name {name!r}")
            if info.file_size > MAX_ENTRY_INFLATED:
                raise EngineError("input_too_large", f"{name} inflates to {info.file_size} bytes", 413, "הקובץ גדול מדי")
            if info.compress_size and info.file_size / max(info.compress_size, 1) > MAX_RATIO and info.file_size > 1_000_000:
                raise corrupt(f"{name} has a suspicious compression ratio")
            total += info.file_size
        if total > MAX_TOTAL_INFLATED:
            raise EngineError("input_too_large", f"package inflates to {total} bytes", 413, "הקובץ גדול מדי")
        self.infos = infos
        self.names = [i.filename for i in infos]
        self._raw: dict[str, bytes] = {}
        self._xml: dict[str, etree._Element] = {}
        self._dirty: set[str] = set()
        self._new: dict[str, bytes] = {}
        self._deleted: set[str] = set()

    def has(self, name: str) -> bool:
        return name not in self._deleted and (name in self.names or name in self._new)

    def read(self, name: str) -> bytes:
        if name in self._new:
            return self._new[name]
        if name not in self._raw:
            info = self._zip.getinfo(name)
            with self._zip.open(info) as fh:
                data = fh.read(MAX_ENTRY_INFLATED + 1)
            if len(data) > MAX_ENTRY_INFLATED:
                raise EngineError("input_too_large", f"{name} is too large", 413, "הקובץ גדול מדי")
            self._raw[name] = data
        return self._raw[name]

    def xml(self, name: str) -> etree._Element:
        if name not in self._xml:
            self._xml[name] = parse_xml(self.read(name), name)
        return self._xml[name]

    def mark_dirty(self, name: str) -> None:
        self._dirty.add(name)

    def write_part(self, name: str, data: bytes) -> None:
        self._new[name] = data
        self._xml.pop(name, None)
        self._dirty.discard(name)

    def delete_part(self, name: str) -> None:
        """Leave a part out of the saved package (its relationships and
        content-type override are the caller's to remove)."""
        self._deleted.add(name)
        self._new.pop(name, None)
        self._dirty.discard(name)

    @property
    def changed(self) -> bool:
        return bool(self._dirty or self._new or self._deleted)

    def story_parts(self) -> list[str]:
        """Main document first, then headers, footers, notes (by name)."""
        main = "word/document.xml"
        others = sorted(n for n in self.names if n.startswith("word/") and n.count("/") == 1 and (
            n.startswith("word/header") or n.startswith("word/footer") or n in (
                "word/footnotes.xml", "word/endnotes.xml")) and n.endswith(".xml"))
        return [main] + others if main in self.names else others

    def save(self) -> bytes:
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as zout:
            for info in self.infos:
                name = info.filename
                if name in self._deleted:
                    continue
                if name in self._new:
                    data = self._new[name]
                elif name in self._dirty:
                    data = serialize(self._xml[name])
                else:
                    data = self.read(name)
                zi = zipfile.ZipInfo(name, date_time=info.date_time)
                zi.compress_type = info.compress_type
                zi.external_attr = info.external_attr
                zout.writestr(zi, data)
            for name, data in self._new.items():
                if name not in self.names:
                    zi = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
                    zi.compress_type = zipfile.ZIP_DEFLATED
                    zout.writestr(zi, data)
        return out.getvalue()
