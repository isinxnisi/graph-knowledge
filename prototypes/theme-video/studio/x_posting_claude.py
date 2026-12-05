"""Draft with the existing Claude Code account and an isolated structured-output turn."""
import json
from pathlib import Path
import subprocess
import tempfile

from direct_runtime import author_catalog_command, claude_flags, linux_path
from x_posting_materials import SERVER, TOOL


def claude_result(events, material_access):
    allowed = {"StructuredOutput"}
    if material_access:
        allowed.add(f"mcp__{SERVER}__{TOOL}")
    for event in events:
        if event.get("type") != "assistant":
            continue
        for block in event.get("message", {}).get("content", []):
            if block.get("type") == "server_tool_use" or (block.get("type") == "tool_use" and block.get("name") not in allowed):
                raise RuntimeError("投稿案の生成で許可されていない道具が使われました。")
    result = next((event for event in reversed(events) if event.get("type") == "result"), {})
    if result.get("is_error"):
        raise RuntimeError("Claude Codeで生成できませんでした。接続状態と利用枠を確認してください。")
    output = result.get("structured_output")
    if not isinstance(output, dict):
        raise RuntimeError("Claude Codeから投稿案のJSONが返りませんでした。")
    usage = {key: value for key, value in (result.get("usage") or {}).items() if type(value) is int and value >= 0}
    return output, usage or None


def call_claude_writer(request, *, materials=None):
    from editor import _run, _save_json

    effort = request["effort"]
    with tempfile.TemporaryDirectory(prefix="plunode-x-claude-") as temporary:
        folder = Path(temporary)
        work_dir = linux_path(folder)
        command = [*author_catalog_command("claude-exec"), work_dir, *claude_flags(), "--setting-sources", "",
                   "--model", request["model"], "--effort", effort,
                   "--json-schema", json.dumps(request["outputSchema"])]
        if materials is not None:
            _save_json(folder / "theme-materials.json", materials)
            reader = linux_path(Path(__file__).with_name("x_posting_materials.py"))
            config = {"mcpServers": {SERVER: {"command": "/usr/bin/python3",
                       "args": ["-I", reader, work_dir + "/theme-materials.json", work_dir + "/material-reads.jsonl"]}}}
            _save_json(folder / "mcp.json", config)
            command += ["--mcp-config", work_dir + "/mcp.json", "--allowedTools", f"mcp__{SERVER}__{TOOL}"]
        try:
            process = _run(command, cwd=folder, input=request["prompt"],
                           timeout=1200 if effort in ("xhigh", "max", "ultra") else 420)
        except subprocess.TimeoutExpired as error:
            raise RuntimeError("Claude Codeの投稿案生成が制限時間を超えました。") from error
        if process.returncode:
            raise RuntimeError("Claude Codeで生成できませんでした。接続状態と利用枠を確認してください。")
        output, usage = claude_result([json.loads(line) for line in process.stdout.splitlines() if line.startswith("{")],
                                      materials is not None)
        if materials is not None:
            trace = folder / "material-reads.jsonl"
            output["materialReads"] = [json.loads(line) for line in trace.read_text(encoding="utf-8").splitlines()] if trace.is_file() else []
        return output, usage
