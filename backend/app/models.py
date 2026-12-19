from datetime import datetime, timezone
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow():
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(60))
    password_hash: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class UserSession(Base):
    __tablename__ = "sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    csrf_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Exhibition(Base):
    __tablename__ = "exhibitions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(String(400), default="")
    visibility: Mapped[str] = mapped_column(String(10), default="private")
    width_m: Mapped[float] = mapped_column(Float)
    depth_m: Mapped[float] = mapped_column(Float)
    version: Mapped[int] = mapped_column(Integer, default=1)
    geometry_version: Mapped[int] = mapped_column(Integer, default=1)
    final_layout_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    poster_asset_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Member(Base):
    __tablename__ = "members"
    __table_args__ = (UniqueConstraint("exhibition_id", "user_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    exhibition_id: Mapped[str] = mapped_column(ForeignKey("exhibitions.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(10))


class Layout(Base):
    __tablename__ = "layouts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    exhibition_id: Mapped[str] = mapped_column(ForeignKey("exhibitions.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Wall(Base):
    __tablename__ = "walls"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    exhibition_id: Mapped[str] = mapped_column(ForeignKey("exhibitions.id", ondelete="CASCADE"), index=True)
    x1_m: Mapped[float] = mapped_column(Float)
    z1_m: Mapped[float] = mapped_column(Float)
    x2_m: Mapped[float] = mapped_column(Float)
    z2_m: Mapped[float] = mapped_column(Float)
    height_m: Mapped[float] = mapped_column(Float, default=3.0)
    thickness_m: Mapped[float] = mapped_column(Float, default=0.1)
    is_boundary: Mapped[bool] = mapped_column(Boolean, default=False)
    front_sign: Mapped[int] = mapped_column(Integer, default=1)


class Door(Base):
    __tablename__ = "doors"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    exhibition_id: Mapped[str] = mapped_column(ForeignKey("exhibitions.id", ondelete="CASCADE"), index=True)
    wall_id: Mapped[str] = mapped_column(ForeignKey("walls.id", ondelete="CASCADE"), index=True)
    offset_m: Mapped[float] = mapped_column(Float)
    width_m: Mapped[float] = mapped_column(Float)
    height_m: Mapped[float] = mapped_column(Float)
    role: Mapped[str] = mapped_column(String(10))


class Asset(Base):
    __tablename__ = "assets"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    exhibition_id: Mapped[str] = mapped_column(ForeignKey("exhibitions.id", ondelete="CASCADE"), index=True)
    object_key: Mapped[str] = mapped_column(String(500), unique=True)
    filename: Mapped[str] = mapped_column(String(255))
    mime_type: Mapped[str] = mapped_column(String(120))
    size_bytes: Mapped[int] = mapped_column(Integer)
    purpose: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(20), default="pending")


