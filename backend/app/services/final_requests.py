"""ADR-0010 final-layout approval requests: serialization and closing of pending requests."""
import json
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import FinalLayoutRequest, FinalRequestReport, User


def iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    value = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    return value.isoformat().replace("+00:00", "Z")


def report_dto(report: FinalRequestReport | None) -> dict:
    if report is None:   # a request always gets a report row; this only covers a row lost by hand
        return {"status": "failed", "source": None, "summary": "", "highlights": [], "concerns": [],
                "facts": None, "includedChat": False, "generatedAt": None}
    facts = json.loads(report.facts_json) if report.facts_json else None
    ready = report.status == "ready" and facts is not None
    return {"status": report.status, "source": report.source, "summary": report.summary,
            "highlights": json.loads(report.highlights_json), "concerns": json.loads(report.concerns_json),
            "facts": facts,
            # Once ready this says whether chat really left the server, not what was asked for.
            "includedChat": facts["chat"] is not None if ready else bool(report.include_chat or report.chat_summary_id),
            "generatedAt": iso(report.generated_at)}


def _person(db: Session, user_id: str | None) -> dict | None:
    if not user_id:
        return None
    return {"userId": user_id, "name": db.scalar(select(User.name).where(User.id == user_id)) or ""}


def request_dto(db: Session, row: FinalLayoutRequest) -> dict:
    return {"id": row.id, "exhibitionId": row.exhibition_id, "layoutId": row.layout_id,
            "layoutName": row.layout_name, "layoutVersion": row.layout_version,
            "requestedBy": _person(db, row.requested_by), "message": row.message, "status": row.status,
            "decisionNote": row.decision_note, "decidedBy": _person(db, row.decided_by),
            "createdAt": iso(row.created_at), "decidedAt": iso(row.decided_at),
            "report": report_dto(db.get(FinalRequestReport, row.id))}


def supersede_pending(db: Session, exhibition_id: str, layout_id: str | None = None,
                      except_id: str | None = None) -> list[FinalLayoutRequest]:
    """Mark pending requests superseded (all of the exhibition, or one layout's). Caller commits."""
    query = select(FinalLayoutRequest).where(FinalLayoutRequest.exhibition_id == exhibition_id,
                                             FinalLayoutRequest.status == "pending")
    if layout_id:
        query = query.where(FinalLayoutRequest.layout_id == layout_id)
    rows = [row for row in db.scalars(query).all() if row.id != except_id]
    now = datetime.now(timezone.utc)
    for row in rows:
        row.status, row.decided_at = "superseded", now
    return rows


async def broadcast_changed(db: Session, rows: list[FinalLayoutRequest]) -> None:
    """Call after commit: WS finalRequest.changed for every changed request."""
    from app.ws.hub import hub
    for row in rows:
        await hub.broadcast(row.exhibition_id, "finalRequest.changed", {"request": request_dto(db, row)})
