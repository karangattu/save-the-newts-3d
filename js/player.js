import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { MobileTouchController } from './mobileControls.js';

const GAMEPAD_DEAD_ZONE = 0.15;
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();

export class Player {
    constructor(camera, scene, roadBounds, isMobile = false) {
        this.camera = camera;
        this.scene = scene;
        this.roadBounds = roadBounds;
        this.isMobile = isMobile;

        this.moveForward = false;
        this.moveBackward = false;
        this.moveLeft = false;
        this.moveRight = false;

        this.joystickInput = { x: 0, y: 0 };

        this.velocity = new THREE.Vector3();
        this.direction = new THREE.Vector3();

        this.speed = 5.0;
        this.playerHeight = 1.7;
        this.collisionRadius = 0.5;
        this.nearMissRadius = 1.5;

        this.minPitch = -1.32;
        this.maxPitch = 1.15;
        this.lookInertiaYaw = 0;
        this.quickTurnRemaining = 0;
        this.quickTurnElapsed = 0;
        this.quickTurnDuration = 0.22;
        this.quickTurnApplied = 0;
        this.mobileController = null;
        this.euler = new THREE.Euler(0, 0, 0, 'YXZ');

        this.gamepadIndex = -1;
        this.gamepadLookX = 0;
        this.gamepadLookY = 0;
        this.gamepadMoveX = 0;
        this.gamepadMoveY = 0;
        this.gamepadFlashlightPressed = false;
        this.gamepadLookSensitivity = 2.5;

        this.camera.rotation.order = 'YXZ';
        this.camera.up.set(0, 1, 0);

        if (!isMobile) {
            this.controls = new PointerLockControls(camera, document.body);
            this.controls.minPolarAngle = 0.08;
            this.controls.maxPolarAngle = Math.PI - 0.08;
        }

        this.initGamepadListeners();
        this.init();
    }

    init() {
        // Keyboard controls
        document.addEventListener('keydown', (e) => this.onKeyDown(e));
        document.addEventListener('keyup', (e) => this.onKeyUp(e));

        // Set initial position
        this.camera.position.set(0, this.playerHeight, 0);

        // Mobile touch controls
        if (this.isMobile) {
            this.setupMobileControls();
        }
    }

    initGamepadListeners() {
        window.addEventListener('gamepadconnected', (e) => {
            this.gamepadIndex = e.gamepad.index;
        });
        window.addEventListener('gamepaddisconnected', (e) => {
            if (this.gamepadIndex === e.gamepad.index) {
                this.gamepadIndex = -1;
                this.gamepadMoveX = 0;
                this.gamepadMoveY = 0;
                this.gamepadLookX = 0;
                this.gamepadLookY = 0;
            }
        });
    }

    pollGamepad(deltaTime) {
        if (this.gamepadIndex < 0) return;
        const gamepads = navigator.getGamepads();
        const gp = gamepads[this.gamepadIndex];
        if (!gp) return;

        const applyDeadZone = (v) => Math.abs(v) < GAMEPAD_DEAD_ZONE ? 0 : v;

        this.gamepadLookX = applyDeadZone(gp.axes[0]);
        this.gamepadLookY = applyDeadZone(gp.axes[1]);
        this.gamepadMoveX = applyDeadZone(gp.axes[2]);
        this.gamepadMoveY = applyDeadZone(gp.axes[3]);

        if (this.gamepadLookX !== 0 || this.gamepadLookY !== 0) {
            this.euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
            this.euler.y -= this.gamepadLookX * this.gamepadLookSensitivity * deltaTime;
            this.euler.x -= this.gamepadLookY * this.gamepadLookSensitivity * deltaTime;
            const maxPitch = Math.PI / 2 - 0.05;
            this.euler.x = Math.max(-maxPitch, Math.min(maxPitch, this.euler.x));
            this.euler.z = 0;
            this.camera.quaternion.setFromEuler(this.euler);
        }

        const aButton = gp.buttons[0];
        if (aButton && aButton.pressed) {
            if (!this.gamepadFlashlightPressed) {
                this.gamepadFlashlightPressed = true;
                if (this.onFlashlightToggle) this.onFlashlightToggle();
            }
        } else {
            this.gamepadFlashlightPressed = false;
        }
    }

