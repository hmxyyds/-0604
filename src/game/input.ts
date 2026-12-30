export interface InputSnapshot {
  moveX: number; // -1..1 (right positive)
  moveY: number; // -1..1 (forward positive)
  sprint: boolean;
  crouch: boolean;
  interactHeld: boolean;
  vaultPressed: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
  zoomDelta: number;
}

export class InputManager {
  private keys = new Set<string>();
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchSprint = false;
  private touchCrouch = false;
  private touchInteract = false;
  private vaultQueued = false;
  private crouchToggled = false;
  private lookDeltaX = 0;
  private lookDeltaY = 0;
  private zoomDelta = 0;
  private sensitivity = 1.0;

  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private lookPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;
  private activeTouches = new Map<number, { x: number; y: number }>();
  private lastPinchDist: number | null = null;
  private mouseDragging = false;
  private joystickBaseEl: HTMLElement | null = null;
  private joystickKnobEl: HTMLElement | null = null;
  private canvas: HTMLCanvasElement;
  private onFirstGesture: () => void;
  private active = true;

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundMouseMoveLocked: (e: MouseEvent) => void;
  private boundWheel: (e: WheelEvent) => void;
  private boundBlur: () => void;

  constructor(canvas: HTMLCanvasElement, onFirstGesture: () => void) {
    this.canvas = canvas;
    this.onFirstGesture = onFirstGesture;

    this.boundKeyDown = (e) => {
      if (!this.active) return;
      this.onFirstGesture();
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      if (code === 'Space' && !e.repeat) {
        this.vaultQueued = true;
      }
      if (code === 'KeyC' && !e.repeat) {
        this.crouchToggled = !this.crouchToggled;
      }
      this.keys.add(code);
    };

    this.boundKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this.boundPointerDown = (e) => {
      this.onFirstGesture();
      if (!this.active) return;
      // Ignore taps landing on HUD buttons
      const target = e.target as HTMLElement | null;
      if (target && target.closest('.hud-interactive')) return;

      if (e.pointerType === 'touch') {
        this.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.activeTouches.size === 2) {
          const pts = Array.from(this.activeTouches.values());
          this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        }
        const halfW = window.innerWidth * 0.44;
        if (e.clientX < halfW && this.joyPointerId === null) {
          this.joyPointerId = e.pointerId;
          this.joyOriginX = e.clientX;
          this.joyOriginY = e.clientY;
          this.updateJoystickVisual(0, 0, true);
          this.canvas.setPointerCapture?.(e.pointerId);
        } else if (this.lookPointerId === null) {
          this.lookPointerId = e.pointerId;
          this.lookLastX = e.clientX;
          this.lookLastY = e.clientY;
          this.canvas.setPointerCapture?.(e.pointerId);
        }
      } else {
        // Optional Pointer Lock for crisp desktop FPS look (Esc releases; drag fallback remains active)
        if (
          e.button === 0 &&
          target === this.canvas &&
          document.pointerLockElement !== this.canvas &&
          typeof this.canvas.requestPointerLock === 'function' &&
          window.matchMedia?.('(pointer: fine)').matches
        ) {
          try {
            const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch {
            // Silently fall back to mouse drag
          }
        }
        this.mouseDragging = true;
        this.lookPointerId = e.pointerId;
        this.lookLastX = e.clientX;
        this.lookLastY = e.clientY;
      }
    };

    this.boundMouseMoveLocked = (e) => {
      if (!this.active || document.pointerLockElement !== this.canvas) return;
      const scale = 0.0028 * this.sensitivity;
      this.lookDeltaX += e.movementX * scale;
      this.lookDeltaY += e.movementY * scale;
    };

    this.boundPointerMove = (e) => {
      if (!this.active || document.pointerLockElement === this.canvas) return;
      if (e.pointerType === 'touch' && this.activeTouches.has(e.pointerId)) {
        this.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.activeTouches.size === 2 && this.joyPointerId === null) {
          const pts = Array.from(this.activeTouches.values());
          const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          if (this.lastPinchDist !== null) {
            this.zoomDelta += (this.lastPinchDist - d) * 0.032;
          }
          this.lastPinchDist = d;
          return;
        }
      }
      if (e.pointerId === this.joyPointerId) {
        const maxR = 48;
        const dx = e.clientX - this.joyOriginX;
        const dy = e.clientY - this.joyOriginY;
        const dist = Math.hypot(dx, dy);
        const clamped = Math.min(maxR, dist);
        const nx = dist > 2 ? (dx / dist) * (clamped / maxR) : 0;
        const ny = dist > 2 ? -(dy / dist) * (clamped / maxR) : 0;
        this.touchMoveX = nx;
        this.touchMoveY = ny;
        this.updateJoystickVisual(nx * maxR, -ny * maxR, true);
      } else if (e.pointerId === this.lookPointerId && (e.pointerType === 'touch' || this.mouseDragging)) {
        const dx = e.clientX - this.lookLastX;
        const dy = e.clientY - this.lookLastY;
        this.lookLastX = e.clientX;
        this.lookLastY = e.clientY;
        const scale = e.pointerType === 'touch' ? 0.0068 : 0.0052;
        this.lookDeltaX += dx * scale * this.sensitivity;
        this.lookDeltaY += dy * scale * this.sensitivity;
      }
    };

