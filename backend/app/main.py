import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .core.config import settings
from .core.database import Base, SessionLocal, engine, ensure_schema_compatibility
from .core.exceptions import InventraError, register_exception_handlers
from .core.logging_config import logger, trace_id_ctx
from .core.security import decode_access_token
from .core.ws_manager import ws_manager
from . import models  # noqa: F401
from .models.user import User
from .routers import (
    auth_router,
    encoding_router,
    hardware_rfid,
    health_router,
    inventory_router,
    orders_router,
    pos_router,
    reports_router,
    rfid_router,
    settings_router,
    sim_router,
)
from .services.seed_service import seed_database


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    added_cols = ensure_schema_compatibility(engine)
    if added_cols:
        logger.info(f"Applied startup schema compatibility columns: {', '.join(added_cols)}")
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    if settings.ENV_MODE.lower() == "production" and "change-in-production" in settings.JWT_SECRET:
        logger.warning("SECURITY WARNING: Default JWT_SECRET is active while ENV_MODE=production!")
    logger.info("INVENTRA FastAPI server initialized and database ready.")
    yield


app = FastAPI(
    title="INVENTRA RFID Retail Inventory API",
    version="1.0.0",
    lifespan=lifespan,
)

cors_origins = ["*"] if settings.ENV_MODE.lower() != "production" else settings.cors_origin_list
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=cors_origins != ["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def attach_trace_id(request: Request, call_next):
    trace_id = request.headers.get("X-Trace-Id") or uuid.uuid4().hex[:8]
    token = trace_id_ctx.set(trace_id)
    try:
        response = await call_next(request)
        response.headers["X-Trace-Id"] = trace_id
        return response
    finally:
        trace_id_ctx.reset(token)


register_exception_handlers(app)

app.include_router(health_router.router)
app.include_router(auth_router.router)
app.include_router(rfid_router.router)
app.include_router(encoding_router.router)
app.include_router(hardware_rfid.router)
app.include_router(hardware_rfid.router_v1)
app.include_router(hardware_rfid.device_router)
app.include_router(hardware_rfid.device_router_v1)
app.include_router(pos_router.router)
app.include_router(inventory_router.router)
app.include_router(orders_router.router)
app.include_router(reports_router.router)
app.include_router(settings_router.router)
app.include_router(sim_router.router)


@app.websocket("/ws/inventra/live")
async def websocket_live(websocket: WebSocket):
    token = websocket.query_params.get("token")
    if not token:
        auth_header = websocket.headers.get("authorization", "")
        if auth_header.lower().startswith("bearer "):
            token = auth_header[7:].strip()

    if not token:
        await websocket.close(code=4401)
        return

    try:
        payload = decode_access_token(token)
        db = SessionLocal()
        try:
            user = db.get(User, int(payload["sub"]))
            if not user or not user.is_active:
                await websocket.close(code=4401)
                return
        finally:
            db.close()
    except InventraError:
        await websocket.close(code=4401)
        return
    except Exception:
        await websocket.close(code=4401)
        return

    await ws_manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)


# Serve built React+Vite frontend (single-service deployment for Railway / production)
_FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if _FRONTEND_DIST.is_dir():
    _ASSETS_DIR = _FRONTEND_DIST / "assets"
    if _ASSETS_DIR.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_ASSETS_DIR)), name="frontend-assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        if full_path.startswith(("api/", "ws/", "docs", "redoc", "openapi.json")):
            raise HTTPException(status_code=404, detail="Not Found")
        candidate = (_FRONTEND_DIST / full_path).resolve()
        if full_path and candidate.is_file() and candidate.is_relative_to(_FRONTEND_DIST.resolve()):
            return FileResponse(str(candidate))
        return FileResponse(str(_FRONTEND_DIST / "index.html"))

