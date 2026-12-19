"""Single-process SQLite queue worker (simulations, then ADR-0015 chat summaries, then ADR-0011 reports): python -m app.simulation.worker."""
import json
import logging
import time
from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import select, update

from app.api.assets_artworks import _s3
from app.config import get_settings
from app.database import SessionLocal
from app.logging_config import configure_logging
from app.models import SimulationResult, SimulationRun
from app.simulation.engine import run_comparison
from app.services.final_report import claim_report, execute_report, requeue_interrupted
from app.services import chat_summary

log = logging.getLogger("maru.worker")
REPLAY_WARN_BYTES = 3 * 1024 * 1024   # ADR-0007 size budget per layout replay


def _claim(db):
    run = db.scalar(select(SimulationRun).where(SimulationRun.status == "queued").order_by(SimulationRun.created_at).with_for_update().limit(1))
    if not run:
        return None
    changed = db.execute(update(SimulationRun).where(SimulationRun.id == run.id, SimulationRun.status == "queued")
                         .values(status="running", progress=0).execution_options(synchronize_session=False))
    db.commit()
    return run.id if changed.rowcount == 1 else None


def _cleanup_objects(run_id: str, keys: list[str] | None = None) -> None:
    """Best effort: remove this run's S3 artifacts after a failure. Never raises; logs codes only.

    keys=None removes everything under simulations/{run_id}/ (used for interrupted runs whose
    uploaded keys were not tracked by a live process).
    """
    settings = get_settings()
    if not settings.s3_bucket or keys == []:
        return
    try:
        s3 = _s3()
        if keys is None:
            listed = s3.list_objects_v2(Bucket=settings.s3_bucket, Prefix=f"simulations/{run_id}/")
            keys = [item["Key"] for item in listed.get("Contents", [])]
        for key in keys:
            s3.delete_object(Bucket=settings.s3_bucket, Key=key)
        if keys:
            log.info("simulation_artifacts_cleaned", extra={"service": "worker", "event": "simulation_artifacts_cleaned",
                                                            "runId": run_id})
    except Exception as exc:  # cleanup must not mask the original failure handling
        code = getattr(exc, "response", {}).get("Error", {}).get("Code", type(exc).__name__)
        log.warning("simulation_artifact_cleanup_failed", extra={"service": "worker",
                    "event": "simulation_artifact_cleanup_failed", "runId": run_id, "errorCode": code})


def _save_artifacts(run_id: str, result: dict) -> None:
    settings = get_settings()
    db = SessionLocal()
    uploaded: list[str] = []
    try:
        run = db.get(SimulationRun, run_id)
        if not run:
            # ADR-0016: the exhibition was deleted while this run was computing; nothing is stored or uploaded.
            log.info("simulation_skipped_deleted", extra={"service": "worker", "event": "simulation_skipped_deleted", "runId": run_id})
            return
        for layout_id, value in result.items():
            heat_json = json.dumps(value["heatmap"], separators=(",", ":"), sort_keys=True)
            path_json = json.dumps(value["paths"], separators=(",", ":"), sort_keys=True)
            heat_key = path_key = replay_key = replay_body = replay_meta = None
            if value.get("replay"):
                replay = value["replay"]
                replay_body = json.dumps(replay, separators=(",", ":"), sort_keys=True)
                replay_meta = json.dumps({k: replay[k] for k in ("tickSec", "repetition", "agentCount", "durationSec")},
                                         separators=(",", ":"), sort_keys=True)
                if len(replay_body) > REPLAY_WARN_BYTES:
                    log.warning("simulation_replay_large", extra={"service": "worker", "event": "simulation_replay_large",
                                "runId": run_id, "errorCode": "REPLAY_OVER_3MB", "sizeBytes": len(replay_body)})
            if settings.s3_bucket:
                s3 = _s3()
                base = f"simulations/{run_id}/{layout_id}"
                heat_key, path_key = f"{base}/heatmap.json", f"{base}/paths.json"
                s3.put_object(Bucket=settings.s3_bucket, Key=heat_key, Body=heat_json.encode(), ContentType="application/json")
                uploaded.append(heat_key)
                s3.put_object(Bucket=settings.s3_bucket, Key=path_key, Body=path_json.encode(), ContentType="application/json")
                uploaded.append(path_key)
                if replay_body is not None:
                    replay_key = f"{base}/replay.json"
                    s3.put_object(Bucket=settings.s3_bucket, Key=replay_key, Body=replay_body.encode(), ContentType="application/json")
                    uploaded.append(replay_key)
                    replay_body = None   # stored in S3; keep the DB row small
            db.add(SimulationResult(id=str(uuid4()), run_id=run_id, layout_id=layout_id,
                                    metrics_json=json.dumps(value["metrics"], separators=(",", ":"), sort_keys=True),
                                    heatmap_json=heat_json, path_json=path_json,
                                    heatmap_s3_key=heat_key, path_s3_key=path_key,
                                    replay_meta_json=replay_meta, replay_s3_key=replay_key, replay_json=replay_body))
        run.status, run.progress, run.finished_at = "completed", 1.0, datetime.now(timezone.utc)
        db.commit()
    except Exception:
        db.rollback()
        # DB results roll back; also remove the objects this attempt already uploaded.
        _cleanup_objects(run_id, uploaded)
        raise
    finally:
        db.close()


