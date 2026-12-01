"""LibreOffice conversions, isolated per call.

Each call gets its own -env:UserInstallation profile (copied from a profile
pre-initialised at image build time), its own temp directory, a timeout, and
its whole process group killed when it overruns.
"""

from __future__ import annotations

import json
import os
import shutil
import signal
import subprocess
import tempfile
import time
import uuid
from pathlib import Path

from . import config
from .errors import EngineError

# Set by the pool worker: a shared int the pool reads to kill the LibreOffice
# process group if it has to kill the worker, and the job's wall-clock deadline.
CHILD_GROUP = None
DEADLINE: float | None = None

_PDF_EXPORT_BASE = {
    "UseTaggedPDF": {"type": "boolean", "value": "true"},
    "ExportFormFields": {"type": "boolean", "value": "false"},
    "EmbedStandardFonts": {"type": "boolean", "value": "true"},
    "DisplayPDFDocumentTitle": {"type": "boolean", "value": "true"},
    "ExportBookmarks": {"type": "boolean", "value": "true"},
}


def soffice_available() -> bool:
    return shutil.which(config.SOFFICE_BIN) is not None


def pdf_filter(pdfua: bool = True, pdfa: str | None = None, destinations: bool = False) -> str:
    """`destinations`: Writer bookmarks become named destinations (the
    generator reads where its blocks landed from them)."""
    opts = dict(_PDF_EXPORT_BASE)
    if destinations:
        opts["ExportBookmarksToPDFDestination"] = {"type": "boolean", "value": "true"}
    if pdfa:
        level = {"1b": "1", "2b": "2", "3b": "3", "4": "4"}.get(str(pdfa).lower())
        if level is None:
            raise EngineError("bad_request", f"unknown PDF/A level {pdfa}", 400, "רמת PDF/A אינה מוכרת")
        if level == "1" and pdfua:
            # LibreOffice silently drops PDF/UA on PDF 1.4, which PDF/A-1 forces.
            raise EngineError("bad_request", "PDF/UA cannot be combined with PDF/A-1b", 400,
                              "לא ניתן לשלב PDF/UA עם PDF/A-1b")
        opts["SelectPdfVersion"] = {"type": "long", "value": level}
    else:
        opts["SelectPdfVersion"] = {"type": "long", "value": "17"}
    if pdfua:
        opts["PDFUACompliance"] = {"type": "boolean", "value": "true"}
    return "pdf:writer_pdf_Export:" + json.dumps(opts, separators=(",", ":"))


DOCX_FILTER = "docx:MS Word 2007 XML"
# Word 97-2003, for a document uploaded as .doc and exported in its own format.
DOC_FILTER = "doc:MS Word 97"

# Windows' symbol fonts are not in this image, so a Word file's ☞ or ✓ in
# Wingdings came out as a box in our previews. LibreOffice draws their
# characters from OpenSymbol when its replacement table says so; the files
# themselves keep naming Wingdings (Word draws it as before).
SYMBOL_FONTS = ("Wingdings", "Wingdings 2", "Wingdings 3", "Webdings")
_XCU_HEAD = ('<?xml version="1.0" encoding="UTF-8"?>\n<oor:items xmlns:oor="http://openoffice.org/2001/registry" '
             'xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n')
_FONT_TABLE = (
    '<item oor:path="/org.openoffice.Office.Common/Font/Substitution"><prop oor:name="Replacement" '
    'oor:op="fuse"><value>true</value></prop></item>\n' + "".join(
        '<item oor:path="/org.openoffice.Office.Common/Font/Substitution/FontPairs"><node oor:name="formy{0}" '
        'oor:op="replace"><prop oor:name="Always" oor:op="fuse"><value>true</value></prop><prop '
        'oor:name="OnScreenOnly" oor:op="fuse"><value>false</value></prop><prop oor:name="ReplaceFont" '
        'oor:op="fuse"><value>{1}</value></prop><prop oor:name="SubstituteFont" oor:op="fuse">'
        '<value>OpenSymbol</value></prop></node></item>\n'.format(i, name) for i, name in enumerate(SYMBOL_FONTS)))


