/**
 * SCORCHLINE — Unified Input Abstraction Layer
 * Combines Keyboard (WASD + Arrows), Gamepad API (deadzone + haptics),
 * and virtual Touch controls with 150 ms edge-action buffering.
 */

import { INPUT_BUFFER_MS } from './constants';
import { clamp, clamp01 } from './math';
import type { ActiveInputDevice, InputState, TouchControlState } from './types';

type BufferedAction =
  | 'shuntLeft'
  | 'shuntRight'
  | 'harpoon'
  | 'cycleCamera'
  | 'resetCar'
  | 'pause'
  | 'muteToggle'
  | 'skipIntro';

const GAMEPAD_STICK_DEADZONE = 0.12;
const GAMEPAD_TRIGGER_DEADZONE = 0.05;
const STEER_RISE_RATE = 6.5;
const STEER_RETURN_RATE = 9.5;
const PREVENT_DEFAULT_CODES = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'Tab',
]);

export class InputManager {
  private readonly keys = new Set<string>();
  private readonly bufferExpiresAt: Record<BufferedAction, number> = {
    shuntLeft: 0,
    shuntRight: 0,
    harpoon: 0,
    cycleCamera: 0,
    resetCar: 0,
    pause: 0,
    muteToggle: 0,
    skipIntro: 0,
  };
  private readonly prevPadButtons = new Map<number, boolean>();
  private readonly touch: TouchControlState = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
    shuntLeft: false,
    shuntRight: false,
    harpoon: false,
  };

  private smoothedSteer = 0;
  private activeDevice: ActiveInputDevice = 'keyboard';
  private attached = false;
  private onUserGesture?: () => void;

  private readonly state: InputState = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
    shuntLeft: false,
    shuntRight: false,
    harpoon: false,
    horn: false,
    lookBack: false,
    cycleCamera: false,
    resetCar: false,
    pause: false,
    muteToggle: false,
    skipIntro: false,
    activeDevice: 'keyboard',
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (PREVENT_DEFAULT_CODES.has(e.code)) {
      e.preventDefault();
    }
    this.notifyGesture();
    if (!e.repeat) {
      this.activeDevice = 'keyboard';
      const now = this.nowMs();
      switch (e.code) {
        case 'KeyQ':
          this.bufferAction('shuntLeft', now);
          break;
        case 'KeyE':
          this.bufferAction('shuntRight', now);
          break;
        case 'KeyF':
          this.bufferAction('harpoon', now);
          break;
        case 'Space':
        case 'Enter':
          this.bufferAction('skipIntro', now);
          break;
        case 'KeyC':
          this.bufferAction('cycleCamera', now);
          break;
        case 'KeyR':
          this.bufferAction('resetCar', now);
          break;
        case 'Escape':
        case 'KeyP':
          this.bufferAction('pause', now);
          break;
        case 'KeyM':
          this.bufferAction('muteToggle', now);
          break;
        default:
          break;
      }
    }
    this.keys.add(e.code);
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly handleBlur = (): void => {
    this.keys.clear();
    this.touch.throttle = 0;
    this.touch.brake = 0;
    this.touch.steer = 0;
    this.touch.handbrake = false;
    this.touch.nitro = false;
    this.touch.shuntLeft = false;
    this.touch.shuntRight = false;
    this.touch.harpoon = false;
  };

  private readonly handlePointerDown = (e: PointerEvent): void => {
    this.notifyGesture();
    if (e.button === 2 && e.target instanceof HTMLCanvasElement) {
      this.activeDevice = 'keyboard';
      this.bufferAction('harpoon', this.nowMs());
    }
  };

  private readonly handleContextMenu = (e: MouseEvent): void => {
    if (e.target instanceof HTMLCanvasElement) {
      e.preventDefault();
    }
  };

  constructor(options?: { autoAttach?: boolean; onUserGesture?: () => void }) {
    this.onUserGesture = options?.onUserGesture;
    if (options?.autoAttach !== false) {
      this.attach();
    }
  }

  attach(): void {
    if (this.attached || typeof window === 'undefined') return;
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('pointerdown', this.handlePointerDown, { passive: true });
    window.addEventListener('contextmenu', this.handleContextMenu);
    this.attached = true;
  }

  dispose(): void {
    if (!this.attached || typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    this.keys.clear();
    this.attached = false;
  }

  setOnUserGesture(cb?: () => void): void {
    this.onUserGesture = cb;
  }

  setTouchState(partial: Partial<TouchControlState>): void {
    this.activeDevice = 'touch';
    const now = this.nowMs();
    if (partial.shuntLeft && !this.touch.shuntLeft) this.bufferAction('shuntLeft', now);
    if (partial.shuntRight && !this.touch.shuntRight) this.bufferAction('shuntRight', now);
    if (partial.harpoon && !this.touch.harpoon) this.bufferAction('harpoon', now);
    Object.assign(this.touch, partial);
  }

  triggerAction(action: BufferedAction): void {
    this.bufferAction(action, this.nowMs());
  }

  /**
   * Poll all input devices once per visual frame.
   * Edge-triggered actions remain buffered for 150 ms until consumed via consumeAction().
   */
  poll(dtSec: number): InputState {
    const dt = clamp(dtSec, 0, 0.05);
    const now = this.nowMs();

    // 1. Keyboard raw state
    let kbThrottle = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    let kbBrake = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const kbLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const kbRight = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const kbRawSteer = kbRight - kbLeft;
    const kbHandbrake = this.keys.has('Space');
    const kbNitro =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('KeyN');
    const kbLookBack = this.keys.has('KeyB') || this.keys.has('Tab') || this.keys.has('KeyV');
    const kbHorn = this.keys.has('KeyH');

    // Smooth digital keyboard steering (rise 6.5/s, return 9.5/s)
    const rate =
      kbRawSteer !== 0 && Math.sign(kbRawSteer) === Math.sign(this.smoothedSteer || kbRawSteer)
        ? STEER_RISE_RATE
        : STEER_RETURN_RATE;
    const maxStep = rate * dt;
    const delta = kbRawSteer - this.smoothedSteer;
    if (Math.abs(delta) <= maxStep) {
      this.smoothedSteer = kbRawSteer;
    } else {
      this.smoothedSteer += Math.sign(delta) * maxStep;
    }

    // 2. Gamepad API polling
    let padThrottle = 0;
    let padBrake = 0;
    let padSteer = 0;
    let padHandbrake = false;
    let padNitro = false;
    let padLookBack = false;
    const pad = this.readFirstGamepad();
    if (pad) {
      const rawAxis = pad.axes[0] ?? 0;
      padSteer = this.applyDeadzone(rawAxis, GAMEPAD_STICK_DEADZONE);
      padThrottle = this.applyTriggerDeadzone(pad.buttons[7]?.value ?? 0);
      padBrake = this.applyTriggerDeadzone(pad.buttons[6]?.value ?? 0);
      padHandbrake = Boolean(pad.buttons[1]?.pressed); // B
      padNitro = Boolean(pad.buttons[0]?.pressed); // A
      padLookBack = Boolean(pad.buttons[11]?.pressed); // RS click

      if (
        padThrottle > 0.05 ||
        padBrake > 0.05 ||
        Math.abs(padSteer) > 0.05 ||
        padHandbrake ||
        padNitro
      ) {
        this.activeDevice = 'gamepad';
      }

      this.edgePadButton(pad, 4, 'shuntLeft', now); // LB
      this.edgePadButton(pad, 5, 'shuntRight', now); // RB
      this.edgePadButton(pad, 2, 'harpoon', now); // X
      this.edgePadButton(pad, 3, 'cycleCamera', now); // Y
      this.edgePadButton(pad, 8, 'resetCar', now); // View / Select
      this.edgePadButton(pad, 9, 'pause', now); // Menu / Start
      this.edgePadButton(pad, 0, 'skipIntro', now); // A skip intro
    }

    // 3. Merge Keyboard + Gamepad + Touch
    const throttle = clamp01(Math.max(kbThrottle, padThrottle, this.touch.throttle));
    const brake = clamp01(Math.max(kbBrake, padBrake, this.touch.brake));
    let steer = this.smoothedSteer;
    if (Math.abs(padSteer) > Math.abs(steer)) steer = padSteer;
    if (Math.abs(this.touch.steer) > Math.abs(steer)) steer = clamp(this.touch.steer, -1, 1);

    this.state.throttle = throttle;
    this.state.brake = brake;
    this.state.steer = clamp(steer, -1, 1);
    this.state.handbrake = kbHandbrake || padHandbrake || this.touch.handbrake;
    this.state.nitro = kbNitro || padNitro || this.touch.nitro;
    this.state.horn = kbHorn;
    this.state.lookBack = kbLookBack || padLookBack;
    this.state.shuntLeft = this.isBuffered('shuntLeft', now);
    this.state.shuntRight = this.isBuffered('shuntRight', now);
    this.state.harpoon = this.isBuffered('harpoon', now);
    this.state.cycleCamera = this.isBuffered('cycleCamera', now);
    this.state.resetCar = this.isBuffered('resetCar', now);
    this.state.pause = this.isBuffered('pause', now);
    this.state.muteToggle = this.isBuffered('muteToggle', now);
    this.state.skipIntro = this.isBuffered('skipIntro', now);
    this.state.activeDevice = this.activeDevice;

    return this.state;
  }

  peek(): InputState {
    return this.state;
  }

  /** Returns true and clears the 150 ms buffer for the requested action. */
  consumeAction(action: BufferedAction): boolean {
    const now = this.nowMs();
    if (this.bufferExpiresAt[action] >= now && this.bufferExpiresAt[action] > 0) {
      this.bufferExpiresAt[action] = 0;
      this.state[action] = false;
      return true;
    }
    return false;
  }

  clearBuffers(): void {
    this.bufferExpiresAt.shuntLeft = 0;
    this.bufferExpiresAt.shuntRight = 0;
    this.bufferExpiresAt.harpoon = 0;
    this.bufferExpiresAt.cycleCamera = 0;
    this.bufferExpiresAt.resetCar = 0;
    this.bufferExpiresAt.pause = 0;
    this.bufferExpiresAt.muteToggle = 0;
    this.bufferExpiresAt.skipIntro = 0;
    this.state.shuntLeft = false;
    this.state.shuntRight = false;
    this.state.harpoon = false;
    this.state.cycleCamera = false;
    this.state.resetCar = false;
    this.state.pause = false;
    this.state.muteToggle = false;
    this.state.skipIntro = false;
  }

  /** Safe optional gamepad haptic rumble for impacts/boosts. */
  triggerRumble(strongMagnitude: number, weakMagnitude: number, durationMs: number): void {
    const pad = this.readFirstGamepad() as
      | (Gamepad & {
          vibrationActuator?: {
            playEffect?: (
              type: string,
              params: {
                startDelay: number;
                duration: number;
                strongMagnitude: number;
                weakMagnitude: number;
              },
            ) => Promise<unknown>;
          };
        })
      | null;
    const actuator = pad?.vibrationActuator;
    if (!actuator?.playEffect) return;
    try {
      void actuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: clamp(durationMs, 20, 600),
        strongMagnitude: clamp01(strongMagnitude),
        weakMagnitude: clamp01(weakMagnitude),
      });
    } catch {
      // Ignore unsupported haptic implementations silently.
    }
  }

  private bufferAction(action: BufferedAction, now: number): void {
    this.bufferExpiresAt[action] = now + INPUT_BUFFER_MS;
  }

  private isBuffered(action: BufferedAction, now: number): boolean {
    return this.bufferExpiresAt[action] > 0 && this.bufferExpiresAt[action] >= now;
  }

  private readFirstGamepad(): Gamepad | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    try {
      const pads = navigator.getGamepads();
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        if (p && p.connected) return p;
      }
    } catch {
      return null;
    }
    return null;
  }

  private edgePadButton(pad: Gamepad, idx: number, action: BufferedAction, now: number): void {
    const pressed = Boolean(pad.buttons[idx]?.pressed);
    const prev = this.prevPadButtons.get(idx) ?? false;
    if (pressed && !prev) {
      this.activeDevice = 'gamepad';
      this.bufferAction(action, now);
    }
    this.prevPadButtons.set(idx, pressed);
  }

  private applyDeadzone(val: number, deadzone: number): number {
    const abs = Math.abs(val);
    if (abs <= deadzone) return 0;
    return Math.sign(val) * clamp01((abs - deadzone) / (1 - deadzone));
  }

  private applyTriggerDeadzone(val: number): number {
    return this.applyDeadzone(clamp01(val), GAMEPAD_TRIGGER_DEADZONE);
  }

  private nowMs(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  private notifyGesture(): void {
    if (this.onUserGesture) {
      this.onUserGesture();
    }
  }
}
