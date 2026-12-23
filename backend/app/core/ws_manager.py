import asyncio
import json
from datetime import datetime, timezone
from fastapi import WebSocket


class WebSocketManager:
    """Manages active /ws/inventra/live connections and broadcasts typed JSON events."""

    def __init__(self) -> None:
        self.active_connections: set[WebSocket] = set()

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active_connections.add(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        self.active_connections.discard(websocket)

    async def _send_with_timeout(self, conn: WebSocket, message: str) -> WebSocket | None:
        try:
            await asyncio.wait_for(conn.send_text(message), timeout=1.5)
            return None
        except Exception:
            return conn

    async def broadcast(self, event_type: str, payload: dict) -> None:
        if not self.active_connections:
            return
        message = json.dumps(
            {
                "type": event_type,
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "payload": payload,
            },
            default=str,
        )
        results = await asyncio.gather(
            *(self._send_with_timeout(conn, message) for conn in list(self.active_connections)),
            return_exceptions=False,
        )
        for dead_conn in results:
            if dead_conn is not None:
                self.disconnect(dead_conn)


ws_manager = WebSocketManager()

