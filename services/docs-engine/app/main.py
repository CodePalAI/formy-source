"""HTTP layer: validation, transfer, dispatch to the worker pool."""

from __future__ import annotations

import asyncio
import logging
import os
import shutil
import time
from contextlib import asynccontextmanager
from typing import Any, Literal

from fastapi import Depends, FastAPI, Header, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from . import config, transfer
from . import plan as plan_mod
from .errors import EngineError, bad_request
from .pool import WorkerPool
from .version import ENGINE_VERSION

log = logging.getLogger("docs_engine")


class InlineRunner:
    """Runs jobs in this process, one at a time (tests and local debugging)."""

    def __init__(self) -> None:
        self.size = 1
        self.busy = 0
        self.completed = 0
        self.failed = 0
        self._lock = asyncio.Lock()

    def start(self) -> None:
        pass

    def close(self) -> None:
        pass

    async def run(self, name: str, payload: dict, timeout: float, deadline: float | None = None):
        from . import jobs
        from .pool import past_deadline

        async with self._lock:
            if deadline is not None:
                timeout = min(timeout, deadline - time.time())
                if timeout <= 0:
                    raise past_deadline(name)
            self.busy += 1
            try:
                return await asyncio.wait_for(asyncio.to_thread(jobs.run, name, payload), timeout)
            except asyncio.TimeoutError:
                raise EngineError("timeout", f"{name} did not finish within {timeout:.0f}s", 504,
                                  "עיבוד המסמך ארך זמן רב מדי") from None
            finally:
                self.busy -= 1


def _make_runner():
    if os.environ.get("DOCS_ENGINE_INLINE_JOBS") == "1":
        return InlineRunner()
    return WorkerPool(config.WORKERS, config.JOBS_PER_WORKER)


@asynccontextmanager
async def lifespan(app: FastAPI):
    runner = _make_runner()
    runner.start()
    app.state.runner = runner
    app.state.started = time.time()
    log.info("docs-engine %s ready with %s worker(s)", ENGINE_VERSION, runner.size)
    try:
        yield
    finally:
        runner.close()


app = FastAPI(title="Formy docs-engine", version=ENGINE_VERSION, lifespan=lifespan,
              docs_url=None, redoc_url=None)


class BodyLimit:
    """Reject request bodies larger than MAX_BODY_BYTES.

    A declared Content-Length is checked up front; a chunked body is read
    here, up to the limit, and replayed to the app, so an oversized one gets
    the same 413 envelope instead of a body-parsing error.
    """

    def __init__(self, app, limit: int):
        self.inner = app
        self.limit = limit

    def _too_large(self) -> dict:
        return _error_body(EngineError("input_too_large", f"request body exceeds {self.limit} bytes", 413,
                                       "הקובץ גדול מדי"))

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope.get("method") in ("GET", "HEAD", "OPTIONS"):
            return await self.inner(scope, receive, send)
        for key, value in scope.get("headers", []):
            if key == b"content-length" and value.isdigit() and int(value) > self.limit:
                return await _send_json(send, 413, self._too_large())
        chunks: list[bytes] = []
        seen = 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return None
            if message["type"] != "http.request":
                continue
            body = message.get("body", b"")
            seen += len(body)
            if seen > self.limit:
                return await _send_json(send, 413, self._too_large())
            chunks.append(body)
            if not message.get("more_body", False):
                break
        # Replayed message by message, each dropped as it is delivered: the
        # app holds its own copy, and the middleware keeps none.

        async def replay():
            if chunks:
                return {"type": "http.request", "body": chunks.pop(0), "more_body": bool(chunks)}
            return await receive()

        return await self.inner(scope, replay, send)


