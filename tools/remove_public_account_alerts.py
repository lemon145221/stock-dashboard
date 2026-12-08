"""Remove legacy real-account alerts from public data, keeping market alerts."""

import json
import sys
from pathlib import Path


def clean(record):
    alerts = record.get("alerts")
    if not isinstance(alerts, list):
        return False
    public = [row for row in alerts if not str(row.get("title", "")).startswith("实盘·")]
    if len(public) == len(alerts):
        return False
    record["alerts"] = public
    return True


def clean_tree(data):
    latest = data / "latest.json"
    if latest.is_file():
        record = json.loads(latest.read_text(encoding="utf-8"))
        if clean(record):
            latest.write_text(json.dumps(record, ensure_ascii=False) + "\n", encoding="utf-8")
    runs = data / "history/runs.jsonl"
    if runs.is_file():
        lines = runs.read_text(encoding="utf-8").splitlines(keepends=True)
        changed = False
        for i, line in enumerate(lines):
            if line.strip():
                record = json.loads(line)
                if clean(record):
                    lines[i] = json.dumps(record, ensure_ascii=False) + "\n"
                    changed = True
        if changed:
            runs.write_text("".join(lines), encoding="utf-8")


if __name__ == "__main__":
    clean_tree(Path(sys.argv[1]))
