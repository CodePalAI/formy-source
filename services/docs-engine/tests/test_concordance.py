from app import concordance
from conftest import fixture_bytes


def test_concordance_by_text_and_by_file():
    docs = [
        {"id": "a", "text": "פנייה למוסד לביטוח לאומי\nואל המוסד לביטוח לאומי\n\nאם המוסד יפקיד"},
        {"id": "b", "data": fixture_bytes("t8003.pdf"), "filename": "t8003.pdf"},
    ]
    out = concordance.run(docs, ["המוסד לביטוח לאומי", "המוסד", "ביטוח לאומי"])
    name = out["terms"][0]
    assert name["term"] == "המוסד לביטוח לאומי" and name["morphology"] == "he_definite_np"
    variants = {v["variant"]: v for v in name["variants"]}
    assert variants["במוסד לביטוח לאומי"]["count"] == 6 and variants["במוסד לביטוח לאומי"]["docs"] == 1
    assert variants["למוסד לביטוח לאומי"]["count"] == 1
    assert variants["המוסד לביטוח לאומי"]["docs"] == 2
    ctx = variants["למוסד לביטוח לאומי"]["contexts"][0]
    assert ctx["doc_id"] == "a" and ctx["match"] == "למוסד לביטוח לאומי"
    bare = out["terms"][2]
    assert bare["morphology"] == "he_bare_np" and bare["total"] >= 1