async def _send_json(send, status: int, body: dict) -> None:
    import json

    raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
    await send({"type": "http.response.start", "status": status,
                "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(raw)).encode())]})
    await send({"type": "http.response.body", "body": raw})


def _error_body(exc: EngineError) -> dict:
    return {"engine_version": ENGINE_VERSION, "error": exc.to_dict()}


app.add_middleware(BodyLimit, limit=config.MAX_BODY_BYTES)


@app.exception_handler(EngineError)
async def _engine_error(_request: Request, exc: EngineError):
    return JSONResponse(_error_body(exc), status_code=exc.status)


@app.exception_handler(RequestValidationError)
async def _validation_error(_request: Request, exc: RequestValidationError):
    detail = "; ".join(f"{'.'.join(str(p) for p in e.get('loc', []))}: {e.get('msg')}" for e in exc.errors())[:800]
    return JSONResponse(_error_body(bad_request(detail)), status_code=400)


def require_token(x_docs_engine_token: str | None = Header(default=None)) -> None:
    if config.API_TOKEN and x_docs_engine_token != config.API_TOKEN:
        raise EngineError("unauthorized", "missing or wrong X-Docs-Engine-Token", 401, "אין הרשאה")


# --------------------------------------------------------------------------- models


class FileRef(BaseModel):
    model_config = ConfigDict(extra="allow")
    input_url: str | None = None
    input_b64: str | None = None
    filename: str | None = None


class InspectRequest(FileRef):
    preview: bool = True


class RenderRequest(FileRef):
    pages: list[int] = Field(default_factory=lambda: [1])
    dpi: float = 110
    clip: list[float] | None = None
    page_put_urls: dict[str, str] | None = None


class ConvertRequest(FileRef):
    to: Literal["docx", "pdf", "doc"]
    output_put_url: str | None = None
    pdfua: bool = True
    pdfa: str | None = None


class AssetRef(BaseModel):
    model_config = ConfigDict(extra="allow")
    url: str | None = None
    b64: str | None = None
    alt_he: str | None = None


class MatchRequest(FileRef):
    plan: dict[str, Any]
    assets: dict[str, AssetRef] | None = None
    # The caller's own time limit: a job is not started, or is stopped, once
    # it has passed (never later than DOCS_ENGINE_JOB_TIMEOUT_S).
    deadline_seconds: float | None = Field(default=None, gt=0, le=3600)


class ApplyRequest(FileRef):
    plan: dict[str, Any]
    decisions: dict[str, str] = Field(default_factory=dict)
    output_put_url: str | None = None
    preview_put_urls: dict[str, dict[str, str]] | None = None
    previews: bool = True
    assets: dict[str, AssetRef] | None = None
    dry_run: bool = False  # grade only: no output file, no previews
    deadline_seconds: float | None = Field(default=None, gt=0, le=3600)


class ForecastInput(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: str
    input_url: str | None = None
    input_b64: str | None = None
    filename: str | None = None


class ForecastRequest(BaseModel):
    model_config = ConfigDict(extra="allow")
    plan: dict[str, Any]
    decisions: dict[str, str] = Field(default_factory=dict)
    inputs: list[ForecastInput]
    assets: dict[str, AssetRef] | None = None
    deadline_seconds: float | None = Field(default=None, gt=0, le=3600)


class LocateRequest(FileRef):
    phrases: list[str | dict[str, Any]]


class ConcordanceInput(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: str
    input_url: str | None = None
    input_b64: str | None = None
    filename: str | None = None
    text: str | None = None
    page_offsets: list[int] | None = None


class ConcordanceRequest(BaseModel):
    model_config = ConfigDict(extra="allow")
    inputs: list[ConcordanceInput]
    # v1: plain phrases, or {"term", "morphology", "whole_word", "digits_flexible", "exceptions"}.
    terms: list[str | dict[str, Any]] | None = None
    # v2 (search_library): {"phrase", "morphology", "whole_word", "digits_flexible", "exceptions"}.
    phrases: list[str | dict[str, Any]] | None = None
    variants_of: list[list[str | dict[str, Any]] | dict[str, Any]] | None = None
    max_contexts: int = 5


class GenerateRequest(BaseModel):
    model_config = ConfigDict(extra="allow")
    spec: dict[str, Any]
    template_url: str | None = None
    template_b64: str | None = None
    # With a template: where the body goes ("b7:before", "b3:replace",
    # "b5:after", "end"); missing, the template's suggested point.
    insert_at: str | None = Field(default=None, max_length=40)
    # With a template: body blocks (ids from /v1/template/analyze) to leave out,
    # or to print as the header / footer of every page.
    remove_blocks: list[str] | None = Field(default=None, max_length=500)
    header_blocks: list[str] | None = Field(default=None, max_length=100)
    footer_blocks: list[str] | None = Field(default=None, max_length=100)
    # With a template: the person's kind for blocks (same ids), set before
    # anything reads a role (the default insert point, the template's own
    # declaration or signatures, where approvals go).
    roles: dict[str, Literal["declaration", "signatures", "fixed_text", "title"]] | None = \
        Field(default=None, max_length=500)
    output_docx_put_url: str | None = None
    output_pdf_put_url: str | None = None
    assets: dict[str, AssetRef] | None = None


class TemplateAnalyzeRequest(FileRef):
    previews: bool = True


class BandsAnalyzeRequest(FileRef):
    page: int = Field(default=1, ge=1)
    dpi: float = Field(default=130, ge=72, le=200)
    image_put_url: str | None = None
    form_code: str | None = Field(default=None, max_length=40)  # as for crop: for `candidates`
    title: str | None = Field(default=None, max_length=300)


class Band(BaseModel):
    y0: float
    y1: float


class BandsCropRequest(FileRef):
    page: int = Field(default=1, ge=1)
    header: Band | None = None
    footer: Band | None = None
    header_put_url: str | None = None
    footer_put_url: str | None = None
    remove: bool = True  # the source's own page numbers, form code and version taken out
    form_code: str | None = Field(default=None, max_length=40)  # the source's known form number
    title: str | None = Field(default=None, max_length=300)  # the source's known title


# Proposal review calls run on the workers Document Studio uses, so each is
# held to a short deadline whatever the caller asks (the caps on pages and
# resolution are in app/review/prepare.py).
REVIEW_DEADLINE_S = 30.0


class ReviewRequest(FileRef):
    deadline_seconds: float | None = Field(default=None, gt=0, le=3600)


def _review_deadline(req: ReviewRequest) -> float | None:
    return deadline_at(min(REVIEW_DEADLINE_S, req.deadline_seconds or REVIEW_DEADLINE_S))


class ReviewPrepareRequest(ReviewRequest):
    dpi: float = Field(default=150, ge=1, le=1200)
    image_format: Literal["jpeg", "png"] = "jpeg"
    quality: int = Field(default=82, ge=40, le=95)
    thumb_width: int = Field(default=160, ge=48, le=320)
    # Pages drawn at `dpi` in this call (at most 12); missing: the first 12.
    render_pages: list[int] | None = None
    words: bool = True
    # Drop each page's white margins from its drawing; each render says the part it covers (`clip`, 0..1000).
    trim: bool = False
    # page number -> presigned PUT for its thumbnail (JPEG); missing pages come back inline.
    thumb_put_urls: dict[str, str] | None = None


class ReviewRenderRequest(ReviewRequest):
    pages: list[int]
    dpi: float = Field(default=150, ge=1, le=1200)
    image_format: Literal["jpeg", "png"] = "jpeg"
    quality: int = Field(default=82, ge=40, le=95)
    trim: bool = False


class ReviewCropItem(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(max_length=64)
    page: int = Field(ge=1)
    bbox: list[float] = Field(min_length=4, max_length=4)
    dpi: float | None = Field(default=None, ge=1, le=1200)
    outline: list[float] | None = Field(default=None, min_length=4, max_length=4)


class ReviewCropRequest(ReviewRequest):
    crops: list[ReviewCropItem]
    dpi: float = Field(default=300, ge=1, le=1200)
    image_format: Literal["jpeg", "png"] = "jpeg"
    quality: int = Field(default=86, ge=40, le=95)


class ReviewWhiteoutRect(BaseModel):
    model_config = ConfigDict(extra="ignore")
    page: int = Field(ge=1)
    bbox: list[float] = Field(min_length=4, max_length=4)


class ReviewWhiteoutRequest(ReviewRequest):
    rects: list[ReviewWhiteoutRect]


# --------------------------------------------------------------------------- helpers


async def load_input(ref: FileRef | ConcordanceInput, field: str = "input") -> bytes:
    if ref.input_b64:
        return await asyncio.to_thread(transfer.decode_b64, ref.input_b64, f"{field}_b64")
    if ref.input_url:
        return await asyncio.to_thread(transfer.fetch, ref.input_url)
    raise bad_request(f"either {field}_b64 or {field}_url is required")


def deadline_at(seconds: float | None) -> float | None:
    """The caller's deadline as an epoch time, counted from the request's arrival."""
    return time.time() + seconds if seconds else None


async def run_job(request: Request, name: str, payload: dict, deadline: float | None = None) -> dict:
    runner = request.app.state.runner
    return await runner.run(name, payload, config.JOB_TIMEOUT_S, deadline)


async def deliver(data: bytes, fmt: str, put_url: str | None, prefix: str = "output") -> dict:
    meta = {f"{prefix}_size": len(data), f"{prefix}_sha256": transfer.sha256_hex(data), f"{prefix}_format": fmt}
    if put_url:
        status = await asyncio.to_thread(transfer.put, put_url, data, transfer.MIME.get(fmt, "application/octet-stream"))
        meta[f"{prefix}_put_status"] = status
    else:
        meta[f"{prefix}_b64"] = transfer.encode_b64(data)
    return meta


def envelope(result: dict, data: bytes | None = None) -> dict:
    body = {"engine_version": ENGINE_VERSION}
    if data is not None:
        body["input_sha256"] = transfer.sha256_hex(data)
        body["input_size"] = len(data)
    body.update(result)
    return body


# --------------------------------------------------------------------------- routes


@app.get("/healthz")
async def healthz(request: Request):
    runner = request.app.state.runner
    return {
        "status": "ok",
        "engine_version": ENGINE_VERSION,
        "workers": runner.size,
        "busy": runner.busy,
        "completed": runner.completed,
        "failed": runner.failed,
        "uptime_s": round(time.time() - request.app.state.started, 1),
        "soffice": shutil.which(config.SOFFICE_BIN) is not None,
        "qpdf": shutil.which(config.QPDF_BIN) is not None,
    }


@app.post("/v1/inspect", dependencies=[Depends(require_token)])
async def inspect(req: InspectRequest, request: Request):
    data = await load_input(req)
    result = await run_job(request, "inspect", {"data": data, "filename": req.filename, "preview": req.preview})
    thumb = result.pop("thumbnail_png", None)
    result["thumbnail_b64"] = transfer.encode_b64(thumb) if thumb else None
    return envelope(result, data)


@app.post("/v1/render", dependencies=[Depends(require_token)])
async def render(req: RenderRequest, request: Request):
    data = await load_input(req)
    result = await run_job(request, "render", {"data": data, "filename": req.filename, "pages": req.pages,
                                                 "dpi": req.dpi, "clip": req.clip})
    puts = req.page_put_urls or {}
    for page in result["pages"]:
        png = page.pop("png")
        url = puts.get(str(page["page"]))
        if url:
            page["put_status"] = await asyncio.to_thread(transfer.put, url, png, "image/png")
            page["size"] = len(png)
        else:
            page["png_b64"] = transfer.encode_b64(png)
    return envelope(result, data)


@app.post("/v1/convert", dependencies=[Depends(require_token)])
async def convert(req: ConvertRequest, request: Request):
    data = await load_input(req)
    result = await run_job(request, "convert", {"data": data, "filename": req.filename, "to": req.to,
                                                  "pdfua": req.pdfua, "pdfa": req.pdfa})
    out = result.pop("_output")
    result.update(await deliver(out, req.to, req.output_put_url))
    return envelope(result, data)


async def _load_assets(assets: dict[str, AssetRef] | None) -> dict[str, dict]:
    out = {}
    for key, ref in (assets or {}).items():
        if ref.b64:
            blob = await asyncio.to_thread(transfer.decode_b64, ref.b64, f"assets.{key}", 10 * 1024 * 1024)
        elif ref.url:
            blob = await asyncio.to_thread(transfer.fetch, ref.url, 10 * 1024 * 1024)
        else:
            continue
        out[key] = {"data": blob, "alt_he": ref.alt_he}
    return out


@app.post("/v1/match", dependencies=[Depends(require_token)])
async def match(req: MatchRequest, request: Request):
    deadline = deadline_at(req.deadline_seconds)
    data = await load_input(req)
    result = await run_job(request, "match", {"data": data, "filename": req.filename, "plan": req.plan,
                                                "assets": await _load_assets(req.assets)}, deadline)
    return envelope(result, data)


@app.post("/v1/apply", dependencies=[Depends(require_token)])
async def apply(req: ApplyRequest, request: Request):
    deadline = deadline_at(req.deadline_seconds)
    data = await load_input(req)
    result = await run_job(request, "apply", {
        "data": data, "filename": req.filename, "plan": req.plan, "decisions": req.decisions,
        "previews": req.previews and not req.dry_run, "assets": await _load_assets(req.assets),
    }, deadline)
    out = result.pop("_output", None)
    if req.dry_run:
        result["dry_run"] = True
        out = None
    if out is not None:
        result.update(await deliver(out, result.get("format", "pdf"), req.output_put_url))
    puts = req.preview_put_urls or {}
    for prev in result.get("previews", []):
        urls = puts.get(str(prev["page"]), {})
        for side in ("before", "after"):
            png = prev.pop(f"{side}_png", None)
            if png is None:
                continue
            if urls.get(side):
                prev[f"{side}_put_status"] = await asyncio.to_thread(transfer.put, urls[side], png, "image/png")
            elif len(png) <= config.INLINE_PREVIEW_MAX_BYTES:
                prev[f"{side}_b64"] = transfer.encode_b64(png)
            else:
                prev[f"{side}_omitted"] = "too_large"
    return envelope(result, data)


@app.post("/v1/locate", dependencies=[Depends(require_token)])
async def locate(req: LocateRequest, request: Request):
    """Page and rectangles of each phrase, for highlight boxes in the viewer."""
    if not req.phrases or len(req.phrases) > 20:
        raise bad_request("phrases must hold 1..20 phrases")
    data = await load_input(req)
    result = await run_job(request, "locate", {"data": data, "filename": req.filename, "phrases": req.phrases})
    return envelope(result, data)


FORECAST_MAX_INPUTS = 30


@app.post("/v1/forecast", dependencies=[Depends(require_token)])
async def forecast(req: ForecastRequest, request: Request):
    """Dry-run a plan on a sample of documents (up to 30): the grade each
    would get and why, without writing any output."""
    if not req.inputs or len(req.inputs) > FORECAST_MAX_INPUTS:
        raise bad_request(f"inputs must hold 1..{FORECAST_MAX_INPUTS} documents")
    deadline = deadline_at(req.deadline_seconds)
    plan_mod.parse(req.plan)  # a bad plan fails the whole request, once
    assets = await _load_assets(req.assets)

    async def one(item: ForecastInput) -> dict:
        t0 = time.time()
        try:
            data = await load_input(item)
            res = await run_job(request, "apply", {"data": data, "filename": item.filename, "plan": req.plan,
                                                    "decisions": req.decisions, "previews": False,
                                                    "assets": assets}, deadline)
        except EngineError as exc:
            return {"id": item.id, "grade": "error", "error": exc.to_dict(), "seconds": round(time.time() - t0, 2)}
        qa = res.get("qa") or {}
        return {"id": item.id, "format": res.get("format"), "grade": qa.get("grade"),
                "reason_codes": qa.get("reason_codes", []), "note_codes": qa.get("note_codes", []),
                "ops": len(res.get("ops") or []),
                "skipped_requested": sum(1 for s in res.get("skipped") or [] if s.get("requested")),
                "seconds": round(time.time() - t0, 2)}

    results = await asyncio.gather(*(one(item) for item in req.inputs))
    summary = {k: 0 for k in ("green", "yellow", "red", "unchanged", "error")}
    for r in results:
        summary[r["grade"] if r["grade"] in summary else "error"] += 1
    return envelope({"results": list(results), "summary": summary, "documents": len(results)})


@app.post("/v1/concordance", dependencies=[Depends(require_token)])
async def concordance(req: ConcordanceRequest, request: Request):
    if not req.inputs or len(req.inputs) > 1000:
        raise bad_request("inputs must hold 1..1000 documents")
    v2 = req.phrases is not None or req.variants_of is not None
    count = len(req.phrases or []) + sum(len(g if isinstance(g, list) else g.get("phrases") or [])
                                         for g in req.variants_of or []) if v2 else len(req.terms or [])
    if not count or count > 50:
        raise bad_request("phrases (or terms) must hold 1..50 phrases in all")
    docs = []
    for item in req.inputs:
        if item.text is not None:
            docs.append({"id": item.id, "text": item.text[:2_000_000], "page_offsets": item.page_offsets})
        else:
            docs.append({"id": item.id, "data": await load_input(item), "filename": item.filename})
    if v2:
        result = await run_job(request, "search", {"docs": docs, "phrases": req.phrases or [],
                                                     "variants_of": req.variants_of or [],
                                                     "max_contexts": req.max_contexts})
    else:
        result = await run_job(request, "concordance", {"docs": docs, "terms": req.terms,
                                                          "max_contexts": req.max_contexts})
    return envelope(result)


@app.post("/v1/generate", dependencies=[Depends(require_token)])
async def generate(req: GenerateRequest, request: Request):
    template = None
    if req.template_b64:
        template = await asyncio.to_thread(transfer.decode_b64, req.template_b64, "template_b64")
    elif req.template_url:
        template = await asyncio.to_thread(transfer.fetch, req.template_url)
    result = await run_job(request, "generate", {"spec": req.spec, "template": template, "insert_at": req.insert_at,
                                                   "assets": await _load_assets(req.assets),
                                                   "remove_blocks": req.remove_blocks,
                                                   "header_blocks": req.header_blocks,
                                                   "footer_blocks": req.footer_blocks,
                                                   "roles": req.roles})
    docx = result.pop("_docx", None)
    pdf = result.pop("_pdf", None)
    if docx is not None:
        result.update(await deliver(docx, "docx", req.output_docx_put_url, "docx"))
    if pdf is not None:
        result.update(await deliver(pdf, "pdf", req.output_pdf_put_url, "pdf"))
    for page in result.get("previews", []):
        png = page.pop("png", None)
        if png is not None:
            page["png_b64"] = transfer.encode_b64(png)
    return envelope(result)


@app.post("/v1/template/analyze", dependencies=[Depends(require_token)])
async def template_analyze(req: TemplateAnalyzeRequest, request: Request):
    """A customer's Word file (DOCX or DOC) as the template of new forms."""
    data = await load_input(req)
    result = await run_job(request, "template_analyze", {"data": data, "filename": req.filename,
                                                           "previews": req.previews})
    docx = result.pop("_docx", None)
    result["docx_b64"] = transfer.encode_b64(docx) if docx is not None else None
    for page in result.get("pages", []):
        png = page.pop("png", None)
        if png is not None:
            page["png_b64"] = transfer.encode_b64(png)
    return envelope(result, data)


@app.post("/v1/bands/analyze", dependencies=[Depends(require_token)])
async def bands_analyze(req: BandsAnalyzeRequest, request: Request):
    """A page of a PDF, Word file or image, and where its header and footer are."""
    data = await load_input(req)
    result = await run_job(request, "bands_analyze", {"data": data, "filename": req.filename, "page": req.page,
                                                        "dpi": req.dpi, "form_code": req.form_code, "title": req.title})
    image = result["image"]
    png = image.pop("png")
    if req.image_put_url:
        image["put_status"] = await asyncio.to_thread(transfer.put, req.image_put_url, png, "image/png")
        image["size"] = len(png)
    else:
        image["png_b64"] = transfer.encode_b64(png)
    return envelope(result, data)


@app.post("/v1/bands/crop", dependencies=[Depends(require_token)])
async def bands_crop(req: BandsCropRequest, request: Request):
    """The header and footer bands of a page as 300-DPI PNGs (for header_image / footer_image)."""
    data = await load_input(req)
    result = await run_job(request, "bands_crop", {
        "data": data, "filename": req.filename, "page": req.page,
        "header": req.header.model_dump() if req.header else None,
        "footer": req.footer.model_dump() if req.footer else None,
        "remove": req.remove, "form_code": req.form_code, "title": req.title,
    })
    for name, url in (("header", req.header_put_url), ("footer", req.footer_put_url)):
        band = result.get(name)
        if not band:
            continue
        png = band.pop("png")
        if url:
            band["put_status"] = await asyncio.to_thread(transfer.put, url, png, "image/png")
            band["size"] = len(png)
        else:
            band["png_b64"] = transfer.encode_b64(png)
    return envelope(result, data)


# --------------------------------------------------------------------------- proposal review


def _encode_images(items: list[dict], key: str = "image") -> None:
    for item in items:
        data = item.pop(key, None)
        if data is not None:
            item[f"{key}_b64"] = transfer.encode_b64(data)


@app.post("/v1/review/prepare", dependencies=[Depends(require_token)])
async def review_prepare(req: ReviewPrepareRequest, request: Request):
    """A proposal's pages for reading: sizes, thumbnails, drawings at `dpi`,
    and the text layer in logical order (a helper, never the truth)."""
    data = await load_input(req)
    result = await run_job(request, "review_prepare", {
        "data": data, "filename": req.filename, "dpi": req.dpi, "image_format": req.image_format,
        "quality": req.quality, "thumb_width": req.thumb_width, "render_pages": req.render_pages, "words": req.words,
        "trim": req.trim,
    }, _review_deadline(req))
    puts = req.thumb_put_urls or {}
    for page in result["pages"]:
        thumb = page.pop("thumb")
        png = thumb.pop("image")
        url = puts.get(str(page["page"]))
        if url:
            thumb["put_status"] = await asyncio.to_thread(transfer.put, url, png, "image/jpeg")
        else:
            thumb["image_b64"] = transfer.encode_b64(png)
        page["thumb"] = thumb
    _encode_images(result["renders"])
    return envelope(result, data)


@app.post("/v1/review/render", dependencies=[Depends(require_token)])
async def review_render(req: ReviewRenderRequest, request: Request):
    data = await load_input(req)
    result = await run_job(request, "review_render", {
        "data": data, "filename": req.filename, "pages": req.pages, "dpi": req.dpi,
        "image_format": req.image_format, "quality": req.quality, "trim": req.trim,
    }, _review_deadline(req))
    _encode_images(result["renders"])
    return envelope(result, data)


@app.post("/v1/review/crop", dependencies=[Depends(require_token)])
async def review_crop(req: ReviewCropRequest, request: Request):
    """Zoomed regions of pages, each optionally with the spot in question outlined."""
    data = await load_input(req)
    result = await run_job(request, "review_crop", {
        "data": data, "filename": req.filename, "crops": [c.model_dump() for c in req.crops], "dpi": req.dpi,
        "image_format": req.image_format, "quality": req.quality,
    }, _review_deadline(req))
    _encode_images(result["crops"])
    return envelope(result, data)


@app.post("/v1/review/whiteout", dependencies=[Depends(require_token)])
async def review_whiteout(req: ReviewWhiteoutRequest, request: Request):
    """Evaluation tooling: the PDF with white rectangles painted over regions."""
    data = await load_input(req)
    result = await run_job(request, "review_whiteout", {
        "data": data, "filename": req.filename, "rects": [r.model_dump() for r in req.rects],
    }, _review_deadline(req))
    out = result.pop("_output")
    result.update(await deliver(out, "pdf", None))
    return envelope(result, data)