# A file must never make LibreOffice fetch or run anything: not a linked
# image, a remote template or an OLE link (a request from inside the service
# to an address the file chose), not a macro. Links from untrusted documents
# are blocked, links are never updated on loading, macros never run, and
# every web request LibreOffice would make goes to a proxy that is not there
# (127.0.0.1:9): a binary .doc keeps its linked pictures, and LibreOffice
# fetched them despite the block (verified in the prod image, 25.2).
NO_NETWORK_PROXY = ("127.0.0.1", 9)


def _setting(path: str, name: str, value) -> str:
    return (f'<item oor:path="{path}"><prop oor:name="{name}" oor:op="fuse"><value>{value}</value></prop>'
            '</item>\n')


_SCRIPTING = "/org.openoffice.Office.Common/Security/Scripting"
_SECURITY = "".join([
    _setting(_SCRIPTING, "BlockUntrustedRefererLinks", "true"),
    _setting(_SCRIPTING, "DisableMacrosExecution", "true"),
    _setting(_SCRIPTING, "MacroSecurityLevel", 3),
    _setting("/org.openoffice.Office.Writer/Content/Update", "Link", 0),  # never: sw's UpdateLinks is
    # NEVER=0, MANUAL=1, AUTOMATIC=2 (Writer.xcs's labels read the other way round)
    _setting("/org.openoffice.Inet/Settings", "ooInetProxyType", 2),
    _setting("/org.openoffice.Inet/Settings", "ooInetNoProxy", ""),
    *(_setting("/org.openoffice.Inet/Settings", f"ooInet{kind}ProxyName", NO_NETWORK_PROXY[0])
      for kind in ("HTTP", "HTTPS", "FTP")),
    *(_setting("/org.openoffice.Inet/Settings", f"ooInet{kind}ProxyPort", NO_NETWORK_PROXY[1])
      for kind in ("HTTP", "HTTPS", "FTP")),
])


def symbol_fonts(profile: Path) -> None:
    """Put the symbol-font replacement table and the security settings in a
    LibreOffice profile. The security block always goes last, so it wins
    over anything the profile had set."""
    reg = profile / "user" / "registrymodifications.xcu"
    if reg.exists():
        text = reg.read_text("utf-8")
        add = ("" if "Font/Substitution/FontPairs" in text else _FONT_TABLE) + \
              ("" if text.rstrip().endswith(_SECURITY + "</oor:items>") else _SECURITY)
        if add and "</oor:items>" in text:
            head, _sep, tail = text.rpartition("</oor:items>")
            reg.write_text(head + add + "</oor:items>" + tail, "utf-8")
        return
    reg.parent.mkdir(parents=True, exist_ok=True)
    reg.write_text(_XCU_HEAD + _FONT_TABLE + _SECURITY + "</oor:items>\n", "utf-8")


REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"


_R_NS = ("http://schemas.openxmlformats.org/officeDocument/2006/relationships",
         "http://purl.oclc.org/ooxml/officeDocument/relationships")
# The elements whose r:id names a hyperlink: Word's own and DrawingML's (transitional and strict).
_LINK_ELEMENTS = {(ns, "hyperlink") for ns in ("http://schemas.openxmlformats.org/wordprocessingml/2006/main",
                                               "http://purl.oclc.org/ooxml/wordprocessingml/main")} | \
                 {(ns, name) for ns in ("http://schemas.openxmlformats.org/drawingml/2006/main",
                                        "http://purl.oclc.org/ooxml/drawingml/main")
                  for name in ("hlinkClick", "hlinkHover")}
_SCAN_MAX = 64 * 1024 * 1024


def _source_part(rels: str) -> str | None:
    """The part a relationships part belongs to: word/_rels/document.xml.rels
    is word/document.xml's. None for the package's own (_rels/.rels)."""
    folder, _sep, leaf = rels.rpartition("/")
    if not (folder == "_rels" or folder.endswith("/_rels")) or not leaf.lower().endswith(".rels"):
        return None
    name = leaf[: -len(".rels")]
    return folder[: -len("_rels")] + name if name else None


