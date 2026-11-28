"""AT-19 tool: snapshot -> verify detects equality, drift and a tampered backup (local temp DBs only)."""
import json
import sqlite3
import sys
from pathlib import Path

from test_storage import alembic

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import verify_recovery  # noqa: E402


def seeded(tmp_path):
    db = tmp_path / "live.db"
    alembic(db, "upgrade", "head")
    with sqlite3.connect(db) as conn:
        conn.execute("INSERT INTO users(id,email,name,password_hash,created_at) VALUES ('u','r@example.com','O','x',CURRENT_TIMESTAMP)")
        conn.execute("INSERT INTO exhibitions(id,owner_id,title,description,visibility,width_m,depth_m,version,geometry_version,created_at) VALUES ('ex','u','T','','private',12,8,1,1,CURRENT_TIMESTAMP)")
        conn.execute("INSERT INTO layouts(id,exhibition_id,name,version,created_at) VALUES ('lay','ex','A',1,CURRENT_TIMESTAMP)")
        conn.execute("INSERT INTO assets(id,exhibition_id,object_key,filename,mime_type,size_bytes,purpose,status) VALUES ('as','ex','assets/a.png','a.png','image/png',32,'artwork','ready')")
        conn.commit()
    return db


def run(capsys, *argv):
    code = verify_recovery.main(list(argv))
    return code, json.loads(capsys.readouterr().out)


def test_snapshot_then_verify_passes_and_reports_no_content(tmp_path, capsys):
    db = seeded(tmp_path)
    code, snap = run(capsys, "snapshot", "--db", str(db), "--out", str(tmp_path / "at19"))
    assert code == 0 and snap["integrity"] == "ok" and snap["rows"]["exhibitions"] == 1 and snap["s3KeyCount"] == 1
    # A new login session after restart is information only, not a failure.
    with sqlite3.connect(db) as conn:
        conn.execute("INSERT INTO sessions(token_hash,user_id,expires_at,created_at,csrf_hash) VALUES ('h','u',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,'c')")
    code, report = run(capsys, "verify", "--db", str(db), "--manifest", snap["manifest"])
    assert code == 0 and report["pass"]
    assert report["live"]["domainTablesEqual"] and report["restored"]["domainTablesEqual"]
    assert report["restored"]["alembic"]["atHead"] is True
    text = json.dumps(report) + json.dumps(snap)
    assert "r@example.com" not in text and "assets/a.png" not in text


def test_verify_fails_on_domain_drift_and_tampered_backup(tmp_path, capsys):
    db = seeded(tmp_path)
    _, snap = run(capsys, "snapshot", "--db", str(db), "--out", str(tmp_path / "at19"))
    with sqlite3.connect(db) as conn:
        conn.execute("UPDATE layouts SET name='changed' WHERE id='lay'")
    code, report = run(capsys, "verify", "--db", str(db), "--manifest", snap["manifest"])
    assert code == 1 and not report["live"]["domainTablesEqual"] and "layouts" in report["live"]["mismatchedTables"]
    assert report["restored"]["domainTablesEqual"]
    with sqlite3.connect(snap["backup"]) as conn:
        conn.execute("DELETE FROM layouts")
    code, report = run(capsys, "verify", "--db", str(db), "--manifest", snap["manifest"])
    assert code == 1 and report["backupFileUnchanged"] is False and not report["restored"]["domainTablesEqual"]
