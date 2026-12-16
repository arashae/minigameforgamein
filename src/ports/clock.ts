export interface ClockPort {
  start(onFrame: (deltaSeconds: number) => void): void;
  stop(): void;
  isRunning(): boolean;
  dispose(): void;
}

/**
 * Browser animation-frame clock that automatically pauses while the document is hidden
 * and cleanly resets last timestamp upon resume to prevent delta spikes.
 */
export class BrowserClock implements ClockPort {
  private rafId: number | null = null;
  private lastTimestamp: number | null = null;
  private callback: ((deltaSeconds: number) => void) | null = null;
  private active = false;
  private readonly handleVisibilityChange: () => void;

  constructor() {
    this.handleVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.hidden) {
        this.cancelRaf();
      } else if (this.active) {
        this.lastTimestamp = null;
        this.scheduleRaf();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private cancelRaf(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.lastTimestamp = null;
  }

  private scheduleRaf(): void {
    if (!this.active || this.rafId !== null) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    this.rafId = requestAnimationFrame(this.onTick);
  }

  private readonly onTick = (now: number): void => {
    this.rafId = null;
    if (!this.active || !this.callback) return;

    const deltaSeconds =
      this.lastTimestamp === null ? 0 : Math.max(0, (now - this.lastTimestamp) / 1000);
    this.lastTimestamp = now;

    this.callback(deltaSeconds);

    if (this.active) {
      this.scheduleRaf();
    }
  };

  start(onFrame: (deltaSeconds: number) => void): void {
    this.callback = onFrame;
    this.active = true;
    this.lastTimestamp = null;
    this.scheduleRaf();
  }

  stop(): void {
    this.active = false;
    this.cancelRaf();
  }

  isRunning(): boolean {
    return this.active && this.rafId !== null;
  }

  dispose(): void {
    this.stop();
    this.callback = null;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }
}