def _not_only_hyperlinks(raw: bytes, ids: set[str], parser) -> set[str] | None:
    """Of these relationship Ids, the ones something other than a hyperlink
    refers to in this part (whatever its encoding); None when it does not
    parse."""
    from lxml import etree

    try:
        root = etree.fromstring(raw, parser)
    except Exception:  # noqa: BLE001 - not XML, an encoding lxml cannot read: nothing is known
        return None
    used = set()
    for el in root.iter():
        if not isinstance(el.tag, str):
            continue
        for key, value in el.attrib.items():
            value = value.strip()
            if value not in ids:
                continue
            q, k = etree.QName(el), etree.QName(key)
            if (q.namespace, q.localname) in _LINK_ELEMENTS and k.namespace in _R_NS and k.localname == "id":
                continue
            used.add(value)
    return used


def local_only(data: bytes) -> bytes:
    """The copy of a Word file LibreOffice converts, without its external
    relationships (a linked image, a remote template, an OLE link, a
    subdocument). A hyperlink is kept when only hyperlinks (w:hyperlink,
    a:hlinkClick/Hover) refer to it in its own part, the one LibreOffice
    looks its Id up for: it finds a relationship by its Id, not its Type, so
    one a picture uses goes, whatever it is called. When that part is
    missing, too big or does not parse, its external hyperlinks go too. The
    person's own file keeps them (Word asks before it loads any). The same
    bytes when there are none, or when it is not a zip. Each .rels part is
    parsed as XML (namespace-aware, so no spelling of a relationship slips
    through); one that does not parse, has no Relationships root, or
    declares a DTD (OPC forbids it, and an entity could spell "External"),
    is refused, and so is a file with a part that does not inflate when the
    copy has to be written."""
    import io
    import zipfile

    from lxml import etree

    from .errors import EngineError

    try:
        zin = zipfile.ZipFile(io.BytesIO(data))
        infos = zin.infolist()
    except zipfile.BadZipFile:
        return data
    parser = etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False, huge_tree=False)

    def refuse(name: str, why: str) -> EngineError:
        return EngineError("corrupt_input", f"{name}: {why}", 422, "לא ניתן לקרוא את הקובץ")

    def read(name: str) -> bytes:
        try:
            return zin.read(name)
        except Exception as exc:  # noqa: BLE001 - a bad CRC, a broken deflate stream, an encrypted entry
            raise refuse(name, f"unreadable part ({type(exc).__name__})") from None

    def relationships(root) -> list:
        return [el for el in root.iter() if isinstance(el.tag, str) and el is not root
                and etree.QName(el).localname == "Relationship"]

    def external(rel) -> bool:
        return (rel.get("TargetMode") or "").strip().lower() == "external"

    def hyperlink(rel) -> bool:
        return (rel.get("Type") or "").strip().rstrip("/").endswith("/hyperlink")

    by_lower: dict[str, list] = {}
    for info in infos:
        by_lower.setdefault(info.filename.lower(), []).append(info)

    def unsafe_links(rels_name: str, links: set[str]) -> set[str]:
        source = _source_part(rels_name)
        if source is None:
            return set() if rels_name.lower() == "_rels/.rels" else set(links)
        found = by_lower.get(source.lower(), [])
        if len(found) != 1 or found[0].file_size > _SCAN_MAX:
            return set(links)  # no such part (or two), or one too big to read: nothing is known
        try:
            raw = zin.read(found[0].filename)
        except Exception:  # noqa: BLE001
            return set(links)
        used = _not_only_hyperlinks(raw, links, parser)
        return set(links) if used is None else used

    changed = {}
    for info in infos:
        name = info.filename
        if not name.lower().endswith(".rels"):
            continue
        xml = read(name)
        if b"<!doctype" in xml[:4096].lower() or b"<!entity" in xml.lower():
            raise refuse(name, "a relationships part with a DTD")
        try:
            root = etree.fromstring(xml, parser)
        except etree.XMLSyntaxError as exc:
            raise refuse(name, f"unreadable relationships ({exc})") from None
        if not isinstance(root.tag, str) or etree.QName(root).localname != "Relationships":
            raise refuse(name, "a relationships part without its Relationships root")
        rels = relationships(root)
        links = {(rel.get("Id") or "").strip() for rel in rels if external(rel) and hyperlink(rel)} - {""}
        unsafe = unsafe_links(name, links) if links else set()
        gone = False
        for rel in rels:
            if not external(rel):
                continue
            rid = (rel.get("Id") or "").strip()
            if hyperlink(rel) and rid and rid not in unsafe:
                continue
            rel.getparent().remove(rel)
            gone = True
        if gone:
            changed[name] = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
    if not changed:
        return data
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
        for info in infos:
            zout.writestr(info, changed[info.filename] if info.filename in changed else read(info.filename))
    return out.getvalue()


