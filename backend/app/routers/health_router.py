from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from ..core.config import settings
from ..core.database import get_db
from ..core.ws_manager import ws_manager

router = APIRouter(prefix="/api/v1", tags=["Health"])


@router.get("/health")
def health_check(db: Session = Depends(get_db)):
    """Verify database connectivity, active WebSocket count, and runtime environment."""
    db.execute(text("SELECT 1"))
    return {
        "status": "ok",
        "service": "INVENTRA Backend",
        "env_mode": settings.ENV_MODE,
        "database_dialect": db.bind.dialect.name if db.bind else "unknown",
        "ws_clients": len(ws_manager.active_connections),
    }

