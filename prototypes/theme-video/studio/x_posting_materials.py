"""Expose fixed public theme records to a single X drafting run."""
import json
from pathlib import Path
import sys


SERVER = "x_materials"
TOOL = "read_records"
RESPONSE_LIMIT = 200_000


def reading_package(context):
    theme = context["theme"]
    content = theme["content"]
    entities = context["entityCatalog"]
    rows = {}
    entries = []
    for position, row in enumerate(context["records"], start=1):
        ident = f"R{position:02}"
        rows[ident] = row
        metadata = row["record"]["content"]
        subjects = [entities[index]["content"]["name"] for index in row.get("entities", [])
                    if entities[index]["content"].get("name")]
        times = [anchor.get("time", {}) for anchor in metadata.get("times", [])]
        entry = {"id": ident, "kind": metadata.get("kind")}
        if subjects:
            entry["subjects"] = list(dict.fromkeys(subjects))
        if metadata.get("relation"):
            entry["relation"] = metadata["relation"]
        if times:
            entry["times"] = times
        entries.append(entry)

    heading = {"title": content["title"], "revision": theme["revision"]}
    overview = {**heading, "records": entries}
    if content.get("description"):
        overview["description"] = content["description"]
    background = {**heading, **{key: content[key] for key in ("description", "stories", "timeline", "reading")
                                if key in content}}
    for key in ("presentation", "displayTranslations"):
        if key in context:
            background[key] = context[key]
    bundle = {"background": background, "records": rows,
              "sourceCatalog": context["sourceCatalog"], "entityCatalog": entities}
    return overview, bundle


def _read_records(bundle, arguments):
    if not isinstance(arguments, dict) or any(key not in ("ids", "background") for key in arguments):
        raise ValueError("記録IDか背景資料を指定してください。")
    records = bundle["records"]
    ids = arguments.get("ids", [])
    background = arguments.get("background", False)
    if (not isinstance(ids, list) or any(not isinstance(ident, str) or ident not in records for ident in ids)
            or len(set(ids)) != len(ids) or type(background) is not bool):
        raise ValueError("資料案内にある記録IDを指定してください。")
    # With no arguments the entire fixed bundle may be opened.
    if not arguments:
        ids, background = list(records), True
    if not ids and not background:
        raise ValueError("記録IDを指定するか、背景資料を開いてください。")
    selected = [records[ident] for ident in ids]
    data = {"records": [{**row, "id": ident} for ident, row in zip(ids, selected)]}
    for field, catalog in (("sources", "sourceCatalog"), ("entities", "entityCatalog")):
        indices = sorted({index for row in selected for index in row.get(field, [])})
        data[catalog] = {index: bundle[catalog][index] for index in indices}
    if background:
        data["background"] = bundle["background"]
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    if len(text) > RESPONSE_LIMIT:
        raise ValueError("一度に開く資料が多いため、読みたい記録IDをいくつか指定してください。")
    return ids, text


def _serve(bundle, trace):
    tool = {
        "name": TOOL,
        "description": ("同じ公開版から気になる記録を複数まとめて開けます。"
                        "background を true にするとStoryと年表も読めます。引数なしは全資料です。"),
        "inputSchema": {
            "type": "object", "additionalProperties": False,
            "properties": {
                "ids": {"type": "array", "items": {"type": "string"}, "uniqueItems": True},
                "background": {"type": "boolean"},
            },
        },
    }
    for line in sys.stdin:
        message = json.loads(line)
        if "id" not in message:
            continue
        reply = {"jsonrpc": "2.0", "id": message["id"]}
        method = message.get("method")
        params = message.get("params", {})
        if method == "initialize":
            reply["result"] = {"protocolVersion": params["protocolVersion"], "capabilities": {"tools": {}},
                               "serverInfo": {"name": SERVER, "version": "1"}}
        elif method == "ping":
            reply["result"] = {}
        elif method == "tools/list":
            reply["result"] = {"tools": [tool]}
        elif method == "tools/call" and params.get("name") == TOOL:
            try:
                ids, text = _read_records(bundle, params.get("arguments", {}))
                with trace.open("a", encoding="utf-8") as result:
                    result.write(json.dumps(ids) + "\n")
                reply["result"] = {"content": [{"type": "text", "text": text}]}
            except ValueError as error:
                reply["result"] = {"isError": True, "content": [{"type": "text", "text": str(error)}]}
        else:
            reply["error"] = {"code": -32601, "message": "Method not found"}
        print(json.dumps(reply, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    bundle_path, trace_path = map(Path, sys.argv[1:])
    _serve(json.loads(bundle_path.read_text(encoding="utf-8")), trace_path)
