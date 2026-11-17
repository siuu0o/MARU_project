from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, model_validator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RegisterBody(ContractModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)
    name: str = Field(min_length=1, max_length=60)


class LoginBody(ContractModel):
    email: EmailStr
    password: str


class ExhibitionCreate(ContractModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=400)
    widthM: float = Field(ge=4, le=50)
    depthM: float = Field(ge=4, le=50)


class ExhibitionPatch(ContractModel):
    expectedVersion: int = Field(ge=1)
    title: str | None = Field(default=None, max_length=120)
    description: str | None = Field(default=None, max_length=400)


class VisibilityPatch(ContractModel):
    visibility: Literal["private", "public"]
    expectedVersion: int = Field(ge=1)


class FinalLayoutWrite(ContractModel):
    layoutId: str
    expectedVersion: int = Field(ge=1)


class MemberRolePatch(ContractModel):
    role: Literal["edit", "view"]


class PointXZ(ContractModel):
    xM: float = Field(ge=0)
    zM: float = Field(ge=0)


class WallInput(ContractModel):
    id: str = Field(min_length=1, max_length=80)
    p1: PointXZ
    p2: PointXZ
    heightM: float = Field(ge=2, le=6)
    thicknessM: float = Field(ge=0.05, le=0.5)
    isBoundary: bool
    frontSign: Literal[-1, 1]


class DoorInput(ContractModel):
    id: str = Field(min_length=1, max_length=80)
    wallId: str
    offsetM: float = Field(ge=0)
    widthM: float = Field(gt=0)
    heightM: float = Field(gt=0)
    role: Literal["entrance", "exit", "both"]


class GeometryWrite(ContractModel):
    expectedVersion: int = Field(ge=1)
    widthM: float = Field(ge=4, le=50)
    depthM: float = Field(ge=4, le=50)
    walls: list[WallInput]
    doors: list[DoorInput]

    @model_validator(mode="after")
    def validate_door_refs(self):
        wall_ids = {wall.id for wall in self.walls}
        if len(wall_ids) != len(self.walls):
            raise ValueError("벽 ID가 중복되었습니다.")
        if any(door.wallId not in wall_ids for door in self.doors):
            raise ValueError("출입구가 존재하지 않는 벽을 참조합니다.")
        roles = {door.role for door in self.doors}
        if not (("entrance" in roles or "both" in roles) and ("exit" in roles or "both" in roles)):
            raise ValueError("전시장에는 입구와 출구가 필요합니다. both 출입구 하나로 겸할 수 있습니다.")
        return self


class LayoutCreate(ContractModel):
    name: str = Field(min_length=1, max_length=40)
    empty: Literal[True]


class LayoutDuplicate(ContractModel):
    name: str = Field(min_length=1, max_length=40)


class PlacementDraft(ContractModel):
    mode: Literal["wall", "floor"]
    widthM: float = Field(ge=0.05, le=15)
    heightM: float = Field(ge=0.05, le=8)
    depthM: float = Field(ge=0.01, le=8)
    rotationDeg: float = Field(ge=-360, le=360)
    wallId: str | None = None
    offsetM: float | None = Field(default=None, ge=0)
    centerYM: float | None = Field(default=None, ge=0.05, le=6)
    side: Literal[-1, 1] | None = None
    xM: float | None = Field(default=None, ge=0)
    zM: float | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def validate_mode_fields(self):
        if self.mode == "wall" and (not self.wallId or self.offsetM is None or self.centerYM is None or self.side is None):
            raise ValueError("wall 배치에는 wallId, offsetM, centerYM, side가 필요합니다.")
        if self.mode == "floor" and (self.xM is None or self.zM is None):
            raise ValueError("floor 배치에는 xM, zM가 필요합니다.")
        return self


class PlacementWrite(ContractModel):
    expectedVersion: int = Field(ge=0)
    placement: PlacementDraft


class PlacementDelete(ContractModel):
    expectedVersion: int = Field(ge=1)


class InvitationCreate(ContractModel):
    role: Literal["edit", "view"]
    expiresInDays: int = Field(ge=1, le=30)


class InvitationAccept(ContractModel):
    inviteToken: str = Field(min_length=20, max_length=256)


class UploadInit(ContractModel):
    exhibitionId: str
    purpose: Literal["floorplan", "artwork", "poster"]
    filename: str = Field(min_length=1, max_length=255)
    mimeType: str = Field(min_length=1, max_length=120)
    sizeBytes: int = Field(ge=1)


class ArtworkCreate(ContractModel):
    title: str = Field(min_length=1, max_length=120)
    kind: Literal["painting", "photo", "sculpture"]
    assetId: str


class UploadComplete(ContractModel):
    sizeBytes: int = Field(ge=1)


class ImageBoundsPx(ContractModel):
    x: float = Field(ge=0)
    y: float = Field(ge=0)
    width: float = Field(gt=0)
    height: float = Field(gt=0)


class FloorplanAnalyze(ContractModel):
    assetId: str = Field(min_length=1)
    widthM: float = Field(ge=4, le=50)
    depthM: float = Field(ge=4, le=50)
    imageBoundsPx: ImageBoundsPx


class SimulationCompareRequest(ContractModel):
    exhibitionId: str = Field(min_length=1, max_length=80)
    layoutIds: list[Annotated[str, StringConstraints(min_length=1, max_length=80)]] = Field(min_length=2, max_length=2)
    visitorCount: int = Field(ge=1, le=100)
    repetitions: int = Field(ge=1, le=10)
    minStaySec: float = Field(ge=0.1, le=3600)
    maxStaySec: float = Field(ge=0.1, le=3600)
    arrivalsPerHour: float = Field(ge=0.1, le=10000)
    seed: int = Field(ge=0, le=2147483647)
    cellSizeM: Literal[0.5, 1.0] = 0.5

    @model_validator(mode="after")
    def validate_comparison(self):
        if self.layoutIds[0] == self.layoutIds[1]:
            raise ValueError("서로 다른 두 시안을 지정해야 합니다.")
        if self.minStaySec > self.maxStaySec:
            raise ValueError("minStaySec는 maxStaySec 이하여야 합니다.")
        return self


class VisitConsent(ContractModel):
    accepted: Literal[True]
    version: str = Field(min_length=1)


class VisitStart(ContractModel):
    exhibitionId: str = Field(min_length=1, max_length=80)
    consent: VisitConsent


class VisitEventInput(ContractModel):
    tSec: float = Field(ge=0)
    xM: float = Field(ge=0)
    zM: float = Field(ge=0)
    type: Literal["position", "view_start", "view_end"]
    artworkId: str | None = Field(default=None, min_length=1, max_length=80)


class VisitEvents(ContractModel):
    events: list[VisitEventInput] = Field(min_length=1, max_length=60)
