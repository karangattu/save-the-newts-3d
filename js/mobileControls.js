const TARGET_PORTRAIT_HFOV_RAD = (72 * Math.PI) / 180;
const HALF_TAN_HFOV = Math.tan(TARGET_PORTRAIT_HFOV_RAD * 0.5);
const RAD_TO_DEG = 180 / Math.PI;
const ZERO_JOYSTICK = Object.freeze({ x: 0, y: 0, knobX: 0, knobY: 0, magnitude: 0 });

export function computeResponsiveFov(width, height, baseFov = 75) {
    if (!width || !height || width >= height) return baseFov;
    const aspect = Math.max(0.35, width / height);
    const vFov = 2 * Math.atan(HALF_TAN_HFOV / aspect) * RAD_TO_DEG;
    return Math.max(baseFov, Math.min(100, vFov));
}

export function classifyTouchZone(x, y, width, height) {
    if (width >= height) {
        return x < width * 0.45 ? 'move' : 'look';
    }
    return x < width * 0.48 && y >= height * 0.4 ? 'move' : 'look';
}

export function getJoystickMaxRadius(width, height) {
    return Math.max(42, Math.min(56, Math.min(width, height) * 0.135));
}

export function computeJoystickState(dx, dy, maxRadius, deadZone = 0.11, curve = 1.35) {
    const rawDist = Math.hypot(dx, dy);
    if (rawDist === 0 || maxRadius <= 0) {
        return { ...ZERO_JOYSTICK };
    }
    const nx = dx / rawDist;
    const ny = dy / rawDist;
    const clampedDist = Math.min(rawDist, maxRadius);
    const knobX = nx * clampedDist;
    const knobY = ny * clampedDist;
    const rawNorm = clampedDist / maxRadius;
    if (rawNorm <= deadZone) {
        return { x: 0, y: 0, knobX, knobY, magnitude: 0 };
    }
    const scaled = (rawNorm - deadZone) / (1 - deadZone);
    const magnitude = Math.pow(scaled, curve);
    return {
        x: nx * magnitude,
        y: -ny * magnitude,
        knobX,
        knobY,
        magnitude
    };
}

export function computeTouchLookDelta(dx, dy, dtMs, viewportWidth, viewportHeight) {
    const maxSpike = Math.max(viewportWidth || 0, viewportHeight || 0, 320) * 0.45;
    const cdx = Math.max(-maxSpike, Math.min(maxSpike, dx));
    const cdy = Math.max(-maxSpike, Math.min(maxSpike, dy));
    const minDim = Math.max(320, Math.min(640, Math.min(viewportWidth || 390, viewportHeight || 844)));
    const baseYawPerPx = (Math.PI * 1.05) / minDim;
    const basePitchPerPx = baseYawPerPx * 0.58;
    const dtSec = dtMs > 0 ? Math.max(0.004, Math.min(0.05, dtMs / 1000)) : 0.016;
    const speedNorm = (Math.hypot(cdx, cdy) / dtSec) / minDim;
    const t = Math.max(0, Math.min(1, (speedNorm - 0.7) / 2.3));
    const s = t * t * (3 - 2 * t);
    const yawGain = 1 + s * 1.15;
    const pitchGain = 1 + s * 0.25;
    const pitchDamp = Math.abs(cdx) > Math.abs(cdy) * 2.2 ? 0.55 : 1;
    const deltaYaw = -cdx * baseYawPerPx * yawGain;
    const deltaPitch = -cdy * basePitchPerPx * pitchGain * pitchDamp;
    return {
        deltaYaw,
        deltaPitch,
        yawVelocity: deltaYaw / dtSec
    };
}

// Use the rendered disk for hit testing, including the device's safe area.
// Outside the disks, keep the floating stick and direct camera swipes.
function hitStick(element, touch) {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    const radius = rect.width / 2;
    const originX = rect.left + radius;
    const originY = rect.top + radius;
    if (!radius || Math.hypot(touch.clientX - originX, touch.clientY - originY) > radius) return null;
    return { originX, originY, maxRadius: radius * 0.72 };
}