    setupMobileControls() {
        const surface = document.getElementById('touch-surface');
        if (!surface) return;
        const joystickContainer = document.getElementById('joystick-container');
        const joystickKnob = document.getElementById('joystick-knob');

        this.mobileController = new MobileTouchController({
            surface,
            joystickContainer,
            lookContainer: document.getElementById('look-container'),
            lookKnob: document.getElementById('look-knob'),
            joystickKnob,
            onMove: (x, y) => {
                this.joystickInput.x = x;
                this.joystickInput.y = y;
            },
            onLookStart: () => {
                this.lookInertiaYaw = 0;
                this.cancelQuickTurn();
            },
            onLook: (deltaYaw, deltaPitch) => {
                this.applyTouchLook(deltaYaw, deltaPitch);
            },
            onLookEnd: (inertiaYaw) => {
                this.lookInertiaYaw = inertiaYaw;
            }
        });
    }

    applyTouchLook(deltaYaw, deltaPitch) {
        this.euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
        this.euler.y += deltaYaw;
        this.euler.x = Math.max(this.minPitch, Math.min(this.maxPitch, this.euler.x + deltaPitch));
        this.euler.z = 0;
        this.camera.quaternion.setFromEuler(this.euler);
    }

    triggerQuickTurn() {
        if (this.quickTurnRemaining > 0 && this.quickTurnElapsed < 0.14) return false;
        this.lookInertiaYaw = 0;
        this.quickTurnRemaining = Math.PI;
        this.quickTurnElapsed = 0;
        this.quickTurnApplied = 0;
        return true;
    }

    cancelQuickTurn() {
        this.quickTurnRemaining = 0;
        this.quickTurnElapsed = 0;
        this.quickTurnApplied = 0;
    }

    resetTouchState() {
        this.lookInertiaYaw = 0;
        this.cancelQuickTurn();
        this.joystickInput.x = 0;
        this.joystickInput.y = 0;
        if (this.mobileController) {
            this.mobileController.reset();
        }
    }

    onKeyDown(event) {
        switch (event.code) {
            case 'KeyW':
            case 'ArrowUp':
                this.moveForward = true;
                break;
            case 'KeyS':
            case 'ArrowDown':
                this.moveBackward = true;
                break;
            case 'KeyA':
            case 'ArrowLeft':
                this.moveLeft = true;
                break;
            case 'KeyD':
            case 'ArrowRight':
                this.moveRight = true;
                break;
            case 'KeyF':
                // Flashlight toggle - will be handled by game
                if (this.onFlashlightToggle) {
                    this.onFlashlightToggle();
                }
                break;
        }
    }

    setFlashlightToggleCallback(callback) {
        this.onFlashlightToggle = callback;
    }

    onKeyUp(event) {
        switch (event.code) {
            case 'KeyW':
            case 'ArrowUp':
                this.moveForward = false;
                break;
            case 'KeyS':
            case 'ArrowDown':
                this.moveBackward = false;
                break;
            case 'KeyA':
            case 'ArrowLeft':
                this.moveLeft = false;
                break;
            case 'KeyD':
            case 'ArrowRight':
                this.moveRight = false;
                break;
        }
    }

    lock() {
        if (this.controls) {
            // Three's lock() discards the promise. Let the game handle denial.
            return this.controls.domElement.requestPointerLock();
        }
    }

    unlock() {
        if (this.controls) {
            this.controls.unlock();
        }
    }

    isLocked() {
        // On mobile, always return true when playing
        if (this.isMobile) return true;
        return this.controls ? this.controls.isLocked : false;
    }

    getPosition() {
        return this.camera.position;
    }

    getCollisionBox() {
        const pos = this.getPosition();
        return {
            minX: pos.x - this.collisionRadius,
            maxX: pos.x + this.collisionRadius,
            minZ: pos.z - this.collisionRadius,
            maxZ: pos.z + this.collisionRadius
        };
    }

    getNearMissBox() {
        const pos = this.getPosition();
        return {
            minX: pos.x - this.nearMissRadius,
            maxX: pos.x + this.nearMissRadius,
            minZ: pos.z - this.nearMissRadius,
            maxZ: pos.z + this.nearMissRadius
        };
    }

    enforceUprightOrientation() {
        if (!this.camera) return;
        const maxPitch = Math.PI / 2 - 0.05;
        this.camera.rotation.x = Math.max(-maxPitch, Math.min(maxPitch, this.camera.rotation.x));
        this.camera.rotation.z = Math.max(-0.15, Math.min(0.15, this.camera.rotation.z));
        this.camera.rotation.order = 'YXZ';
        this.camera.up.set(0, 1, 0);
    }

