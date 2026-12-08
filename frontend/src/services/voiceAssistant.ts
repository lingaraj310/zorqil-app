export type VoiceStatus = "SPEAKING" | "READY" | "MUTED" | "UNAVAILABLE";
export type VoiceLanguage = "en" | "ta";

export type VoiceEventKey =
  | "SYSTEM_READY"
  | "ENCODING_MODE"
  | "UID_CAPTURED"
  | "ALREADY_REGISTERED"
  | "PRODUCT_REGISTERED"
  | "INVENTORY_MODE"
  | "PRODUCT_IDENTIFIED"
  | "UNKNOWN_TAG"
  | "TAG_DELETED"
  | "WIFI_DISCONNECTED"
  | "WIFI_RESTORED"
  | "BACKEND_ERROR";

export interface VoicePreferences {
  enabled: boolean;
  muted: boolean;
  language: VoiceLanguage;
  voiceURI: string;
  rate: number;
  pitch: number;
  volume: number;
  detailedAnnouncements: boolean;
  duplicateCooldownMs: number;
}

export interface ProductVoiceDetails {
  product_name?: string | null;
  brand?: string | null;
  size?: string | null;
  color?: string | null;
  price?: number | null;
}

export interface VoiceSnapshot {
  supported: boolean;
  unlocked: boolean;
  status: VoiceStatus;
  speaking: boolean;
  voices: SpeechSynthesisVoice[];
  tamilAvailable: boolean;
  englishAvailable: boolean;
  prefs: VoicePreferences;
  latestAnnouncement: string;
  latestEventKey: VoiceEventKey | "TEST" | null;
  latestTimestamp: string | null;
  errorReason: string | null;
}

const VOICE_PREFS_KEY = "zorqil_voice_preferences_v1";

const DEFAULT_PREFS: VoicePreferences = {
  enabled: true,
  muted: false,
  language: "en",
  voiceURI: "",
  rate: 1.0,
  pitch: 1.0,
  volume: 1.0,
  detailedAnnouncements: false,
  duplicateCooldownMs: 3000,
};

const EN_MESSAGES: Record<VoiceEventKey, string> = {
  SYSTEM_READY: "ZOQRIL RFID system is ready.",
  ENCODING_MODE: "Encoding mode activated. Please scan an RFID tag.",
  UID_CAPTURED: "RFID tag detected. Please enter the dress details on the webpage.",
  ALREADY_REGISTERED: "This RFID tag is already registered.",
  PRODUCT_REGISTERED: "Product registered successfully. RFID tag linked.",
  INVENTORY_MODE: "Inventory scanning started. Please scan a tag.",
  PRODUCT_IDENTIFIED: "Product identified successfully.",
  UNKNOWN_TAG: "Warning. This RFID tag is not registered.",
  TAG_DELETED: "Tag details deleted successfully.",
  WIFI_DISCONNECTED: "Wi-Fi connection lost. Please check the network.",
  WIFI_RESTORED: "Wi-Fi connection restored.",
  BACKEND_ERROR: "Server connection error. Please try again.",
};