export class MobileTouchController {
    constructor({
        surface,
        joystickContainer = null,
        lookContainer = null,
        lookKnob = null,
        joystickKnob = null,
        onMove = () => {},
        onLook = () => {},
        onLookStart = () => {},
        onLookEnd = () => {}
    }) {
        this.surface = surface;
        this.joystickContainer = joystickContainer;
        this.lookContainer = lookContainer;
        this.lookKnob = lookKnob;
        this.joystickKnob = joystickKnob;
        this.onMove = onMove;
        this.onLook = onLook;
        this.onLookStart = onLookStart;
        this.onLookEnd = onLookEnd;

        this.moveTouch = null;
        this.lookTouch = null;

        this.handleTouchStart = this.onTouchStart.bind(this);
        this.handleTouchMove = this.onTouchMove.bind(this);
        this.handleTouchEnd = this.onTouchEnd.bind(this);
        this.handleBlur = () => this.reset();

        if (this.surface) {
            this.surface.addEventListener('touchstart', this.handleTouchStart, { passive: false });
            this.surface.addEventListener('touchmove', this.handleTouchMove, { passive: false });
            this.surface.addEventListener('touchend', this.handleTouchEnd);
            this.surface.addEventListener('touchcancel', this.handleTouchEnd);
        }
        window.addEventListener('blur', this.handleBlur);
    }

    getViewport() {
        return {
            width: window.innerWidth || (this.surface ? this.surface.clientWidth : 0) || 390,
            height: window.innerHeight || (this.surface ? this.surface.clientHeight : 0) || 844
        };
    }

    clampAnchor(x, y, maxRadius, width, height) {
        const pad = maxRadius + 10;
        const maxX = Math.max(pad, width - pad);
        const maxY = Math.max(pad, height - pad);
        return {
            x: Math.max(pad, Math.min(maxX, x)),
            y: Math.max(pad, Math.min(maxY, y))
        };
    }

    positionJoystick(x, y) {
        if (!this.joystickContainer) return;
        this.joystickContainer.style.left = `${x}px`;
        this.joystickContainer.style.top = `${y}px`;
    }

    setKnobTransform(x, y) {
        if (!this.joystickKnob) return;
        this.joystickKnob.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }

    onTouchStart(event) {
        if (event.target && event.target.closest && event.target.closest('button')) return;
        event.preventDefault();
        const { width, height } = this.getViewport();
        const now = performance.now();
        const changed = event.changedTouches;

        for (let i = 0; i < changed.length; i++) {
            const touch = changed[i];
            const zone = classifyTouchZone(touch.clientX, touch.clientY, width, height);
            if (zone === 'move' && !this.moveTouch) {
                const stick = width < height && hitStick(this.joystickContainer, touch);
                if (stick) {
                    this.moveTouch = { id: touch.identifier, fixed: true, ...stick };
                    this.joystickContainer.classList.add('engaged');
                    this.updateMove(touch, width, height);
                } else {
                    const maxRadius = getJoystickMaxRadius(width, height);
                    const anchor = this.clampAnchor(touch.clientX, touch.clientY, maxRadius, width, height);
                    this.moveTouch = { id: touch.identifier, originX: anchor.x, originY: anchor.y, maxRadius };
                    this.joystickContainer?.classList.add('active');
                    this.positionJoystick(anchor.x, anchor.y);
                    this.setKnobTransform(0, 0);
                    this.onMove(0, 0);
                }
            } else if (!this.lookTouch && this.moveTouch?.id !== touch.identifier) {
                const stick = hitStick(this.lookContainer, touch);
                this.onLookStart();
                if (stick) {
                    this.lookTouch = { id: touch.identifier, stick };
                    this.lookContainer.classList.add('engaged');
                    this.updateLookStick(touch);
                } else {
                    this.lookTouch = {
                        id: touch.identifier,
                        lastX: touch.clientX,
                        lastY: touch.clientY,
                        lastTime: now,
                        emaYawVel: 0
                    };
                }
            }
        }
    }

    updateLookStick(touch) {
        const { stick } = this.lookTouch;
        const state = computeJoystickState(touch.clientX - stick.originX, touch.clientY - stick.originY,
            stick.maxRadius, 0.16, 1.6);
        stick.x = state.x;
        stick.y = state.y;
        if (this.lookKnob) this.lookKnob.style.transform = `translate3d(${state.knobX}px, ${state.knobY}px, 0)`;
    }

    // A held stick supplies angular velocity, even with no new touch events.
    update(deltaTime) {
        const stick = this.lookTouch?.stick;
        if (!stick || (!stick.x && !stick.y)) return;
        const pitchGain = Math.abs(stick.y) < Math.abs(stick.x) * 0.22 ? 0 : 1.45;
        this.onLook(-stick.x * 2.7 * deltaTime, stick.y * pitchGain * deltaTime);
    }

