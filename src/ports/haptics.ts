export interface HapticsPort {
  tap(): void;
}

export const browserHaptics: HapticsPort = {
  tap(): void {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(12);
      }
    } catch {
      // Optional feedback: silently ignore if unavailable or blocked
    }
  },
};
