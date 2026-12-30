/** Safe wrapper around the Web Vibration API (supported on Android browsers; no-op on iOS Safari/desktop). */
export class HapticsEngine {
  private enabled = true;

  constructor(initialEnabled = true) {
    this.enabled = initialEnabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  public trigger(pattern: number | number[]): void {
    if (!this.enabled || !this.isSupported()) return;
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore permission or browser restriction errors
    }
  }

  public light(): void {
    this.trigger(16);
  }

  public bikeBell(): void {
    this.trigger([12, 26, 12]);
  }

  public wantedUp(level: number): void {
    this.trigger(level >= 4 ? [35, 35, 45] : [22, 35, 22]);
  }

  public hit(): void {
    this.trigger([45, 28, 65]);
  }

  public heavyImpact(): void {
    this.trigger([110, 40, 75]);
  }

  public blackout(): void {
    this.trigger([180, 60, 120]);
  }
}
