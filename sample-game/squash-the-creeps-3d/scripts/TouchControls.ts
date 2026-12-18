import {
  Color,
  Control,
  GodotBehaviour,
  InputEvent,
  InputEventMouse,
  InputEventMouseButton,
  InputEventMouseMotion,
  InputEventScreenDrag,
  InputEventScreenTouch,
  Panel,
  Vector2,
  gdclass,
  gdnode,
} from "godottsx/godot";

/**
 * Shared virtual input state for mobile touch / mouse-drag play on phones & mini-games.
 * Keeps desktop keyboard (WASD / Arrow / Space) 100% untouched while enabling full
 * multi-touch movement + jumping on WeChat, Douyin, Android, and mobile web.
 */
let virtualMoveX = 0;
let virtualMoveZ = 0;
let virtualJumpExpiresAt = 0;

export function getVirtualMoveX(): number {
  return virtualMoveX;
}

export function getVirtualMoveZ(): number {
  return virtualMoveZ;
}

export function consumeVirtualJump(): boolean {
  if (virtualJumpExpiresAt > 0 && Date.now() <= virtualJumpExpiresAt) {
    virtualJumpExpiresAt = 0;
    return true;
  }
  virtualJumpExpiresAt = 0;
  return false;
}

export function resetVirtualInput(): void {
  virtualMoveX = 0;
  virtualMoveZ = 0;
  virtualJumpExpiresAt = 0;
}

const JOYSTICK_BASE_SIZE = 148;
const JOYSTICK_KNOB_SIZE = 60;
const JOYSTICK_KNOB_REST = (JOYSTICK_BASE_SIZE - JOYSTICK_KNOB_SIZE) * 0.5;
const JOYSTICK_MAX_RADIUS = 52;
const JOYSTICK_DEADZONE = 0.14;
const JUMP_BUFFER_MS = 140;

@gdclass({ name: "TouchControls", base: "Control" })
export class TouchControls extends GodotBehaviour<Control> {
  @gdnode("JoystickBase")
  joystickBase!: Panel;

  @gdnode("JoystickBase/JoystickKnob")
  joystickKnob!: Panel;

  @gdnode("JumpButton")
  jumpButton!: Panel;

  private moveTouchIndex = -1;
  private jumpTouchIndex = -1;
  private mouseMoveActive = false;
  private mouseJumpActive = false;
  private hasReceivedTouch = false;
  private dragOriginX = 0;
  private dragOriginY = 0;

  _ready(): void {
    this.resetAll();
  }

  _exit_tree(): void {
    resetVirtualInput();
  }

  resetAll(): void {
    this.moveTouchIndex = -1;
    this.jumpTouchIndex = -1;
    this.mouseMoveActive = false;
    this.mouseJumpActive = false;
    resetVirtualInput();
    this.setKnobOffset(0, 0);
    this.setJumpHighlighted(false);
  }

  _input(event: InputEvent): void {
    if (!this.owner || !this.owner.visible) {
      return;
    }
    const cls = typeof event.getClass === "function" ? event.getClass() : "";
    if (cls === "InputEventScreenTouch") {
      this.hasReceivedTouch = true;
      const touch = event as unknown as InputEventScreenTouch;
      const idx = Number(touch.index);
      const pos = touch.position;
      if (touch.pressed) {
        this.onPointerDown(idx, pos.x, pos.y, true);
      } else {
        this.onPointerUp(idx, true);
      }
      return;
    }
    if (cls === "InputEventScreenDrag") {
      this.hasReceivedTouch = true;
      const drag = event as unknown as InputEventScreenDrag;
      const idx = Number(drag.index);
      const pos = drag.position;
      if (idx === this.moveTouchIndex) {
        this.updateJoystick(pos.x, pos.y);
      }
      return;
    }
    // Allow mouse testing of the virtual joystick & jump button on desktop simulators when no real touch is active.
    if (this.hasReceivedTouch) {
      return;
    }
    if (cls === "InputEventMouseButton") {
      const mb = event as unknown as InputEventMouseButton & InputEventMouse;
      if (Number(mb.buttonIndex) !== 1) {
        return;
      }
      const pos = mb.position;
      if (mb.pressed) {
        this.onPointerDown(-100, pos.x, pos.y, false);
      } else {
        this.onPointerUp(-100, false);
      }
      return;
    }
    if (cls === "InputEventMouseMotion" && this.mouseMoveActive) {
      const mm = event as unknown as InputEventMouseMotion & InputEventMouse;
      const pos = mm.position;
      this.updateJoystick(pos.x, pos.y);
    }
  }

