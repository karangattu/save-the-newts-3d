import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

const GAMEPAD_DEAD_ZONE = 0.15;
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

// Track the finger that began each gesture, even when another thumb is
// moving on the other control or the browser reorders its touch list.
function bindTouchControl(element, start, move, end) {
    let activeId = null;
    element.addEventListener('touchstart', event => {
        event.preventDefault();
        if (activeId !== null) return;
        const touch = event.changedTouches[0];
        activeId = touch.identifier;
        start(touch);
    }, { passive: false });

    const handleChange = event => {
        for (const touch of event.changedTouches) {
            if (touch.identifier !== activeId) continue;
            if (event.type === 'touchmove') {
                event.preventDefault();
                move(touch);
            } else {
                activeId = null;
                end();
            }
            break;
        }
    };
    element.addEventListener('touchmove', handleChange, { passive: false });
    element.addEventListener('touchend', handleChange);
    element.addEventListener('touchcancel', handleChange);
}

export class Player {
    constructor(camera, scene, roadBounds, isMobile = false) {
        this.camera = camera;
        this.scene = scene;
        this.roadBounds = roadBounds;
        this.isMobile = isMobile;

        // Movement state
        this.moveForward = false;
        this.moveBackward = false;
        this.moveLeft = false;
        this.moveRight = false;

        // Mobile joystick state
        this.joystickInput = { x: 0, y: 0 };

        this.velocity = new THREE.Vector3();
        this.direction = new THREE.Vector3();

        // Player properties
        this.speed = 5.0;
        this.playerHeight = 1.7;
        this.collisionRadius = 0.5;
        this.nearMissRadius = 1.5;

        // Mobile look sensitivity
        this.lookSensitivity = 0.003;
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

        // Pointer lock controls (desktop only)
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
        // Joystick
        const joystick = document.getElementById('joystick');
        const joystickKnob = document.getElementById('joystick-knob');

        if (joystick && joystickKnob) {
            let joystickCenter = { x: 0, y: 0 };
            const maxDistance = 35;

            const handleJoystickStart = () => {
                const rect = joystick.getBoundingClientRect();
                joystickCenter = {
                    x: rect.left + rect.width / 2,
                    y: rect.top + rect.height / 2
                };
            };

            const handleJoystickMove = touch => {
                const dx = touch.clientX - joystickCenter.x;
                const dy = touch.clientY - joystickCenter.y;

                const distance = Math.min(Math.sqrt(dx * dx + dy * dy), maxDistance);
                const angle = Math.atan2(dy, dx);

                const knobX = Math.cos(angle) * distance;
                const knobY = Math.sin(angle) * distance;

                joystickKnob.style.transform = `translate(${knobX}px, ${knobY}px)`;

                // Normalize input
                this.joystickInput.x = knobX / maxDistance;
                this.joystickInput.y = -knobY / maxDistance; // Invert Y for forward
            };

            const handleJoystickEnd = () => {
                joystickKnob.style.transform = 'translate(0, 0)';
                this.joystickInput = { x: 0, y: 0 };
            };

            bindTouchControl(joystick, handleJoystickStart, handleJoystickMove, handleJoystickEnd);
        }

        // Look area (right side of screen)
        const lookArea = document.getElementById('look-area');
        if (lookArea) {
            let lastTouch = null;

            bindTouchControl(lookArea, touch => {
                lastTouch = touch;
            }, touch => {
                const dx = touch.clientX - lastTouch.clientX;
                const dy = touch.clientY - lastTouch.clientY;

                // Update camera rotation
                this.euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
                this.euler.y -= dx * this.lookSensitivity;
                this.euler.x -= dy * this.lookSensitivity;

                // Clamp vertical look to prevent inversion
                const maxPitch = Math.PI / 2 - 0.05;
                this.euler.x = Math.max(-maxPitch, Math.min(maxPitch, this.euler.x));
                this.euler.z = 0;

                this.camera.quaternion.setFromEuler(this.euler);

                lastTouch = touch;
            }, () => {
                lastTouch = null;
            });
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

        this.velocity.x -= this.velocity.x * 10.0 * deltaTime;
        this.velocity.z -= this.velocity.z * 10.0 * deltaTime;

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
        const isMoving = directionLengthSq > 0.01;

        if (directionLengthSq > 0) {
            this.direction.multiplyScalar(1 / Math.sqrt(directionLengthSq));
        }

        // Apply movement
        if (this.direction.z !== 0) {
            this.velocity.z -= this.direction.z * this.speed * deltaTime * 10;
        }
        if (this.direction.x !== 0) {
            this.velocity.x -= this.direction.x * this.speed * deltaTime * 10;
        }

        if (this.isMobile || (this.gamepadIndex >= 0 && (!this.controls || !this.controls.isLocked))) {
            this.camera.getWorldDirection(_forward);
            _forward.y = 0;
            _forward.normalize();

            _right.crossVectors(_forward, _up);

            this.camera.position.addScaledVector(_forward, -this.velocity.z * deltaTime);
            this.camera.position.addScaledVector(_right, -this.velocity.x * deltaTime);
        } else if (this.controls) {
            this.controls.moveRight(-this.velocity.x * deltaTime);
            this.controls.moveForward(-this.velocity.z * deltaTime);
        }

        // Clamp to road bounds
        this.camera.position.x = Math.max(
            this.roadBounds.minX,
            Math.min(this.roadBounds.maxX, this.camera.position.x)
        );
        this.camera.position.z = Math.max(
            this.roadBounds.minZ,
            Math.min(this.roadBounds.maxZ, this.camera.position.z)
        );

        // Keep at player height
        this.camera.position.y = this.playerHeight;

        // Prevent camera flipping or roll accumulation
        const maxPitch = Math.PI / 2 - 0.05;
        this.camera.rotation.x = Math.max(-maxPitch, Math.min(maxPitch, this.camera.rotation.x));
        this.camera.rotation.z = Math.max(-0.15, Math.min(0.15, this.camera.rotation.z));
        this.camera.rotation.order = 'YXZ';

        return isMoving;
    }

    reset() {
        this.camera.position.set(0, this.playerHeight, 0);
        this.camera.rotation.set(0, 0, 0);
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
    }
}
