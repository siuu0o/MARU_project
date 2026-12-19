import logging
import json
import re
from copy import deepcopy
from pathlib import Path
from uuid import uuid4

import yaml
from fastapi import FastAPI, Request, Depends
from fastapi.exceptions import RequestValidationError
from fastapi.encoders import jsonable_encoder
from fastapi.openapi.utils import get_openapi
from fastapi.responses import JSONResponse
from fastapi import WebSocket
from starlette.exceptions import HTTPException as StarletteHTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api import auth, exhibitions, geometry_layout, assets_artworks, invitations, floorplans, simulations, visits, analysis_exports, chat, final_requests
from app.ws.hub import hub
from app.database import get_db
from app.logging_config import configure_logging

configure_logging("api")
app = FastAPI(title="MARU API", version="3.0.0")
app.include_router(auth.router)
app.include_router(exhibitions.router)
app.include_router(geometry_layout.router)
app.include_router(assets_artworks.router)
app.include_router(invitations.router)
app.include_router(floorplans.router)
app.include_router(simulations.router)
app.include_router(visits.router)
app.include_router(analysis_exports.router)
app.include_router(chat.router)
app.include_router(final_requests.router)


def _contract_document():
    contract_path = Path(__file__).resolve().parents[2] / "contracts" / "openapi.yaml"
    contract = yaml.safe_load(contract_path.read_text(encoding="utf-8"))
    domain = json.loads(contract_path.with_name("domain.schema.json").read_text())

    def resolve(value):
        if isinstance(value, list):
            return [resolve(item) for item in value]
        if not isinstance(value, dict):
            return value
        ref = value.get("$ref", "")
        if ref.startswith("./domain.schema.json#/$defs/") or ref.startswith("#/$defs/"):
            return resolve(domain["$defs"][ref.rsplit("/", 1)[1]])
        return {key: resolve(item) for key, item in value.items()}

    # Serve a self-contained OpenAPI document: /domain.schema.json is not a route.
    return resolve(contract)


def contract_openapi():
    """Keep FastAPI's live route inventory while publishing the shared operation contract."""
    if app.openapi_schema:
        return app.openapi_schema
    schema = get_openapi(title=app.title, version=app.version, routes=app.routes)
    contract = _contract_document()
    for path, path_item in contract["paths"].items():
        live_path = schema["paths"].get(path)
        if not live_path:
            continue
        for method, contract_operation in path_item.items():
            if method not in {"get", "post", "put", "patch", "delete"}:
                continue
            live_operation = live_path.get(method)
            if live_operation is None:
                continue
            for field in ("operationId", "tags", "summary", "description"):
                if field in contract_operation:
                    live_operation[field] = deepcopy(contract_operation[field])
            if "parameters" in contract_operation:
                live_operation["parameters"] = deepcopy(contract_operation["parameters"])
            live_operation["security"] = deepcopy(contract_operation.get("security", []))
            live_operation["responses"] = deepcopy(contract_operation.get("responses", {}))
    schema.setdefault("components", {}).setdefault("securitySchemes", {}).update(
        deepcopy(contract.get("components", {}).get("securitySchemes", {}))
    )
    schema["components"].setdefault("schemas", {}).setdefault(
        "ApiError", deepcopy(contract.get("components", {}).get("schemas", {}).get("ApiError", {}))
    )
    # S3 is an optional external service and may be unavailable after deployment.
    # Keep that real runtime failure visible without changing the shared contract.
    for path, method in (
        ("/api/assets/uploads", "post"),
        ("/api/assets/{assetId}/read-url", "get"),
        ("/api/exhibitions/{id}/floorplans/analyze", "post"),
    ):
        operation = schema["paths"].get(path, {}).get(method)
        if operation:
            operation["responses"]["503"] = {
                "description": "S3 저장소를 사용할 수 없습니다.",
                "content": {"application/json": {"schema": {"$ref": "#/components/schemas/ApiError"}}},
            }
    app.openapi_schema = schema
    return schema


app.openapi = contract_openapi


@app.websocket("/ws/exhibitions/{exhibition_id}")
async def exhibition_websocket(websocket: WebSocket, exhibition_id: str):
    await hub.connect(websocket, exhibition_id)


@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    provided_id = request.headers.get("X-Request-Id", "")
    request_id = provided_id if re.fullmatch(r"[A-Za-z0-9._-]{1,80}", provided_id) else str(uuid4())
    request.state.request_id = request_id
    try:
        response = await call_next(request)
    except Exception:
        logging.getLogger("maru.api").error("request_failed", extra={
            "service": "api", "event": "request_failed", "requestId": request_id,
            "errorCode": "INTERNAL_ERROR"})
        response = error_response(request, "INTERNAL_ERROR", "내부 오류가 발생했습니다.", 500)
    response.headers["X-Request-Id"] = request_id
    logging.getLogger("maru.api").info("request_complete", extra={
        "service": "api", "event": "request_complete", "requestId": request_id,
        "statusCode": response.status_code})
    return response


def error_response(request: Request, code: str, message: str, status: int, details=None, headers=None):
    body = {"error": {"code": code, "message": message, "details": details or {}}}
    body["requestId"] = getattr(request.state, "request_id", str(uuid4()))
    return JSONResponse(body, status_code=status, headers=headers)


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(request: Request, exc: StarletteHTTPException):
    detail = exc.detail
    if isinstance(detail, dict):
        return error_response(request, detail.get("code", "REQUEST_FAILED"), detail.get("message", "요청을 처리하지 못했습니다."), exc.status_code, detail.get("details"), exc.headers)
    return error_response(request, "REQUEST_FAILED", str(detail), exc.status_code, headers=exc.headers)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    return error_response(request, "INVALID_REQUEST", "요청 형식 또는 값이 올바르지 않습니다.", 422, {"validationErrors": jsonable_encoder(exc.errors(), custom_encoder={ValueError: str})})


@app.get("/api/healthz", tags=["Ops"])
def healthz(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok", "version": app.version}