class Artwork(Base):
    __tablename__ = "artworks"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    exhibition_id: Mapped[str] = mapped_column(ForeignKey("exhibitions.id", ondelete="CASCADE"), index=True)
    asset_id: Mapped[str] = mapped_column(ForeignKey("assets.id"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(20))
    # ADR-0009: optional artwork description (0..400), always serialized ("" when empty).
    description: Mapped[str] = mapped_column(String(400), default="", server_default="")
    # ADR-0006 review columns are kept for contract compatibility; ADR-0009 makes every upload approved.
    review_status: Mapped[str] = mapped_column(String(20), default="approved", server_default="approved")
    review_note: Mapped[str | None] = mapped_column(String(300), nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(String(36), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Placement(Base):
    __tablename__ = "placements"
    __table_args__ = (UniqueConstraint("layout_id", "artwork_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    layout_id: Mapped[str] = mapped_column(ForeignKey("layouts.id", ondelete="CASCADE"), index=True)
    artwork_id: Mapped[str] = mapped_column(ForeignKey("artworks.id", ondelete="CASCADE"), index=True)
    mode: Mapped[str] = mapped_column(String(10))
    wall_id: Mapped[str | None] = mapped_column(ForeignKey("walls.id"), nullable=True)
    offset_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    center_y_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    side: Mapped[int | None] = mapped_column(Integer, nullable=True)
    x_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    z_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    width_m: Mapped[float] = mapped_column(Float)
    height_m: Mapped[float] = mapped_column(Float)
    depth_m: Mapped[float] = mapped_column(Float)
    rotation_deg: Mapped[float] = mapped_column(Float)
    version: Mapped[int] = mapped_column(Integer, default=1)


class Invitation(Base):
    __tablename__ = "invitations"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    exhibition_id: Mapped[str] = mapped_column(ForeignKey("exhibitions.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    role: Mapped[str] = mapped_column(String(10))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class EditLock(Base):
    __tablename__ = "edit_locks"
    __table_args__ = (UniqueConstraint("layout_id", "artwork_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    layout_id: Mapped[str] = mapped_column(ForeignKey("layouts.id", ondelete="CASCADE"), index=True)
    artwork_id: Mapped[str] = mapped_column(ForeignKey("artworks.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class SimulationRun(Base):
    __tablename__ = "simulation_runs"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    exhibition_id: Mapped[str] = mapped_column(ForeignKey("exhibitions.id", ondelete="CASCADE"), index=True)
    requested_by: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    input_snapshot_json: Mapped[str] = mapped_column(Text)
    params_json: Mapped[str] = mapped_column(Text)
    engine_version: Mapped[str] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(16), default="queued", index=True)
    progress: Mapped[float] = mapped_column(Float, default=0)
    error_code: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class SimulationResult(Base):
    __tablename__ = "simulation_results"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    run_id: Mapped[str] = mapped_column(ForeignKey("simulation_runs.id", ondelete="CASCADE"), index=True)
    layout_id: Mapped[str] = mapped_column(ForeignKey("layouts.id", ondelete="CASCADE"), index=True)
    metrics_json: Mapped[str] = mapped_column(Text)
    heatmap_json: Mapped[str] = mapped_column(Text)
    path_json: Mapped[str] = mapped_column(Text)
    heatmap_s3_key: Mapped[str | None] = mapped_column(String(500), nullable=True)
    path_s3_key: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # ADR-0007 replay: metadata always; body in S3 (key) or, without S3, inline JSON.
    replay_meta_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    replay_s3_key: Mapped[str | None] = mapped_column(String(500), nullable=True)
    replay_json: Mapped[str | None] = mapped_column(Text, nullable=True)


class VisitSession(Base):
    __tablename__ = "visit_sessions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    exhibition_id: Mapped[str] = mapped_column(ForeignKey("exhibitions.id", ondelete="CASCADE"), index=True)
    layout_id: Mapped[str] = mapped_column(ForeignKey("layouts.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    consent_version: Mapped[str] = mapped_column(String(80))
    consented_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class VisitEvent(Base):
    __tablename__ = "visit_events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    session_id: Mapped[str] = mapped_column(ForeignKey("visit_sessions.id", ondelete="CASCADE"), index=True)
    t_sec: Mapped[float] = mapped_column(Float)
    x_m: Mapped[float] = mapped_column(Float)
    z_m: Mapped[float] = mapped_column(Float)
    event_type: Mapped[str] = mapped_column(String(20))
    artwork_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class ChatMessage(Base):
    """ADR-0006 exhibition chat. seq is the global cursor for reconnect catch-up."""
    __tablename__ = "chat_messages"
    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String(36), unique=True)
    exhibition_id: Mapped[str] = mapped_column(ForeignKey("exhibitions.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    body: Mapped[str] = mapped_column(String(1000))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class LayoutLighting(Base):
    """ADR-0006 per-layout lighting (same fields as the A preview)."""
    __tablename__ = "layout_lighting"
    layout_id: Mapped[str] = mapped_column(ForeignKey("layouts.id", ondelete="CASCADE"), primary_key=True)
    settings_json: Mapped[str] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, default=1)


class FinalLayoutRequest(Base):
    """ADR-0010 final-layout approval request. layout_id has no FK: history outlives a deleted layout."""
    __tablename__ = "final_layout_requests"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    exhibition_id: Mapped[str] = mapped_column(ForeignKey("exhibitions.id", ondelete="CASCADE"), index=True)
    layout_id: Mapped[str] = mapped_column(String(36), index=True)
    layout_name: Mapped[str] = mapped_column(String(80))
    layout_version: Mapped[int] = mapped_column(Integer)
    requested_by: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    message: Mapped[str] = mapped_column(String(300), default="")
    status: Mapped[str] = mapped_column(String(12), default="pending", index=True)
    decision_note: Mapped[str | None] = mapped_column(String(300), nullable=True)
    decided_by: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class FinalRequestReport(Base):
    """ADR-0011 summary report of one request; the worker fills it (status queued -> running -> ready)."""
    __tablename__ = "final_request_reports"
    request_id: Mapped[str] = mapped_column(ForeignKey("final_layout_requests.id", ondelete="CASCADE"), primary_key=True)
    status: Mapped[str] = mapped_column(String(10), default="queued", index=True)
    source: Mapped[str | None] = mapped_column(String(4), nullable=True)
    summary: Mapped[str] = mapped_column(Text, default="")
    highlights_json: Mapped[str] = mapped_column(Text, default="[]")
    concerns_json: Mapped[str] = mapped_column(Text, default="[]")
    facts_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    include_chat: Mapped[bool] = mapped_column(Boolean, default=False)
    # ADR-0015: a ready chat summary used instead of the raw chat (wins over include_chat).
    chat_summary_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    regenerations: Mapped[int] = mapped_column(Integer, default=0)
    queued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    generated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ChatSummary(Base):
    """ADR-0015 summary of an exhibition's chat; the worker fills it (status queued -> running -> ready)."""
    __tablename__ = "chat_summaries"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    exhibition_id: Mapped[str] = mapped_column(ForeignKey("exhibitions.id", ondelete="CASCADE"), index=True)
    requested_by: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    status: Mapped[str] = mapped_column(String(10), default="queued", index=True)
    source: Mapped[str | None] = mapped_column(String(4), nullable=True)
    summary: Mapped[str] = mapped_column(Text, default="")
    highlights_json: Mapped[str] = mapped_column(Text, default="[]")
    concerns_json: Mapped[str] = mapped_column(Text, default="[]")
    message_count: Mapped[int] = mapped_column(Integer, default=0)
    participant_count: Mapped[int] = mapped_column(Integer, default=0)
    up_to_seq: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    generated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
