"""Format sniffing from content, never from the filename alone."""

from __future__ import annotations

import io
import zipfile

from .errors import EngineError, unsupported

OLE2_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
# A password-protected Word file (.docx, .xlsx...) is an OLE2 container with these streams.
ENCRYPTED_PACKAGE = "EncryptedPackage".encode("utf-16-le")
# Every Word 97-2003 (and 6/95) document is an OLE2 container with this stream.
WORD_STREAM = "WordDocument".encode("utf-16-le")
MACRO_TYPE = b"macroEnabled"


def sniff(data: bytes, filename: str | None = None) -> str:
    """Return "pdf", "docx" or "doc"; raise unsupported_format otherwise."""
    head = data[:1024]
    if b"%PDF-" in head:
        return "pdf"
    if data.startswith(OLE2_MAGIC):
        if ENCRYPTED_PACKAGE in data:
            raise EngineError("encrypted", "the Word file is password protected", 422, "הקובץ מוגן בסיסמה. שמרו עותק בלי סיסמה והעלו אותו שוב.")
        if WORD_STREAM not in data:
            # Another Office file (Excel, PowerPoint, an Outlook message) or a damaged one: LibreOffice
            # would read it as text, for minutes (a junk .doc held a worker 6 minutes in analyze).
            raise EngineError("unsupported_format", "an OLE2 file without a WordDocument stream is not a Word "
                              "document", 415, "הקובץ אינו מסמך Word תקין")
        return "doc"
    if head.lstrip().startswith(b"{\\rtf"):
        return "doc"  # RTF saved as .doc: LibreOffice converts it the same way
    if data.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                names = set(zf.namelist())
                macro = "word/document.xml" in names and _macro_enabled(zf)
        except zipfile.BadZipFile as exc:
            raise unsupported(f"broken zip container: {exc}") from exc
        if "word/document.xml" in names:
            if macro:
                raise EngineError("unsupported_format", "a macro-enabled Word document (.docm)", 415,
                                  'קובץ Word עם פקודות מאקרו אינו נתמך. שמרו אותו ב-Word כ"מסמך Word" והעלו אותו שוב.')
            return "docx"
        raise unsupported("zip container is not a Word document")
    name = (filename or "").lower()
    raise unsupported(f"unrecognised file content ({name or 'no filename'})")


def _macro_enabled(zf: zipfile.ZipFile) -> bool:
    """A .docm (or a .docm renamed .docx): the document's own VBA project
    (word/vbaProject.bin), or a main part of the macro-enabled type. Word
    refuses such a file under a .docx name. A macro-enabled workbook or
    other part embedded in a plain document does not count."""
    import re

    if any(n.lower() == "word/vbaproject.bin" for n in zf.namelist()):
        return True
    try:
        info = zf.getinfo("[Content_Types].xml")
    except KeyError:
        return False
    if info.file_size > 1024 * 1024:
        return False
    with zf.open(info) as fh:
        types = fh.read()
    for m in re.finditer(rb"<(?:\w+:)?Override\b[^>]*>", types):
        tag = m.group(0)
        part = re.search(rb'PartName\s*=\s*["\']([^"\']*)["\']', tag)
        if part and part.group(1).lower() == b"/word/document.xml":
            return MACRO_TYPE in tag
    return False
