import base64

from conftest import b64, fixture_bytes


def test_healthz(client):
    r = client.get("/healthz")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok" and body["engine_version"]


def test_inspect_t972(client):
    r = client.post("/v1/inspect", json={"input_b64": b64(fixture_bytes("t972.pdf")), "filename": "t972.pdf"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["engine_version"]
    assert body["format"] == "pdf" and body["page_count"] == 1
    assert body["page_size"] == "Letter" and body["tagged"] is True
    assert body["language"] == "he"
    assert body["form_code"] == "972" and body["version_label"] == "04.2026"
    assert body["title_guess"] == "בקשה להעלאה בדרגה"
    assert body["health"]["old_logo"] is True
    assert body["health"]["old_name"] == 1
    assert body["health"]["has_gender_note"] is True
    png = base64.b64decode(body["thumbnail_b64"])
    assert png.startswith(b"\x89PNG") and len(png) < 300 * 1024
    assert len(body["input_sha256"]) == 64


def test_inspect_t8003_bullzip(client):
    r = client.post("/v1/inspect", json={"input_b64": b64(fixture_bytes("t8003.pdf")), "filename": "t8003.pdf"})
    body = r.json()
    assert r.status_code == 200, r.text
    assert body["tagged"] is False and body["health"]["untagged"] is True
    assert body["page_size"] == "A4"
    assert body["form_code"] == "8003" and body["version_label"] == "12.2016"
    assert body["health"]["old_name"] == 7
    assert body["health"]["old_name_variants"]["במוסד לביטוח לאומי"] == 6
    assert body["health"]["outdated_year"] is True
    assert "הצהרה על קרבה משפחתית" in body["title_guess"]


def test_inspect_rejects_garbage(client):
    r = client.post("/v1/inspect", json={"input_b64": b64(b"hello world"), "filename": "x.txt"})
    assert r.status_code == 415
    assert r.json()["error"]["code"] == "unsupported_format"


def test_inspect_rejects_bad_base64(client):
    r = client.post("/v1/inspect", json={"input_b64": "***", "filename": "x.pdf"})
    assert r.status_code in (400, 415)


def test_inspect_requires_input(client):
    r = client.post("/v1/inspect", json={"filename": "x.pdf"})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "bad_request"


def test_url_scheme_is_restricted(client):
    r = client.post("/v1/inspect", json={"input_url": "file:///etc/passwd", "filename": "x.pdf"})
    assert r.status_code == 400


def test_metadata_endpoint_is_blocked(client):
    r = client.post("/v1/inspect", json={"input_url": "http://169.254.169.254/latest/meta-data/", "filename": "x"})
    assert r.status_code == 400


def test_render_page(client):
    r = client.post("/v1/render", json={"input_b64": b64(fixture_bytes("T20.pdf")), "pages": [1, 3], "dpi": 72})
    assert r.status_code == 200, r.text
    pages = r.json()["pages"]
    assert [p["page"] for p in pages] == [1, 3]
    assert base64.b64decode(pages[0]["png_b64"]).startswith(b"\x89PNG")


def test_render_page_out_of_range(client):
    r = client.post("/v1/render", json={"input_b64": b64(fixture_bytes("t972.pdf")), "pages": [2]})
    assert r.status_code == 400


PLAN = {"rules": [
    {"id": "r1", "type": "rename_entity", "find": "המוסד לביטוח לאומי", "replace": "הביטוח הלאומי",
     "morphology": "he_definite_np",
     "ambiguous": [{"pattern": "המוסד", "morphology": "he_definite_np", "proposed_replace": "הביטוח הלאומי"}]},
    {"id": "r2", "type": "replace_logo", "asset": "studio_asset:new_logo"},
]}


def test_match_endpoint(client):
    r = client.post("/v1/match", json={"input_b64": b64(fixture_bytes("t8003.pdf")), "filename": "t8003.pdf",
                                       "plan": PLAN})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["engine_version"] and body["format"] == "pdf"
    kinds = {m["kind"] for m in body["matches"]}
    assert {"name", "ambiguous", "logo"} <= kinds
    first = body["matches"][0]
    assert {"occurrence_id", "rule_id", "variant", "replacement", "needs_decision", "page", "bbox", "context"} <= set(first)


def test_apply_endpoint_inline(client):
    r = client.post("/v1/apply", json={"input_b64": b64(fixture_bytes("t972.pdf")), "filename": "t972.pdf",
                                       "plan": PLAN, "decisions": {}})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["qa"]["grade"] == "green" and body["changed"] is True
    out = base64.b64decode(body["output_b64"])
    assert out.startswith(b"%PDF") and len(body["output_sha256"]) == 64 and body["output_format"] == "pdf"
    pv = body["previews"][0]
    assert base64.b64decode(pv["before_b64"]).startswith(b"\x89PNG")
    assert base64.b64decode(pv["after_b64"]).startswith(b"\x89PNG")
    assert pv["boxes"] and pv["width"] > 0 and pv["page_width_pt"] == 612.0
    assert all("op_id" in op and "page_width_pt" in op for op in body["ops"])


def test_apply_with_uploaded_asset(client):
    from app.pdf import logo

    r = client.post("/v1/apply", json={
        "input_b64": b64(fixture_bytes("t100.pdf")), "filename": "t100.pdf", "plan": PLAN, "previews": False,
        "assets": {"studio_asset:new_logo": {"b64": b64(logo.builtin_asset()), "alt_he": "סמל"}}})
    assert r.status_code == 200, r.text
    assert any(op["type"] == "replace_logo" for op in r.json()["ops"])


def test_apply_and_match_honour_the_callers_deadline(client):
    body = {"input_b64": b64(fixture_bytes("t972.pdf")), "filename": "t972.pdf", "plan": PLAN, "previews": False}
    for path in ("/v1/apply", "/v1/match"):
        r = client.post(path, json={**body, "deadline_seconds": 0.000001})  # already past when the job would start
        assert r.status_code == 504 and r.json()["error"]["code"] == "timeout", r.text
        assert client.post(path, json={**body, "deadline_seconds": 0}).status_code == 400
    r = client.post("/v1/apply", json={**body, "deadline_seconds": 120})
    assert r.status_code == 200 and r.json()["qa"]["grade"] == "green", r.text


def test_apply_bad_plan(client):
    r = client.post("/v1/apply", json={"input_b64": b64(fixture_bytes("t972.pdf")), "plan": {"rules": "x"}})
    assert r.status_code == 400 and r.json()["error"]["code"] == "bad_request"


def test_apply_docx(client):
    r = client.post("/v1/apply", json={"input_b64": b64(fixture_bytes("t8422.docx")), "filename": "t8422.docx",
                                       "plan": PLAN, "previews": False})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["format"] == "docx" and body["output_format"] == "docx" and body["qa"]["grade"] == "green"


def test_concordance_endpoint(client):
    r = client.post("/v1/concordance", json={
        "inputs": [{"id": "a", "text": "פנייה למוסד לביטוח לאומי"},
                   {"id": "b", "input_b64": b64(fixture_bytes("t8003.pdf")), "filename": "t8003.pdf"}],
        "terms": ["המוסד לביטוח לאומי"]})
    assert r.status_code == 200, r.text
    term = r.json()["terms"][0]
    assert term["docs"] == 2 and term["total"] >= 8


def test_generate_endpoint(client):
    from test_generate import SPEC

    r = client.post("/v1/generate", json={"spec": SPEC})
    assert r.status_code == 200, r.text
    body = r.json()
    docx = base64.b64decode(body["docx_b64"])
    assert docx.startswith(b"PK") and body["docx_size"] == len(docx)
    if body.get("pdf_b64"):
        assert base64.b64decode(body["pdf_b64"]).startswith(b"%PDF") and body["tagged"] is True
        assert base64.b64decode(body["previews"][0]["png_b64"]).startswith(b"\x89PNG")
    else:
        assert any("pdf_unavailable" in w for w in body["warnings"])
