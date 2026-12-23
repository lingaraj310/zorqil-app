import type { LiveWsEvent } from "../types/inventra";
import { getStoredToken } from "./httpClient";

export function connectInventraWebSocket(
  onEvent: (event: LiveWsEvent) => void,
  onStatusChange: (connected: boolean) => void
): () => void {
  let ws: WebSocket | null = null;
  let closedByCaller = false;
  let reconnectTimer: number | null = null;
  let pingTimer: number | null = null;

  const clearTimers = () => {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pingTimer !== null) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
  };

  const connect = () => {
    if (closedByCaller) return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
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
      if (pingTimer !== null) window.clearInterval(pingTimer);
      pingTimer = window.setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send("ping");
          } catch {
            // Will reconnect on close
          }
        }
      }, 20000);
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
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      if (!closedByCaller) {
        reconnectTimer = window.setTimeout(connect, 1200);
      }
    };

    ws.onerror = () => {
      onStatusChange(false);
    };
  };

  const handleWake = () => {
    if (closedByCaller) return;
    if (document.visibilityState === "hidden") return;
    if (!ws || ws.readyState >= WebSocket.CLOSING) {
      clearTimers();
      connect();
    }
  };

  document.addEventListener("visibilitychange", handleWake);
  window.addEventListener("online", handleWake);
  connect();

  return () => {
    closedByCaller = true;
    document.removeEventListener("visibilitychange", handleWake);
    window.removeEventListener("online", handleWake);
    clearTimers();
    if (ws && ws.readyState < WebSocket.CLOSING) {
      ws.close();
    }
  };
}

