import type { LiveWsEvent } from "../types/inventra";
import { getStoredToken } from "./httpClient";

export function connectInventraWebSocket(
  onEvent: (event: LiveWsEvent) => void,
  onStatusChange: (connected: boolean) => void
): () => void {
  let ws: WebSocket | null = null;
  let closedByCaller = false;
  let reconnectTimer: number | null = null;

  const connect = () => {
    const token = getStoredToken();
    if (!token) {
      onStatusChange(false);
      return;
    }
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${window.location.host}/ws/inventra/live?token=${encodeURIComponent(token)}`;
    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      onStatusChange(true);
    };

    ws.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data) as LiveWsEvent;
        if (parsed && parsed.type) {
          onEvent(parsed);
        }
      } catch {
        // Ignore malformed non-JSON messages
      }
    };

    ws.onclose = () => {
      onStatusChange(false);
      if (!closedByCaller) {
        reconnectTimer = window.setTimeout(connect, 2500);
      }
    };

    ws.onerror = () => {
      onStatusChange(false);
    };
  };

  connect();

  return () => {
    closedByCaller = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
    }
    if (ws && ws.readyState < WebSocket.CLOSING) {
      ws.close();
    }
  };
}

