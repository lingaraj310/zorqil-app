import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useLiveStream } from "./LiveStreamContext";
import {
  voiceAssistant,
  type VoiceEventKey,
  type VoicePreferences,
  type VoiceSnapshot,
} from "../services/voiceAssistant";

interface VoiceContextValue {
  voice: VoiceSnapshot;
  unlockAndEnable: () => void;
  testVoice: () => void;
  stopSpeaking: () => void;
  toggleMute: () => boolean;
  updatePrefs: (partial: Partial<VoicePreferences>) => void;
  announceEvent: (key: VoiceEventKey, options?: { eventId?: string | null; uid?: string | null }) => boolean;
  announceBackendError: () => void;
}

const VoiceContext = createContext<VoiceContextValue | undefined>(undefined);

export const VoiceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { wsConnected, subscribe } = useLiveStream();
  const [voice, setVoice] = useState<VoiceSnapshot>(() => voiceAssistant.getSnapshot());

  const prevWifiStatusRef = useRef<string | null>(null);
  const prevDeviceModeRef = useRef<string | null>(null);
  const hadWsConnectedRef = useRef<boolean>(false);
  const systemReadySpokenRef = useRef<boolean>(false);
  const wsDropTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setVoice(voiceAssistant.getSnapshot());
    return voiceAssistant.subscribe(() => {
      setVoice(voiceAssistant.getSnapshot());
    });
  }, []);

  // Announce WebSocket connect (first time once unlocked) & sustained disconnects
  useEffect(() => {
    if (wsConnected) {
      if (wsDropTimerRef.current !== null) {
        window.clearTimeout(wsDropTimerRef.current);
        wsDropTimerRef.current = null;
      }
      hadWsConnectedRef.current = true;
      if (!systemReadySpokenRef.current && voiceAssistant.getSnapshot().unlocked) {
        systemReadySpokenRef.current = true;
        voiceAssistant.speakEvent("SYSTEM_READY", { uid: "WS_BOOT" });
      }
      return;
    }

    if (hadWsConnectedRef.current && wsDropTimerRef.current === null) {
      wsDropTimerRef.current = window.setTimeout(() => {
        wsDropTimerRef.current = null;
        voiceAssistant.speakEvent("BACKEND_ERROR", { uid: "WS_DISCONNECT" });
      }, 4500);
    }

    return () => {
      if (wsDropTimerRef.current !== null) {
        window.clearTimeout(wsDropTimerRef.current);
        wsDropTimerRef.current = null;
      }
    };
  }, [wsConnected]);

  // Subscribe to live WebSocket events once centrally (never replays on page remount)
  useEffect(() => {
    return subscribe((ev) => {
      const payload = ev.payload || {};

      if (ev.type === "RFID_ENCODING_UID_DETECTED") {
        const uid = String(payload.compact_uid || payload.rfid_uid || "");
        const captureId = payload.capture_id ? String(payload.capture_id) : null;
        const alreadyRegistered = Boolean(payload.already_registered);
        voiceAssistant.speakEvent(alreadyRegistered ? "ALREADY_REGISTERED" : "UID_CAPTURED", {
          eventId: captureId,
          uid,
        });
        return;
      }

      if (ev.type === "RFID_ENCODE_SUCCESS") {
        const uid = String(payload.compact_uid || payload.rfid_uid || "");
        const itemId = payload.item_id ? String(payload.item_id) : uid;
        voiceAssistant.speakEvent("PRODUCT_REGISTERED", {
          eventId: itemId || null,
          uid,
        });
        return;
      }

      if (ev.type === "ITEM_ENCODED") {
        const uid = String(payload.epc || payload.compact_uid || "");
        const itemId = payload.item_id ? String(payload.item_id) : uid;
        voiceAssistant.speakEvent("PRODUCT_REGISTERED", {
          eventId: itemId || null,
          uid,
        });
        return;
      }

      if (ev.type === "RFID_SCAN_EVENT") {
        if (payload.burst_deduplicated === true) return;
        const scanId = payload.id ? String(payload.id) : null;
        const uid = String(payload.compact_uid || payload.rfid_uid || "");
        const status = String(payload.scan_status || "");

        if (status === "MATCHED") {
          voiceAssistant.speakProductIdentified(
            {
              product_name: payload.product_name ? String(payload.product_name) : null,
              brand: payload.brand ? String(payload.brand) : null,
              size: payload.size ? String(payload.size) : null,
              color: payload.color ? String(payload.color) : null,
              price: typeof payload.price === "number" ? payload.price : Number(payload.price || 0),
            },
            { eventId: scanId, uid }
          );
        } else if (status === "UNKNOWN_TAG") {
          voiceAssistant.speakEvent("UNKNOWN_TAG", { eventId: scanId, uid });
        }
        return;
      }

      if (ev.type === "RFID_TAG_DELETED") {
        const uid = String(payload.compact_uid || payload.rfid_uid || "");
        const deletedAt = payload.deleted_at ? String(payload.deleted_at) : null;
        voiceAssistant.speakEvent("TAG_DELETED", { eventId: deletedAt, uid });
        return;
      }

      if (ev.type === "RFID_HARDWARE_STATUS") {
        const nextWifi = payload.wifi_status ? String(payload.wifi_status) : null;
        const nextMode = payload.current_mode ? String(payload.current_mode) : null;
        const devId = payload.device_id ? String(payload.device_id) : "ESP32";

        if (nextWifi) {
          const prevWifi = prevWifiStatusRef.current;
          if ((prevWifi === "Connected" || prevWifi === "Standby") && nextWifi === "Disconnected") {
            voiceAssistant.speakEvent("WIFI_DISCONNECTED", { uid: devId });
          } else if (prevWifi === "Disconnected" && nextWifi === "Connected") {
            voiceAssistant.speakEvent("WIFI_RESTORED", { uid: devId });
          }
          prevWifiStatusRef.current = nextWifi;
        }

        if (nextMode) {
          const prevMode = prevDeviceModeRef.current;
          if (prevMode !== null && prevMode !== nextMode) {
            if (nextMode === "ENCODING") {
              voiceAssistant.speakEvent("ENCODING_MODE", { uid: "MODE" });
            } else if (nextMode === "SCANNING") {
              voiceAssistant.speakEvent("INVENTORY_MODE", { uid: "MODE" });
            }
          }
          prevDeviceModeRef.current = nextMode;
        }
      }
    });
  }, [subscribe]);

  const unlockAndEnable = useCallback(() => {
    systemReadySpokenRef.current = true;
    voiceAssistant.unlockAndEnable();
  }, []);

  const testVoice = useCallback(() => {
    voiceAssistant.testVoice();
  }, []);

  const stopSpeaking = useCallback(() => {
    voiceAssistant.stopSpeaking();
  }, []);

  const toggleMute = useCallback(() => voiceAssistant.toggleMute(), []);

  const updatePrefs = useCallback((partial: Partial<VoicePreferences>) => {
    voiceAssistant.updatePrefs(partial);
  }, []);

  const announceEvent = useCallback(
    (key: VoiceEventKey, options?: { eventId?: string | null; uid?: string | null }) =>
      voiceAssistant.speakEvent(key, options),
    []
  );

  const announceBackendError = useCallback(() => {
    voiceAssistant.speakEvent("BACKEND_ERROR", { uid: "API_ERR" });
  }, []);

  return (
    <VoiceContext.Provider
      value={{
        voice,
        unlockAndEnable,
        testVoice,
        stopSpeaking,
        toggleMute,
        updatePrefs,
        announceEvent,
        announceBackendError,
      }}
    >
      {children}
    </VoiceContext.Provider>
  );
};

export function useVoice(): VoiceContextValue {
  const ctx = useContext(VoiceContext);
  if (!ctx) throw new Error("useVoice must be used within VoiceProvider");
  return ctx;
}
