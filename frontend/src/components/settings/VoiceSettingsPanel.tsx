import React, { useMemo } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Globe,
  Mic,
  Play,
  Sliders,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useVoice } from "../../context/VoiceContext";
import type { VoiceLanguage, VoiceStatus } from "../../services/voiceAssistant";
import { formatShortDate } from "../../utils/format";

const STATUS_BADGE_MAP: Record<
  VoiceStatus,
  { label: string; cls: string; dotCls: string }
> = {
  SPEAKING: {
    label: "SPEAKING",
    cls: "bg-blue-50 text-blue-700 border-blue-200",
    dotCls: "bg-blue-600 animate-ping",
  },
  READY: {
    label: "READY",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotCls: "bg-emerald-500",
  },
  MUTED: {
    label: "MUTED",
    cls: "bg-amber-50 text-amber-700 border-amber-200",
    dotCls: "bg-amber-500",
  },
  UNAVAILABLE: {
    label: "UNAVAILABLE",
    cls: "bg-rose-50 text-rose-700 border-rose-200",
    dotCls: "bg-rose-500",
  },
};

export const VoiceSettingsPanel: React.FC = () => {
  const {
    voice,
    unlockAndEnable,
    testVoice,
    stopSpeaking,
    toggleMute,
    updatePrefs,
  } = useVoice();

  const { prefs, voices, supported, unlocked, status, tamilAvailable } = voice;
  const badge = STATUS_BADGE_MAP[status];

  const filteredVoices = useMemo(() => {
    const langPrefix = prefs.language === "ta" ? "ta" : "en";
    const matching = voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix));
    return matching.length > 0 ? matching : voices;
  }, [voices, prefs.language]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-[#fbfcfe] p-5 sm:p-6 shadow-xs space-y-5 text-slate-900">
      {/* Header & Live Status */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200/80">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-200/80 text-blue-600 flex items-center justify-center shrink-0">
              <Volume2 className="w-4 h-4" />
            </div>
            <h2 className="font-bold text-sm sm:text-base font-display text-slate-900">
              Voice Assistant &amp; Spoken Announcements
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badge.cls}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${badge.dotCls}`} />
              {badge.label}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Computer speaker voice output via Web Speech API synchronized with live ESP32 RFID and WebSocket events.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={unlockAndEnable}
            disabled={!supported}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold shadow-xs transition"
          >
            <Mic className="w-3.5 h-3.5" />
            <span>{unlocked && prefs.enabled && !prefs.muted ? "Voice Unlocked" : "Enable Voice"}</span>
          </button>

          <button
            type="button"
            onClick={testVoice}
            disabled={!supported}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-200 bg-white hover:bg-blue-50 disabled:opacity-50 text-blue-700 text-xs font-semibold transition"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Test Voice</span>
          </button>

          <button
            type="button"
            onClick={stopSpeaking}
            disabled={!supported || status !== "SPEAKING"}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-700 text-xs font-semibold transition"
          >
            <Square className="w-3 h-3 fill-current" />
            <span>Stop</span>
          </button>

          <button
            type="button"
            onClick={() => void toggleMute()}
            disabled={!supported}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition ${
              prefs.muted
                ? "bg-amber-50 border-amber-300 text-amber-800"
                : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            {prefs.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            <span>{prefs.muted ? "Unmute" : "Mute"}</span>
          </button>
        </div>
      </div>

      {/* Browser Support / Permission / Tamil Info Banners */}
      {!supported && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>
            Browser speech synthesis is unavailable in this environment. RFID scanning, OLED feedback, and ESP32 GPIO26 buzzer remain fully functional.
          </span>
        </div>
      )}

      {supported && !unlocked && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-2.5 text-xs text-blue-800 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-blue-600" />
            Click <strong>Enable Voice</strong> to unlock automatic browser speech playback for live RFID events.
          </span>
        </div>
      )}

      {voice.errorReason && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
          <span>{voice.errorReason}</span>
        </div>
      )}

      {/* Toggles & Voice Selectors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left Card: Toggles & Language */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-800">Enable Voice Announcements</p>
              <p className="text-[11px] text-slate-500">
                Speak RFID encoding, scan, Wi-Fi, and error events automatically.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.enabled}
              onClick={() => updatePrefs({ enabled: !prefs.enabled })}
              className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors ${
                prefs.enabled ? "bg-blue-600" : "bg-slate-300"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-xs transform transition ${
                  prefs.enabled ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <div>
              <p className="text-xs font-semibold text-slate-800">Detailed Product Announcements</p>
              <p className="text-[11px] text-slate-500">
                Speak product name, brand, size, color, and price after matched scans.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.detailedAnnouncements}
              onClick={() =>
                updatePrefs({ detailedAnnouncements: !prefs.detailedAnnouncements })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors ${
                prefs.detailedAnnouncements ? "bg-blue-600" : "bg-slate-300"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-xs transform transition ${
                  prefs.detailedAnnouncements ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-100 text-xs">
            <div className="space-y-1">
              <label className="font-semibold text-slate-600 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-blue-600" />
                Language
              </label>
              <select
                value={prefs.language}
                onChange={(e) =>
                  updatePrefs({
                    language: e.target.value as VoiceLanguage,
                    voiceURI: "",
                  })
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="en">English (Default)</option>
                <option value="ta">
                  Tamil {tamilAvailable ? "(Installed)" : "(No Tamil voice detected)"}
                </option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-600">Browser Voice</label>
              <select
                value={prefs.voiceURI}
                onChange={(e) => updatePrefs({ voiceURI: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="">Auto-select best voice ({filteredVoices.length} available)</option>
                {filteredVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Right Card: Audio Sliders */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 space-y-3.5 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
            <Sliders className="w-3.5 h-3.5 text-blue-600" />
            <span>Speech Synthesis Tuning</span>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-600 font-medium">Speech Speed</span>
              <span className="font-mono font-semibold text-blue-700">{prefs.rate.toFixed(2)}x</span>
            </div>
            <input
              type="range"
              min={0.6}
              max={1.6}
              step={0.05}
              value={prefs.rate}
              onChange={(e) => updatePrefs({ rate: Number(e.target.value) })}
              className="w-full accent-blue-600"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-600 font-medium">Voice Pitch</span>
              <span className="font-mono font-semibold text-blue-700">{prefs.pitch.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.7}
              max={1.5}
              step={0.05}
              value={prefs.pitch}
              onChange={(e) => updatePrefs({ pitch: Number(e.target.value) })}
              className="w-full accent-blue-600"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-600 font-medium">Volume</span>
              <span className="font-mono font-semibold text-blue-700">
                {Math.round(prefs.volume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={prefs.volume}
              onChange={(e) => updatePrefs({ volume: Number(e.target.value) })}
              className="w-full accent-blue-600"
            />
          </div>

          <div className="space-y-1 pt-1 border-t border-slate-100">
            <div className="flex justify-between">
              <span className="text-slate-600 font-medium">Duplicate Cooldown Window</span>
              <span className="font-mono font-semibold text-blue-700">
                {(prefs.duplicateCooldownMs / 1000).toFixed(1)}s
              </span>
            </div>
            <input
              type="range"
              min={1000}
              max={10000}
              step={500}
              value={prefs.duplicateCooldownMs}
              onChange={(e) => updatePrefs({ duplicateCooldownMs: Number(e.target.value) })}
              className="w-full accent-blue-600"
            />
          </div>
        </div>
      </div>

      {/* Latest Announcement Live Feed Box */}
      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          {status === "SPEAKING" ? (
            <span className="inline-flex items-end gap-0.5 h-3.5 w-4 shrink-0" aria-hidden="true">
              <span className="w-1 h-2 bg-blue-600 rounded-full animate-pulse" />
              <span className="w-1 h-3.5 bg-blue-500 rounded-full animate-pulse" />
              <span className="w-1 h-2.5 bg-blue-600 rounded-full animate-pulse" />
            </span>
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <div className="min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Latest Announcement {voice.latestEventKey ? `· ${voice.latestEventKey}` : ""}
            </span>
            <p className="font-medium text-slate-800 truncate">
              {voice.latestAnnouncement || "No announcements played yet."}
            </p>
          </div>
        </div>
        {voice.latestTimestamp && (
          <span className="font-mono text-[11px] text-slate-400 shrink-0">
            {formatShortDate(voice.latestTimestamp)}
          </span>
        )}
      </div>
    </div>
  );
};
