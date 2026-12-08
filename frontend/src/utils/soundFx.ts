/**
 * Ultra-lightweight Web Audio synthesizer for RFID handheld telemetry feedback.
 * No external audio files or dependencies required.
 */
class SoundEffectsManager {
  private ctx: AudioContext | null = null;
  private muted: boolean = false;

  private getContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  /**
   * Plays an authentic UHF RFID reader chirp.
   * Higher signal strength (closer to 0 dBm, e.g. -35 dBm) produces a higher pitch.
   * Weaker signal (e.g. -75 dBm) produces a lower pitch.
   */
  public playRfidChirp(rssi: number = -50) {
    if (this.muted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    try {
      // Map RSSI (-80 to -30 dBm) to frequency (700Hz to 1900Hz)
      const clampedRssi = Math.max(-85, Math.min(-25, rssi));
      const freqNorm = (clampedRssi - -85) / 60; // 0.0 to 1.0
      const freq = 650 + freqNorm * 1250;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.15, ctx.currentTime + 0.045);

      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + 0.055);
    } catch {
      // Ignore audio failure
    }
  }

  /**
   * Plays a sequence of 3 rapid pings when a batch RFID sweep is triggered.
   */
  public playSweepChime() {
    if (this.muted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const notes = [880, 1174, 1567]; // A5, D6, G6
    notes.forEach((freq, idx) => {
      setTimeout(() => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();

          osc.type = "triangle";
          osc.frequency.setValueAtTime(freq, ctx.currentTime);

          gain.gain.setValueAtTime(0.06, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);

          osc.connect(gain);
          gain.connect(ctx.destination);

          osc.start();
          osc.stop(ctx.currentTime + 0.09);
        } catch {
          // Ignore
        }
      }, idx * 60);
    });
  }

  /**
   * Plays a smooth UI fly-to ping.
   */
  public playNavigatePing() {
    if (this.muted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(520, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(780, ctx.currentTime + 0.08);

      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + 0.1);
    } catch {
      // Ignore
    }
  }
}

export const soundFx = new SoundEffectsManager();