def execute_run(run_id: str) -> None:
    db = SessionLocal()
    try:
        run = db.get(SimulationRun, run_id)
        if not run:
            return   # ADR-0016: deleted with its exhibition right after it was claimed
        snapshot, params = json.loads(run.input_snapshot_json), json.loads(run.params_json)
    finally:
        db.close()

    last_progress_commit = float("-inf")

    def progress(_layout_id: str, done: int, total: int):
        nonlocal last_progress_commit
        stamp = time.monotonic()
        if done < total and stamp - last_progress_commit < 2.0:
            return
        last_progress_commit = stamp
        session = SessionLocal()
        try:
            row = session.get(SimulationRun, run_id)
            if row and row.status == "running":
                row.progress = min(0.99, done / max(1, total))
                session.commit()
        finally:
            session.close()

    try:
        results = run_comparison(snapshot, params, progress, record_replay=True)
        _save_artifacts(run_id, results)
    except Exception:
        log.error("simulation_failed", extra={"service": "worker", "event": "simulation_failed",
                                               "runId": run_id, "errorCode": "SIMULATION_FAILED"})
        session = SessionLocal()
        try:
            row = session.get(SimulationRun, run_id)
            if row:
                row.status, row.error_code, row.finished_at = "failed", "SIMULATION_FAILED", datetime.now(timezone.utc)
                session.commit()
        finally:
            session.close()


def recover_interrupted(db=None):
    own = db is None
    db = db or SessionLocal()
    try:
        interrupted = list(db.scalars(select(SimulationRun.id).where(SimulationRun.status == "running")))
        db.execute(update(SimulationRun).where(SimulationRun.status == "running")
                   .values(status="failed", error_code="WORKER_INTERRUPTED", finished_at=datetime.now(timezone.utc)))
        db.commit()
        requeue_interrupted(db)
        chat_summary.requeue_interrupted(db)
    finally:
        if own:
            db.close()
    for run_id in interrupted:
        _cleanup_objects(run_id)


def run_forever(poll_seconds: float = 1.0):
    configure_logging("worker")
    recover_interrupted()
    while True:
        db = SessionLocal()
        try:
            run_id = _claim(db)
            # A chat summary goes before reports: a request made from it waits for it.
            summary_id = None if run_id else chat_summary.claim_summary(db)
            report_id = None if run_id or summary_id else claim_report(db)
        finally:
            db.close()
        if run_id:
            execute_run(run_id)
        elif summary_id:
            chat_summary.execute_summary(summary_id)
        elif report_id:
            execute_report(report_id)
        else:
            time.sleep(poll_seconds)


if __name__ == "__main__":
    run_forever()