  private getViewportWidth(): number {
    const sz = this.owner.size;
    return sz && sz.x > 0 ? sz.x : 1152;
  }

  private isInsideControl(ctrl: Control | null, x: number, y: number, pad: number): boolean {
    if (!ctrl) {
      return false;
    }
    const pos = ctrl.globalPosition;
    const sz = ctrl.size;
    return x >= pos.x - pad && x <= pos.x + sz.x + pad && y >= pos.y - pad && y <= pos.y + sz.y + pad;
  }

  private onPointerDown(pointerId: number, x: number, y: number, isTouch: boolean): void {
    const halfW = this.getViewportWidth() * 0.5;
    const hitJump = isTouch
      ? x >= halfW
      : this.isInsideControl(this.jumpButton, x, y, 28);
    if (hitJump) {
      if (isTouch) {
        this.jumpTouchIndex = pointerId;
      } else {
        this.mouseJumpActive = true;
      }
      virtualJumpExpiresAt = Date.now() + JUMP_BUFFER_MS;
      this.setJumpHighlighted(true);
      return;
    }

    const hitStickArea = isTouch
      ? x < halfW
      : this.isInsideControl(this.joystickBase, x, y, 48);
    if (!hitStickArea) {
      return;
    }
    if (isTouch) {
      if (this.moveTouchIndex !== -1) {
        return;
      }
      this.moveTouchIndex = pointerId;
    } else {
      this.mouseMoveActive = true;
    }

    // Anchor around the visual joystick center if pressed inside the ring; otherwise float from press point.
    if (this.isInsideControl(this.joystickBase, x, y, 24)) {
      const basePos = this.joystickBase.globalPosition;
      const baseSz = this.joystickBase.size;
      this.dragOriginX = basePos.x + baseSz.x * 0.5;
      this.dragOriginY = basePos.y + baseSz.y * 0.5;
      this.updateJoystick(x, y);
    } else {
      this.dragOriginX = x;
      this.dragOriginY = y;
      this.updateJoystick(x, y);
    }
  }

  private onPointerUp(pointerId: number, isTouch: boolean): void {
    if (isTouch) {
      if (pointerId === this.moveTouchIndex) {
        this.moveTouchIndex = -1;
        virtualMoveX = 0;
        virtualMoveZ = 0;
        this.setKnobOffset(0, 0);
      }
      if (pointerId === this.jumpTouchIndex) {
        this.jumpTouchIndex = -1;
        this.setJumpHighlighted(false);
      }
    } else {
      if (this.mouseMoveActive) {
        this.mouseMoveActive = false;
        virtualMoveX = 0;
        virtualMoveZ = 0;
        this.setKnobOffset(0, 0);
      }
      if (this.mouseJumpActive) {
        this.mouseJumpActive = false;
        this.setJumpHighlighted(false);
      }
    }
  }

  private updateJoystick(x: number, y: number): void {
    const dx = x - this.dragOriginX;
    const dy = y - this.dragOriginY;
    const dist = Math.hypot(dx, dy);
    if (dist <= 0.001) {
      virtualMoveX = 0;
      virtualMoveZ = 0;
      this.setKnobOffset(0, 0);
      return;
    }
    const clamped = Math.min(dist, JOYSTICK_MAX_RADIUS);
    const nx = dx / dist;
    const ny = dy / dist;
    this.setKnobOffset(nx * clamped, ny * clamped);
    const strength = clamped / JOYSTICK_MAX_RADIUS;
    if (strength < JOYSTICK_DEADZONE) {
      virtualMoveX = 0;
      virtualMoveZ = 0;
    } else {
      virtualMoveX = nx;
      virtualMoveZ = ny;
    }
  }

  private setKnobOffset(offsetX: number, offsetY: number): void {
    if (!this.joystickKnob) {
      return;
    }
    this.joystickKnob.position = new Vector2(JOYSTICK_KNOB_REST + offsetX, JOYSTICK_KNOB_REST + offsetY);
  }

  private setJumpHighlighted(pressed: boolean): void {
    if (!this.jumpButton) {
      return;
    }
    this.jumpButton.modulate = pressed ? new Color(1, 1, 1, 1) : new Color(1, 1, 1, 0.82);
  }
}