const TA_MESSAGES: Record<VoiceEventKey, string> = {
  SYSTEM_READY: "சார்கில் ஆர்எப்ஐடி அமைப்பு தயாராக உள்ளது.",
  ENCODING_MODE: "என்கோடிங் முறை இயக்கப்பட்டது. தயவுசெய்து ஆர்எப்ஐடி டேக்கை ஸ்கேன் செய்யவும்.",
  UID_CAPTURED: "ஆர்எப்ஐடி டேக் கண்டறியப்பட்டது. இணையதளத்தில் ஆடை விவரங்களை உள்ளிடவும்.",
  ALREADY_REGISTERED: "இந்த ஆர்எப்ஐடி டேக் ஏற்கனவே பதிவு செய்யப்பட்டுள்ளது.",
  PRODUCT_REGISTERED: "பொருள் வெற்றிகரமாக பதிவு செய்யப்பட்டது. ஆர்எப்ஐடி டேக் இணைக்கப்பட்டது.",
  INVENTORY_MODE: "சரக்கு ஸ்கேனிங் தொடங்கியது. தயவுசெய்து டேக்கை ஸ்கேன் செய்யவும்.",
  PRODUCT_IDENTIFIED: "பொருள் வெற்றிகரமாக அடையாளம் காணப்பட்டது.",
  UNKNOWN_TAG: "எச்சரிக்கை. இந்த ஆர்எப்ஐடி டேக் பதிவு செய்யப்படவில்லை.",
  TAG_DELETED: "டேக் விவரங்கள் வெற்றிகரமாக நீக்கப்பட்டன.",
  WIFI_DISCONNECTED: "வைஃபை இணைப்பு துண்டிக்கப்பட்டது. நெட்வொர்க்கை சரிபார்க்கவும்.",
  WIFI_RESTORED: "வைஃபை இணைப்பு மீண்டும் கிடைத்தது.",
  BACKEND_ERROR: "சர்வர் இணைப்புப் பிழை. மீண்டும் முயற்சிக்கவும்.",
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function loadPrefs(): VoicePreferences {
  if (typeof window === "undefined") return { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage.getItem(VOICE_PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<VoicePreferences>;
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULT_PREFS.enabled,
      muted: typeof parsed.muted === "boolean" ? parsed.muted : DEFAULT_PREFS.muted,
      language: parsed.language === "ta" ? "ta" : "en",
      voiceURI: typeof parsed.voiceURI === "string" ? parsed.voiceURI : "",
      rate: typeof parsed.rate === "number" ? clamp(parsed.rate, 0.5, 1.8) : DEFAULT_PREFS.rate,
      pitch: typeof parsed.pitch === "number" ? clamp(parsed.pitch, 0.6, 1.6) : DEFAULT_PREFS.pitch,
      volume: typeof parsed.volume === "number" ? clamp(parsed.volume, 0, 1) : DEFAULT_PREFS.volume,
      detailedAnnouncements:
        typeof parsed.detailedAnnouncements === "boolean" ? parsed.detailedAnnouncements : false,
      duplicateCooldownMs:
        typeof parsed.duplicateCooldownMs === "number"
          ? clamp(parsed.duplicateCooldownMs, 500, 15000)
          : DEFAULT_PREFS.duplicateCooldownMs,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePrefs(prefs: VoicePreferences): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

class VoiceAssistantService {
  private prefs: VoicePreferences = loadPrefs();
  private voices: SpeechSynthesisVoice[] = [];
  private unlocked = false;
  private speaking = false;
  private latestAnnouncement = "";
  private latestEventKey: VoiceEventKey | "TEST" | null = null;
  private latestTimestamp: string | null = null;
  private errorReason: string | null = null;

  private listeners = new Set<() => void>();
  private seenEventIds = new Map<string, number>();
  private recentUidEvents = new Map<string, number>();
  private initialized = false;

  constructor() {
    this.init();
  }

  private getSynth(): SpeechSynthesis | null {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return null;
    }
    return window.speechSynthesis;
  }

  private init(): void {
    if (this.initialized || typeof window === "undefined") return;
    this.initialized = true;

    const synth = this.getSynth();
    if (!synth) {
      this.errorReason = "Browser Web Speech API (speechSynthesis) is not supported.";
      return;
    }

    this.refreshVoices();

    const handleVoicesChanged = () => {
      this.refreshVoices();
      this.notify();
    };

    if (typeof synth.addEventListener === "function") {
      synth.addEventListener("voiceschanged", handleVoicesChanged);
    } else {
      synth.onvoiceschanged = handleVoicesChanged;
    }

    // Unlock audio smoothly on first explicit click or keydown
    const unlockOnce = () => {
      if (!this.unlocked) {
        this.unlocked = true;
        this.notify();
      }
    };
    window.addEventListener("pointerdown", unlockOnce, { once: true, passive: true });
    window.addEventListener("keydown", unlockOnce, { once: true, passive: true });
  }

  public refreshVoices(): SpeechSynthesisVoice[] {
    const synth = this.getSynth();
    if (!synth) {
      this.voices = [];
      return [];
    }
    try {
      const list = synth.getVoices() || [];
      this.voices = list;
      if (list.length > 0 && this.errorReason === "No speech synthesis voices are installed in this browser.") {
        this.errorReason = null;
      }
    } catch {
      this.voices = [];
    }
    return this.voices;
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn());
  }

  public getStatus(): VoiceStatus {
    const synth = this.getSynth();
    if (!synth) return "UNAVAILABLE";
    if (this.voices.length === 0 && this.errorReason) return "UNAVAILABLE";
    if (!this.prefs.enabled || this.prefs.muted) return "MUTED";
    if (this.speaking || synth.speaking) return "SPEAKING";
    return "READY";
  }

  public getSnapshot(): VoiceSnapshot {
    const synth = this.getSynth();
    const tamilAvailable = this.voices.some((v) => v.lang.toLowerCase().startsWith("ta"));
    const englishAvailable = this.voices.some((v) => v.lang.toLowerCase().startsWith("en"));

    return {
      supported: Boolean(synth),
      unlocked: this.unlocked,
      status: this.getStatus(),
      speaking: this.speaking,
      voices: this.voices,
      tamilAvailable,
      englishAvailable,
      prefs: { ...this.prefs },
      latestAnnouncement: this.latestAnnouncement,
      latestEventKey: this.latestEventKey,
      latestTimestamp: this.latestTimestamp,
      errorReason: this.errorReason,
    };
  }

  public updatePrefs(partial: Partial<VoicePreferences>): VoicePreferences {
    this.prefs = {
      ...this.prefs,
      ...partial,
      rate: partial.rate !== undefined ? clamp(partial.rate, 0.5, 1.8) : this.prefs.rate,
      pitch: partial.pitch !== undefined ? clamp(partial.pitch, 0.6, 1.6) : this.prefs.pitch,
      volume: partial.volume !== undefined ? clamp(partial.volume, 0, 1) : this.prefs.volume,
      duplicateCooldownMs:
        partial.duplicateCooldownMs !== undefined
          ? clamp(partial.duplicateCooldownMs, 500, 15000)
          : this.prefs.duplicateCooldownMs,
    };
    savePrefs(this.prefs);
    if (!this.prefs.enabled || this.prefs.muted) {
      this.stopSpeaking();
    }
    this.notify();
    return { ...this.prefs };
  }

  public toggleMute(): boolean {
    const nextMuted = !this.prefs.muted;
    this.updatePrefs({ muted: nextMuted });
    return nextMuted;
  }

  public stopSpeaking(): void {
    const synth = this.getSynth();
    if (synth) {
      try {
        synth.cancel();
      } catch {
        // Ignore cancel failure
      }
    }
    this.speaking = false;
    this.notify();
  }

  public unlockAndEnable(): void {
    this.unlocked = true;
    this.errorReason = null;
    this.updatePrefs({ enabled: true, muted: false });
    this.refreshVoices();
    this.speakRaw(EN_MESSAGES.SYSTEM_READY, "SYSTEM_READY", { force: true });
  }

  public testVoice(): void {
    this.unlocked = true;
    this.errorReason = null;
    this.refreshVoices();
    const useTamil =
      this.prefs.language === "ta" &&
      this.voices.some((v) => v.lang.toLowerCase().startsWith("ta"));
    const sample = useTamil ? TA_MESSAGES.SYSTEM_READY : EN_MESSAGES.SYSTEM_READY;
    this.speakRaw(sample, "TEST", { force: true });
  }

  private resolveVoice(): SpeechSynthesisVoice | null {
    if (this.voices.length === 0) {
      this.refreshVoices();
    }
    if (this.voices.length === 0) return null;

    if (this.prefs.voiceURI) {
      const exact = this.voices.find((v) => v.voiceURI === this.prefs.voiceURI);
      if (exact) return exact;
    }

    if (this.prefs.language === "ta") {
      const taVoice = this.voices.find((v) => v.lang.toLowerCase().startsWith("ta"));
      if (taVoice) return taVoice;
    }

    const enPreferred =
      this.voices.find((v) => v.lang.toLowerCase() === "en-in") ||
      this.voices.find((v) => v.lang.toLowerCase() === "en-us") ||
      this.voices.find((v) => v.lang.toLowerCase().startsWith("en"));

    return enPreferred || this.voices[0] || null;
  }

  private pruneDedupeMaps(now: number): void {
    const maxAge = Math.max(60000, this.prefs.duplicateCooldownMs * 4);
    this.seenEventIds.forEach((ts, key) => {
      if (now - ts > maxAge) this.seenEventIds.delete(key);
    });
    this.recentUidEvents.forEach((ts, key) => {
      if (now - ts > maxAge) this.recentUidEvents.delete(key);
    });
  }

  private isDuplicate(
    eventKey: VoiceEventKey,
    eventId?: string | null,
    uid?: string | null
  ): boolean {
    const now = Date.now();
    this.pruneDedupeMaps(now);

    if (eventId) {
      const idKey = `${eventKey}:${eventId}`;
      if (this.seenEventIds.has(idKey)) {
        return true;
      }
      this.seenEventIds.set(idKey, now);
    }

    const normUid = (uid || "GLOBAL").replace(/[^0-9A-Za-z]/g, "").toUpperCase() || "GLOBAL";
    const cooldownKey = `${eventKey}:${normUid}`;
    const lastSpokenAt = this.recentUidEvents.get(cooldownKey);
    if (lastSpokenAt !== undefined && now - lastSpokenAt < this.prefs.duplicateCooldownMs) {
      return true;
    }
    this.recentUidEvents.set(cooldownKey, now);
    return false;
  }

  public getMessageForEvent(key: VoiceEventKey): string {
    const useTamil =
      this.prefs.language === "ta" &&
      this.voices.some((v) => v.lang.toLowerCase().startsWith("ta"));
    return useTamil ? TA_MESSAGES[key] : EN_MESSAGES[key];
  }

  public speakEvent(
    key: VoiceEventKey,
    options?: {
      eventId?: string | null;
      uid?: string | null;
      textOverride?: string;
    }
  ): boolean {
    if (!this.prefs.enabled || this.prefs.muted) {
      return false;
    }
    if (this.isDuplicate(key, options?.eventId, options?.uid)) {
      return false;
    }
    const text = options?.textOverride || this.getMessageForEvent(key);
    return this.speakRaw(text, key);
  }

  public speakProductIdentified(
    details: ProductVoiceDetails,
    options?: { eventId?: string | null; uid?: string | null }
  ): boolean {
    if (!this.prefs.enabled || this.prefs.muted) {
      return false;
    }

    const useDetailed =
      this.prefs.detailedAnnouncements &&
      (this.prefs.language === "en" ||
        !this.voices.some((v) => v.lang.toLowerCase().startsWith("ta")));

    if (!useDetailed) {
      return this.speakEvent("PRODUCT_IDENTIFIED", options);
    }

    const segments: string[] = ["Product identified."];
    const clean = (val?: string | null) => {
      const s = (val || "").trim();
      return s && s !== "-" && s.toUpperCase() !== "UNKNOWN" ? s : null;
    };

    const name = clean(details.product_name);
    const brand = clean(details.brand);
    const size = clean(details.size);
    const color = clean(details.color);

    if (name) segments.push(`${name}.`);
    if (brand) segments.push(`Brand ${brand}.`);
    if (size) segments.push(`Size ${size}.`);
    if (color) segments.push(`Color ${color}.`);
    if (typeof details.price === "number" && details.price > 0) {
      segments.push(`Selling price ${Math.round(details.price)} rupees.`);
    }

    const spokenText = segments.length > 1 ? segments.join(" ") : EN_MESSAGES.PRODUCT_IDENTIFIED;
    return this.speakEvent("PRODUCT_IDENTIFIED", {
      ...options,
      textOverride: spokenText,
    });
  }

  private speakRaw(
    text: string,
    eventKey: VoiceEventKey | "TEST",
    opts?: { force?: boolean }
  ): boolean {
    const synth = this.getSynth();
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") {
      this.errorReason = "Speech synthesis is unavailable in this browser.";
      this.notify();
      return false;
    }

    if (!opts?.force && (!this.prefs.enabled || this.prefs.muted)) {
      return false;
    }

    const selectedVoice = this.resolveVoice();
    if (this.voices.length === 0) {
      // Some browsers still speak default voice even before getVoices populates,
      // but record an informative status if truly empty.
      this.errorReason = null;
    }

    try {
      // Cancel obsolete or overlapping announcements cleanly
      synth.cancel();

      const utterance = new SpeechSynthesisUtterance(text);
      if (selectedVoice) {
        utterance.voice = selectedVoice;
        utterance.lang = selectedVoice.lang;
      } else {
        utterance.lang = this.prefs.language === "ta" ? "ta-IN" : "en-US";
      }

      utterance.rate = this.prefs.rate;
      utterance.pitch = this.prefs.pitch;
      utterance.volume = opts?.force ? Math.max(0.2, this.prefs.volume) : this.prefs.volume;

      this.latestAnnouncement = text;
      this.latestEventKey = eventKey;
      this.latestTimestamp = new Date().toISOString();

      utterance.onstart = () => {
        this.speaking = true;
        this.errorReason = null;
        this.notify();
      };

      utterance.onend = () => {
        this.speaking = false;
        this.notify();
      };

      utterance.onerror = (ev) => {
        this.speaking = false;
        if (ev.error === "not-allowed") {
          this.unlocked = false;
          this.errorReason = "Click 'Enable Voice' to allow browser audio playback.";
        } else if (ev.error !== "interrupted" && ev.error !== "canceled") {
          this.errorReason = `Speech playback error (${ev.error}).`;
        }
        this.notify();
      };

      synth.speak(utterance);
      this.notify();
      return true;
    } catch {
      this.speaking = false;
      this.errorReason = "Unable to trigger browser speech synthesis.";
      this.notify();
      return false;
    }
  }
}

export const voiceAssistant = new VoiceAssistantService();
