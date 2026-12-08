import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { connectInventraWebSocket } from "../api/wsClient";
import type { LiveWsEvent } from "../types/inventra";

interface LiveStreamContextValue {
  wsConnected: boolean;
  lastEvent: LiveWsEvent | null;
  recentEvents: LiveWsEvent[];
  eventTick: number;
  subscribe: (fn: (ev: LiveWsEvent) => void) => () => void;
}

const LiveStreamContext = createContext<LiveStreamContextValue | undefined>(undefined);

export const LiveStreamProvider: React.FC<{
  enabled: boolean;
  children: React.ReactNode;
}> = ({ enabled, children }) => {
  const [wsConnected, setWsConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<LiveWsEvent | null>(null);
  const [recentEvents, setRecentEvents] = useState<LiveWsEvent[]>([]);
  const [eventTick, setEventTick] = useState(0);
  const listenersRef = useRef<Set<(ev: LiveWsEvent) => void>>(new Set());

  useEffect(() => {
    if (!enabled) {
      setWsConnected(false);
      return;
    }
    let debounceTimer: number | null = null;
    const disconnect = connectInventraWebSocket(
      (ev) => {
        setLastEvent(ev);
        setRecentEvents((prev) => [ev, ...prev].slice(0, 30));
        listenersRef.current.forEach((cb) => cb(ev));
        if (debounceTimer !== null) {
          window.clearTimeout(debounceTimer);
        }
        debounceTimer = window.setTimeout(() => {
          setEventTick((t) => t + 1);
        }, 220);
      },
      (status) => setWsConnected(status)
    );
    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      disconnect();
    };
  }, [enabled]);

  const subscribe = (fn: (ev: LiveWsEvent) => void) => {
    listenersRef.current.add(fn);
    return () => {
      listenersRef.current.delete(fn);
    };
  };

  return (
    <LiveStreamContext.Provider
      value={{ wsConnected, lastEvent, recentEvents, eventTick, subscribe }}
    >
      {children}
    </LiveStreamContext.Provider>
  );
};

export function useLiveStream(): LiveStreamContextValue {
  const ctx = useContext(LiveStreamContext);
  if (!ctx) throw new Error("useLiveStream must be used within LiveStreamProvider");
  return ctx;
}

