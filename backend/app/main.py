import logging
from uuid import uuid4

from fastapi import FastAPI, Request, Depends
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi import WebSocket
from starlette.exceptions import HTTPException as StarletteHTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api import auth, exhibitions, geometry_layout, assets_artworks, invitations, floorplans, simulations, visits, analysis_exports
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


@app.websocket("/ws/exhibitions/{exhibition_id}")
async def exhibition_websocket(websocket: WebSocket, exhibition_id: str):
    await hub.connect(websocket, exhibition_id)


@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    request_id = request.headers.get("X-Request-Id") or str(uuid4())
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


def error_response(request: Request, code: str, message: str, status: int, details=None):
    body = {"error": {"code": code, "message": message}}
    if details is not None:
        body["error"]["details"] = details
    body["requestId"] = getattr(request.state, "request_id", str(uuid4()))
    return JSONResponse(body, status_code=status)


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(request: Request, exc: StarletteHTTPException):
    detail = exc.detail
    if isinstance(detail, dict):
        return error_response(request, detail.get("code", "REQUEST_FAILED"), detail.get("message", "요청을 처리하지 못했습니다."), exc.status_code, detail.get("details"))
    return error_response(request, "REQUEST_FAILED", str(detail), exc.status_code)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    return error_response(request, "INVALID_REQUEST", "요청 형식 또는 값이 올바르지 않습니다.", 422, exc.errors())


@app.get("/api/healthz", tags=["Ops"])
def healthz(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok", "version": app.version}
