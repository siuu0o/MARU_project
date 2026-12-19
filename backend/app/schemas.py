from functools import lru_cache

from jsonschema import Draft202012Validator

from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, model_validator


@lru_cache(maxsize=None)
def _input_validator(model):
    return Draft202012Validator(model.model_json_schema())


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    @model_validator(mode="before")
    @classmethod
    def validate_json_types(cls, value):
        # JSON Schema types are the wire contract: e.g. "7" and true are not integers.
        # Pydantic's default coercion would otherwise accept both before range checks.
        if isinstance(value, dict) and next(_input_validator(cls).iter_errors(value), None) is not None:
            raise ValueError("요청 필드의 필수 여부·타입·범위가 계약과 다릅니다.")
        return value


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
    # Defaults keep these fields optional while explicit JSON null remains invalid,
    # matching the contract's optional-but-non-nullable properties.
    title: str = Field(default=None, max_length=120)
    description: str = Field(default=None, max_length=400)
    # Exhibition poster ADR: a ready poster asset of this exhibition, null removes the poster, omitted keeps it.
    posterAssetId: str | None = Field(default=None, min_length=1)


class VisibilityPatch(ContractModel):
    visibility: Literal["private", "public"]
    expectedVersion: int = Field(ge=1)


class FinalLayoutWrite(ContractModel):
    layoutId: str | None   # required; null clears the final layout (ADR-0017)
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
    wallId: str = Field(min_length=1, max_length=80)
    offsetM: float = Field(ge=0)
    widthM: float = Field(ge=0.6, le=3)
    heightM: float = Field(ge=1.8, le=3)
    role: Literal["entrance", "exit", "both"]


class GeometryWrite(ContractModel):
    expectedVersion: int = Field(ge=1)
    widthM: float = Field(ge=4, le=50)
    depthM: float = Field(ge=4, le=50)
    walls: list[WallInput] = Field(min_length=4)
    doors: list[DoorInput] = Field(min_length=1)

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


class LayoutRename(ContractModel):
    name: str = Field(min_length=1, max_length=40)


class WallPlacementDraft(ContractModel):
    mode: Literal["wall"]
    widthM: float = Field(ge=0.05, le=15)
    heightM: float = Field(ge=0.05, le=8)
    depthM: float = Field(ge=0.01, le=8)
    rotationDeg: float = Field(ge=-360, le=360)
    wallId: str = Field(min_length=1, max_length=80)
    offsetM: float = Field(ge=0)
    centerYM: float = Field(ge=0.05, le=6)
    side: Literal[-1, 1]


class FloorPlacementDraft(ContractModel):
    mode: Literal["floor"]
    widthM: float = Field(ge=0.05, le=15)
    heightM: float = Field(ge=0.05, le=8)
    depthM: float = Field(ge=0.01, le=8)
    rotationDeg: float = Field(ge=-360, le=360)
    xM: float = Field(ge=0)
    zM: float = Field(ge=0)


PlacementDraft = Annotated[
    Union[WallPlacementDraft, FloorPlacementDraft],
    Field(discriminator="mode"),
]


class PlacementWrite(ContractModel):
    expectedVersion: int = Field(ge=0)
    placement: PlacementDraft


class PlacementDelete(ContractModel):
    expectedVersion: int = Field(ge=1)


class InvitationCreate(ContractModel):
    role: Literal["edit", "view"]
    expiresInDays: int = Field(default=7, ge=1, le=7)


class InvitationAccept(ContractModel):
    inviteToken: str


class ArtworkPatch(ContractModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default=None, max_length=400)   # ADR-0009: omitted keeps, "" clears; null is rejected


class UploadInit(ContractModel):
    exhibitionId: str = Field(min_length=1, max_length=80)
    purpose: Literal["floorplan", "artwork", "poster"]
    filename: str = Field(min_length=1)
    mimeType: Literal["image/png", "image/jpeg", "image/webp", "model/gltf-binary", "video/mp4"]
    sizeBytes: int = Field(ge=1, le=30 * 1024 * 1024)


class ArtworkCreate(ContractModel):
    title: str = Field(min_length=1, max_length=120)
    kind: Literal["painting", "photo", "sculpture", "video"]
    assetId: str


class UploadComplete(ContractModel):
    sizeBytes: int = Field(ge=1)


class ImageBoundsPx(ContractModel):
    x: float = Field(ge=0)
    y: float = Field(ge=0)
    width: float = Field(gt=0)
    height: float = Field(gt=0)


class FloorplanAnalyze(ContractModel):
    assetId: str
    widthM: float = Field(ge=4, le=50)
    depthM: float = Field(ge=4, le=50)
    imageBoundsPx: ImageBoundsPx


class SimulationCompareRequest(ContractModel):
    exhibitionId: str = Field(min_length=1, max_length=80)
    layoutIds: list[Annotated[str, StringConstraints(min_length=1, max_length=80)]] = Field(min_length=2, max_length=2, json_schema_extra={"uniqueItems": True})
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
    artworkId: str = Field(default=None, min_length=1, max_length=80)


class VisitEvents(ContractModel):
    events: list[VisitEventInput] = Field(min_length=1, max_length=60)


class EmptyBody(ContractModel):
    pass


class ChatPost(ContractModel):
    body: str = Field(min_length=1, max_length=1000)


class ArtworkReview(ContractModel):
    decision: Literal["approved", "rejected"]
    note: str | None = Field(default=None, min_length=1, max_length=300)


class DirectionalLight(ContractModel):
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    intensity: float = Field(ge=0, le=5)
    xM: float = Field(ge=-20, le=20)
    yM: float = Field(ge=0.5, le=20)
    zM: float = Field(ge=-20, le=20)


class SpotLight(ContractModel):
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    intensity: float = Field(ge=0, le=3)


class LightingSettings(ContractModel):
    ambientIntensity: float = Field(ge=0, le=3)
    directional: DirectionalLight
    spot: SpotLight = Field(default=None)   # ADR-0014: optional; never stored or returned as null


class LightingWrite(ContractModel):
    expectedVersion: int = Field(ge=0)
    lighting: LightingSettings


class FinalRequestCreate(ContractModel):
    layoutId: str = Field(min_length=1, max_length=80)
    message: str = Field(default="", max_length=300)
    includeChat: bool = Field(default=False)
    chatSummaryId: str = Field(default=None, min_length=1, max_length=80)


class FinalRequestDecision(ContractModel):
    decision: Literal["approved", "rejected"]
    note: str = Field(default=None, min_length=1, max_length=300)
    expectedVersion: int = Field(ge=1)


class FinalReportRegenerate(ContractModel):
    includeChat: bool = Field(default=None)


class ChatSummaryCreate(ContractModel):
    """ADR-0015: the request body is an empty object."""