def convert(data: bytes, src_ext: str, target: str, *, pdfua: bool = True, pdfa: str | None = None,
            timeout: float | None = None, destinations: bool = False) -> bytes:
    """Convert bytes with LibreOffice. target is "docx", "doc" or "pdf"."""
    if not soffice_available():
        raise EngineError("converter_unavailable", "LibreOffice is not installed in this environment", 503,
                          "שירות ההמרה אינו זמין")
    timeout = config.SOFFICE_TIMEOUT_S if timeout is None else timeout
    if DEADLINE is not None:
        remaining = DEADLINE - time.time() - 1.0
        if remaining <= 1.0:
            raise EngineError("conversion_timeout", "no time left in this request for LibreOffice", 504,
                              "המרת המסמך ארכה זמן רב מדי")
        timeout = min(timeout, remaining)
    filt = {"docx": DOCX_FILTER, "doc": DOC_FILTER}.get(target) or pdf_filter(pdfua, pdfa, destinations)
    work = Path(tempfile.mkdtemp(prefix="lo-"))
    try:
        profile = work / "profile"
        template = config.LO_PROFILE_TEMPLATE
        if template and os.path.isdir(template):
            shutil.copytree(template, profile, symlinks=False)
        symbol_fonts(profile)
        src = work / f"input.{src_ext}"
        src.write_bytes(local_only(data) if src_ext == "docx" else data)
        outdir = work / "out"
        outdir.mkdir()
        cmd = [
            config.SOFFICE_BIN, "--headless", "--norestore", "--nologo", "--nodefault", "--nolockcheck",
            "--nofirststartwizard", f"-env:UserInstallation={profile.as_uri()}",
            "--convert-to", filt, "--outdir", str(outdir), str(src),
        ]
        env = {
            "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
            "HOME": str(work),
            "LANG": "C.UTF-8",
            "LC_ALL": "C.UTF-8",
            "SAL_USE_VCLPLUGIN": "svp",
            "TMPDIR": str(work),
            **{k: "http://%s:%d" % NO_NETWORK_PROXY for k in ("http_proxy", "https_proxy", "ftp_proxy", "all_proxy",
                                                              "HTTP_PROXY", "HTTPS_PROXY", "FTP_PROXY", "ALL_PROXY")},
        }
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env, cwd=work,
                                start_new_session=True)
        if CHILD_GROUP is not None:
            CHILD_GROUP.value = proc.pid  # a new session: its group id is its pid
        try:
            out, err = proc.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            _kill_group(proc)
            raise EngineError("conversion_timeout", f"LibreOffice did not finish within {timeout:.0f}s", 504,
                              "המרת המסמך ארכה זמן רב מדי") from None
        finally:
            _kill_group(proc)
            if CHILD_GROUP is not None:
                CHILD_GROUP.value = 0
        produced = outdir / f"input.{target}"
        if proc.returncode != 0 or not produced.exists() or produced.stat().st_size == 0:
            detail = (err or out or b"").decode("utf-8", "replace").strip()[-400:]
            raise EngineError("conversion_failed", f"LibreOffice could not convert to {target}: {detail}", 422,
                              "המרת המסמך נכשלה")
        return produced.read_bytes()
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _kill_group(proc: subprocess.Popen) -> None:
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError, OSError):
        pass
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        pass


def new_job_id() -> str:
    return uuid.uuid4().hex