    update(deltaTime) {
        this.enforceUprightOrientation();
        this.pollGamepad(deltaTime);

        if (!this.isMobile && !this.controls.isLocked && this.gamepadIndex < 0) return false;

        if (!this.quickTurnRemaining) this.mobileController?.update(deltaTime);
        if (this.quickTurnRemaining > 0) {
            this.quickTurnElapsed += deltaTime;
            const t = Math.min(1, this.quickTurnElapsed / this.quickTurnDuration);
            const eased = 1 - Math.pow(1 - t, 3);
            const targetApplied = Math.PI * eased;
            const stepYaw = targetApplied - this.quickTurnApplied;
            this.quickTurnApplied = targetApplied;
            this.applyTouchLook(stepYaw, 0);
            if (t >= 1) {
                this.cancelQuickTurn();
            }
        } else if (Math.abs(this.lookInertiaYaw) > 0.02) {
            this.applyTouchLook(this.lookInertiaYaw * deltaTime, 0);
            this.lookInertiaYaw *= Math.exp(-13 * deltaTime);
            if (Math.abs(this.lookInertiaYaw) <= 0.02) {
                this.lookInertiaYaw = 0;
            }
        }

        this.direction.z = Number(this.moveForward) - Number(this.moveBackward);
        this.direction.x = Number(this.moveRight) - Number(this.moveLeft);

        if (this.isMobile) {
            if (this.joystickInput.x !== 0) this.direction.x = this.joystickInput.x;
            if (this.joystickInput.y !== 0) this.direction.z = this.joystickInput.y;
        }

        if (this.gamepadIndex >= 0) {
            if (this.gamepadMoveX !== 0) this.direction.x = this.gamepadMoveX;
            if (this.gamepadMoveY !== 0) this.direction.z = -this.gamepadMoveY;
        }

        const directionLengthSq = this.direction.lengthSq();
        const isMoving = directionLengthSq > 0.0025;

        if (directionLengthSq > 1) {
            this.direction.multiplyScalar(1 / Math.sqrt(directionLengthSq));
        }

        const targetVx = -this.direction.x * this.speed;
        const targetVz = -this.direction.z * this.speed;
        const responsiveness = isMoving ? (this.isMobile ? 14 : 10) : (this.isMobile ? 18 : 10);
        const blend = 1 - Math.exp(-responsiveness * deltaTime);
        this.velocity.x += (targetVx - this.velocity.x) * blend;
        this.velocity.z += (targetVz - this.velocity.z) * blend;

        if (!isMoving) {
            if (Math.abs(this.velocity.x) < 0.01) this.velocity.x = 0;
            if (Math.abs(this.velocity.z) < 0.01) this.velocity.z = 0;
        }

        if (this.isMobile || (this.gamepadIndex >= 0 && (!this.controls || !this.controls.isLocked))) {
            this.euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
            const yaw = this.euler.y;
            const sinYaw = Math.sin(yaw);
            const cosYaw = Math.cos(yaw);
            _forward.set(-sinYaw, 0, -cosYaw);
            _right.set(cosYaw, 0, -sinYaw);

            this.camera.position.addScaledVector(_forward, -this.velocity.z * deltaTime);
            this.camera.position.addScaledVector(_right, -this.velocity.x * deltaTime);
        } else if (this.controls) {
            this.controls.moveRight(-this.velocity.x * deltaTime);
            this.controls.moveForward(-this.velocity.z * deltaTime);
        }

        const pos = this.camera.position;
        if (this.roadBounds.constrain) {
            pos.y = this.playerHeight + this.roadBounds.constrain(pos);
        } else {
            pos.x = THREE.MathUtils.clamp(pos.x, this.roadBounds.minX, this.roadBounds.maxX);
            pos.z = THREE.MathUtils.clamp(pos.z, this.roadBounds.minZ, this.roadBounds.maxZ);
            pos.y = this.playerHeight;
        }

        const maxPitch = Math.PI / 2 - 0.05;
        this.camera.rotation.x = Math.max(-maxPitch, Math.min(maxPitch, this.camera.rotation.x));
        this.camera.rotation.z = Math.max(-0.15, Math.min(0.15, this.camera.rotation.z));
        this.camera.rotation.order = 'YXZ';

        return isMoving;
    }

    reset() {
        this.camera.position.set(0, this.playerHeight, 0);
        // Keep nearby crossings above the thumb controls on narrow screens.
        const portrait = this.isMobile && window.innerHeight > window.innerWidth;
        this.camera.rotation.set(portrait ? -0.29 : -0.18, 0, 0);
        this.camera.rotation.order = 'YXZ';
        this.camera.up.set(0, 1, 0);
        this.stopMoving();
    }

    stopMoving() {
        this.velocity.set(0, 0, 0);
        this.moveForward = false;
        this.moveBackward = false;
        this.moveLeft = false;
        this.moveRight = false;
        this.resetTouchState();
    }
}
