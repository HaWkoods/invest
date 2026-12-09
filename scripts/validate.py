"""Validate catalog, dependency graph, and note content. Requires jsonschema."""
import json
from pathlib import Path
from jsonschema import Draft202012Validator
root = Path(__file__).resolve().parents[1]
def load(path):
    return json.loads(path.read_text(encoding="utf-8"))
c = load(root / "docs/data/catalog.json")
Draft202012Validator(load(root / "schemas/catalog.schema.json")).validate(c)
nv = Draft202012Validator(load(root / "schemas/note.schema.json"))
notes = c["notes"]
ids = {n["id"]: n for n in notes}
assert len(ids) == len(notes), "duplicate IDs"
chapters = {ch["id"]: {s["id"] for s in ch["sections"]} for ch in c["chapters"]}
assert len(chapters) == len(c["chapters"]), "duplicate chapters"
for n in notes:
    assert n["id"][0] == n["type"], n["id"]
    assert n["section"] in chapters[n["chapter"]], n["id"]
    for target in n["prerequisites"] + [r["target"] for r in n["relations"]]:
        assert target in ids, (n["id"], target)
    path = root / "docs/data/notes" / (n["id"] + ".json")
    if n["status"] in {"draft", "reviewed", "published"}:
        d = load(path)
        nv.validate(d)
        assert d["id"] == n["id"]
        if n["status"] in {"reviewed", "published"}:
            assert all(s["heading"].strip() and s["text"].strip() for s in d["sections"])
    if n["status"] == "published":
        assert all(ids[p]["status"] == "published" for p in n["prerequisites"]), n["id"]
active, done = set(), set()
def visit(i):
    assert i not in active, ("cycle", i)
    if i in done: return
    active.add(i)
    for p in ids[i]["prerequisites"]: visit(p)
    active.remove(i)
    done.add(i)
for i in ids: visit(i)
for path in (root / "docs/data/notes").glob("*.json"):
    assert path.stem in ids, ("orphan", path)
print(f"OK: {len(notes)} notes, acyclic prerequisites, schema and note files")