    this.boundPointerUp = (e) => {
      if (e.pointerType === 'touch') {
        this.activeTouches.delete(e.pointerId);
        if (this.activeTouches.size < 2) {
          this.lastPinchDist = null;
        }
      }
      if (e.pointerId === this.joyPointerId) {
        this.joyPointerId = null;
        this.touchMoveX = 0;
        this.touchMoveY = 0;
        this.updateJoystickVisual(0, 0, false);
      }
      if (e.pointerId === this.lookPointerId) {
        this.lookPointerId = null;
        this.mouseDragging = false;
      }
    };

    this.boundWheel = (e) => {
      if (!this.active) return;
      this.zoomDelta += Math.sign(e.deltaY) * 0.9;
    };

    this.boundBlur = () => {
      this.keys.clear();
      this.resetTouch();
    };

    window.addEventListener('keydown', this.boundKeyDown, { passive: false });
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('pointercancel', this.boundPointerUp);
    window.addEventListener('mousemove', this.boundMouseMoveLocked);
    window.addEventListener('wheel', this.boundWheel, { passive: true });
    window.addEventListener('blur', this.boundBlur);
  }

  public bindJoystickElements(base: HTMLElement | null, knob: HTMLElement | null): void {
    this.joystickBaseEl = base;
    this.joystickKnobEl = knob;
  }

  public setSensitivity(sens: number): void {
    this.sensitivity = sens;
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.keys.clear();
      this.resetTouch();
      if (document.pointerLockElement === this.canvas) {
        try {
          document.exitPointerLock?.();
        } catch {
          // Ignore exit errors
        }
      }
    }
  }

  public setTouchSprint(held: boolean): void {
    this.touchSprint = held;
  }

  public toggleTouchCrouch(): void {
    this.touchCrouch = !this.touchCrouch;
    this.crouchToggled = this.touchCrouch;
  }

  public setTouchInteract(held: boolean): void {
    this.touchInteract = held;
  }

  public queueVault(): void {
    this.vaultQueued = true;
  }

  public isCrouchToggled(): boolean {
    return this.crouchToggled;
  }

  public resetCrouch(): void {
    this.crouchToggled = false;
    this.touchCrouch = false;
  }

  public poll(): InputSnapshot {
    let kx = 0;
    let ky = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ky += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ky -= 1;

    let moveX = Math.abs(this.touchMoveX) > 0.05 ? this.touchMoveX : kx;
    let moveY = Math.abs(this.touchMoveY) > 0.05 ? this.touchMoveY : ky;
    const len = Math.hypot(moveX, moveY);
    if (len > 1) {
      moveX /= len;
      moveY /= len;
    }

    const snap: InputSnapshot = {
      moveX,
      moveY,
      sprint: this.touchSprint || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      crouch: this.crouchToggled,
      interactHeld: this.touchInteract || this.keys.has('KeyE'),
      vaultPressed: this.vaultQueued,
      lookDeltaX: this.lookDeltaX,
      lookDeltaY: this.lookDeltaY,
      zoomDelta: this.zoomDelta,
    };

    this.vaultQueued = false;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.zoomDelta = 0;
    return snap;
  }

  private resetTouch(): void {
    this.joyPointerId = null;
    this.lookPointerId = null;
    this.activeTouches.clear();
    this.lastPinchDist = null;
    this.mouseDragging = false;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprint = false;
    this.touchInteract = false;
    this.updateJoystickVisual(0, 0, false);
  }

  private updateJoystickVisual(knobX: number, knobY: number, active: boolean): void {
    if (this.joystickBaseEl) {
      this.joystickBaseEl.style.opacity = active ? '0.96' : '0.48';
      if (active) {
        this.joystickBaseEl.style.left = `${this.joyOriginX - 54}px`;
        this.joystickBaseEl.style.top = `${this.joyOriginY - 54}px`;
        this.joystickBaseEl.style.bottom = 'auto';
      } else {
        this.joystickBaseEl.style.left = '26px';
        this.joystickBaseEl.style.top = 'auto';
        this.joystickBaseEl.style.bottom = '28px';
      }
    }
    if (this.joystickKnobEl) {
      this.joystickKnobEl.style.transform = `translate(${knobX}px, ${knobY}px)`;
    }
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('pointercancel', this.boundPointerUp);
    window.removeEventListener('mousemove', this.boundMouseMoveLocked);
    window.removeEventListener('wheel', this.boundWheel);
    window.removeEventListener('blur', this.boundBlur);
  }
}
