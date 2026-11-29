"""AT-19 helper: snapshot before Lab stop, verify after restart and from a restored backup.

  snapshot  --db /var/lib/maru/maru.db --out /var/lib/maru/at19
            Consistent SQLite backup (backup API) + manifest of per-table row counts and content hashes.
  verify    --db /var/lib/maru/maru.db --manifest /var/lib/maru/at19/manifest-<ts>.json [--s3]
            1) live DB tables == manifest, 2) the backup file restored to a temp path == manifest and
            passes integrity_check at the expected Alembic head, 3) optionally HEAD every referenced
            S3 object with the instance role.

Prints a JSON summary only: counts, hashes, booleans. Never prints row content, tokens or URLs.
Domain tables are compared strictly; login sessions and edit locks legitimately change and are
reported as information only.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sqlite3
import sys
import tempfile
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

DOMAIN_TABLES = ["users", "exhibitions", "members", "invitations", "layouts", "walls", "doors", "assets",
                 "artworks", "placements", "simulation_runs", "simulation_results", "visit_sessions", "visit_events",
                 "alembic_version"]
INFO_TABLES = ["sessions", "edit_locks"]


def table_digest(conn: sqlite3.Connection, table: str) -> dict:
    cols = [r[1] for r in conn.execute(f'pragma table_info("{table}")')]
    rows = conn.execute(f'select * from "{table}"').fetchall()
    digest = hashlib.sha256()
    for row in sorted(json.dumps(list(r), default=str, ensure_ascii=False) for r in rows):
        digest.update(row.encode()); digest.update(b"\n")
    return {"rows": len(rows), "sha256": digest.hexdigest(), "columns": cols}


def describe(path: str) -> dict:
    conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    try:
        existing = {r[0] for r in conn.execute("select name from sqlite_master where type='table'")}
        return {"integrity": conn.execute("pragma integrity_check").fetchone()[0],
                "tables": {t: table_digest(conn, t) for t in DOMAIN_TABLES if t in existing},
                "info": {t: conn.execute(f'select count(*) from "{t}"').fetchone()[0] for t in INFO_TABLES if t in existing},
                "s3Keys": s3_keys(conn, existing)}
    finally:
        conn.close()


def s3_keys(conn: sqlite3.Connection, existing: set[str]) -> list[str]:
    keys = []
    if "assets" in existing:
        keys += [r[0] for r in conn.execute("select object_key from assets where status='ready'")]
    if "simulation_results" in existing:
        for heat, path in conn.execute("select heatmap_s3_key, path_s3_key from simulation_results"):
            keys += [k for k in (heat, path) if k]
    return sorted(set(keys))


def expected_head() -> str | None:
    try:
        from alembic.config import Config
        from alembic.script import ScriptDirectory
        backend = Path(__file__).resolve().parents[1]
        cfg = Config(str(backend / "alembic.ini")); cfg.set_main_option("script_location", str(backend / "migrations"))
        return ScriptDirectory.from_config(cfg).get_current_head()
    except Exception:
        return None


def compare(label: str, state: dict, manifest: dict) -> dict:
    mismatched = [t for t, d in manifest["tables"].items()
                  if state["tables"].get(t, {}).get("sha256") != d["sha256"]]
    return {"source": label, "integrity": state["integrity"], "domainTablesEqual": not mismatched,
            "mismatchedTables": {t: {"manifestRows": manifest["tables"][t]["rows"],
                                     "rows": state["tables"].get(t, {}).get("rows")} for t in mismatched},
            "info": state["info"]}


def snapshot(args) -> dict:
    out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup = out / f"maru-{stamp}.db"
    src = sqlite3.connect(args.db); dst = sqlite3.connect(backup)
    try:
        src.backup(dst)
        # Self-contained single-file backup: no -wal/-shm sidecars to lose when copying it.
        dst.execute("pragma journal_mode=delete")
    finally:
        dst.close(); src.close()
    os.chmod(backup, 0o600)
    state = describe(str(backup))
    manifest = {"createdAtUtc": stamp, "sourceDb": args.db, "backup": str(backup),
                "backupSha256": hashlib.sha256(backup.read_bytes()).hexdigest(),
                "integrity": state["integrity"], "tables": state["tables"], "info": state["info"],
                "s3KeyCount": len(state["s3Keys"]), "s3KeysSha256": hashlib.sha256("\n".join(state["s3Keys"]).encode()).hexdigest()}
    path = out / f"manifest-{stamp}.json"
    path.write_text(json.dumps(manifest, indent=1)); os.chmod(path, 0o600)
    return {"manifest": str(path), "backup": str(backup), "integrity": state["integrity"],
            "rows": {t: d["rows"] for t, d in state["tables"].items()}, "s3KeyCount": len(state["s3Keys"])}


def head_objects(keys: list[str]) -> dict:
    import boto3
    from botocore.exceptions import ClientError
    bucket = os.environ["MARU_S3_BUCKET"]
    s3 = boto3.client("s3", region_name=os.environ.get("AWS_REGION") or "us-east-1")
    missing, errors = 0, {}
    for key in keys:
        try:
            s3.head_object(Bucket=bucket, Key=key)
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "unknown")
            missing += 1; errors[code] = errors.get(code, 0) + 1
    return {"checked": len(keys), "missing": missing, "errorCodes": errors}


def verify(args) -> dict:
    manifest = json.loads(Path(args.manifest).read_text())
    report = {"manifestCreatedAtUtc": manifest["createdAtUtc"],
              "backupFileUnchanged": hashlib.sha256(Path(manifest["backup"]).read_bytes()).hexdigest() == manifest["backupSha256"]}
    live = describe(args.db)
    report["live"] = compare("live", live, manifest)
    with tempfile.TemporaryDirectory(prefix="maru-restore-") as tmp:
        restored = Path(tmp) / "restored.db"
        shutil.copyfile(manifest["backup"], restored)
        state = describe(str(restored))
        report["restored"] = compare("restoredBackup", state, manifest)
        head = expected_head()
        # Close explicitly: Windows cannot delete the temp directory while the file is open.
        with closing(sqlite3.connect(restored)) as conn:
            version_rows = conn.execute("select version_num from alembic_version").fetchall()
        report["restored"]["alembic"] = {"expectedHead": head, "atHead": [r[0] for r in version_rows] == [head] if head else None}
    if args.s3:
        report["s3"] = head_objects(live["s3Keys"])
    report["pass"] = (report["backupFileUnchanged"] and live["integrity"] == "ok" and report["live"]["domainTablesEqual"]
                      and report["restored"]["integrity"] == "ok" and report["restored"]["domainTablesEqual"]
                      and report["restored"]["alembic"]["atHead"] is not False
                      and (not args.s3 or report["s3"]["missing"] == 0))
    return report


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("snapshot"); s.add_argument("--db", required=True); s.add_argument("--out", required=True)
    v = sub.add_parser("verify"); v.add_argument("--db", required=True); v.add_argument("--manifest", required=True)
    v.add_argument("--s3", action="store_true")
    args = parser.parse_args(argv)
    result = snapshot(args) if args.cmd == "snapshot" else verify(args)
    print(json.dumps(result, ensure_ascii=False, indent=1))
    return 0 if args.cmd == "snapshot" or result["pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