    updateMove(touch, width, height) {
        const stick = this.moveTouch;
        let dx = touch.clientX - stick.originX;
        let dy = touch.clientY - stick.originY;
        const dist = Math.hypot(dx, dy);
        if (!stick.fixed && dist > stick.maxRadius * 1.12) {
            const scale = stick.maxRadius / dist;
            const anchor = this.clampAnchor(
                touch.clientX - dx * scale, touch.clientY - dy * scale, stick.maxRadius, width, height
            );
            stick.originX = anchor.x;
            stick.originY = anchor.y;
            this.positionJoystick(anchor.x, anchor.y);
            dx = touch.clientX - anchor.x;
            dy = touch.clientY - anchor.y;
        }
        const state = computeJoystickState(dx, dy, stick.maxRadius);
        this.setKnobTransform(state.knobX, state.knobY);
        this.onMove(state.x, state.y);
    }

    onTouchMove(event) {
        if (!this.moveTouch && !this.lookTouch) return;
        event.preventDefault();
        const { width, height } = this.getViewport();
        const now = performance.now();
        const changed = event.changedTouches;

        for (let i = 0; i < changed.length; i++) {
            const touch = changed[i];
            if (this.moveTouch && touch.identifier === this.moveTouch.id) {
                this.updateMove(touch, width, height);
            } else if (this.lookTouch && touch.identifier === this.lookTouch.id) {
                if (this.lookTouch.stick) {
                    this.updateLookStick(touch);
                    continue;
                }
                const dx = touch.clientX - this.lookTouch.lastX;
                const dy = touch.clientY - this.lookTouch.lastY;
                const dtMs = now - this.lookTouch.lastTime;
                const result = computeTouchLookDelta(dx, dy, dtMs, width, height);
                this.lookTouch.emaYawVel = this.lookTouch.emaYawVel * 0.55 + result.yawVelocity * 0.45;
                this.lookTouch.lastX = touch.clientX;
                this.lookTouch.lastY = touch.clientY;
                this.lookTouch.lastTime = now;
                this.onLook(result.deltaYaw, result.deltaPitch);
            }
        }
    }

    onTouchEnd(event) {
        const now = performance.now();
        const isCancel = event.type === 'touchcancel';
        const changed = event.changedTouches;

        for (let i = 0; i < changed.length; i++) {
            const touch = changed[i];
            if (this.moveTouch && touch.identifier === this.moveTouch.id) {
                this.releaseMove();
            } else if (this.lookTouch && touch.identifier === this.lookTouch.id) {
                if (this.lookTouch.stick) {
                    this.releaseLook();
                    continue;
                }
                const dt = now - this.lookTouch.lastTime;
                const vel = this.lookTouch.emaYawVel;
                this.lookTouch = null;
                if (!isCancel && dt <= 80 && Math.abs(vel) > 1.8) {
                    const inertia = Math.max(-5.5, Math.min(5.5, vel * 0.32));
                    this.onLookEnd(inertia);
                } else {
                    this.onLookEnd(0);
                }
            }
        }

        if (event.touches && event.touches.length === 0 && (this.moveTouch || this.lookTouch)) {
            this.reset();
        }
    }

    releaseMove() {
        this.moveTouch = null;
        if (this.joystickContainer) {
            this.joystickContainer.classList.remove('active', 'engaged');
            this.joystickContainer.style.left = '';
            this.joystickContainer.style.top = '';
        }
        this.setKnobTransform(0, 0);
        this.onMove(0, 0);
    }

    releaseLook() {
        this.lookTouch = null;
        this.lookContainer?.classList.remove('engaged');
        if (this.lookKnob) this.lookKnob.style.transform = '';
        this.onLookEnd(0);
    }

    reset() {
        this.releaseMove();
        this.releaseLook();
    }

    destroy() {
        if (this.surface) {
            this.surface.removeEventListener('touchstart', this.handleTouchStart);
            this.surface.removeEventListener('touchmove', this.handleTouchMove);
            this.surface.removeEventListener('touchend', this.handleTouchEnd);
            this.surface.removeEventListener('touchcancel', this.handleTouchEnd);
        }
        window.removeEventListener('blur', this.handleBlur);
        this.reset();
    }
}
