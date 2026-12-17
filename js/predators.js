// predators.js - Mountain lion and bear 3D models and attack animations
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { rigStaticModel, applyAttackPose, resetPose } from './predatorRig.js';

// Original wildlife meshes with a baked coat, roughness map and facial regions.
const MODEL_SOURCES = {
    'mountain lion': {
        url: 'assets/models/mountain-lion.glb',
        height: 1.15,
        lightColor: 0xffe1be,
        lightIntensity: 2.3,
        lightDistance: 6
    },
    bear: {
        url: 'assets/models/black-bear.glb',
        height: 1.8,
        lightColor: 0xffe4c5,
        lightIntensity: 7.5,
        lightDistance: 7
    }
};

async function loadTemplate(loader, type) {
    const config = MODEL_SOURCES[type];
    const gltf = await loader.loadAsync(config.url);
    return gltf.scene;
}

export class PredatorManager {
    constructor(scene, camera, groundHeight = () => 0, flashlightLights = []) {
        this.groundHeight = groundHeight;
        this.flashlightLights = flashlightLights;
        this.scene = scene;
        this.camera = camera;
        this.activePredator = null;
        this.attackAnimationId = null;
        this.predatorPool = {
            'mountain lion': [],
            bear: []
        };
        // Normalized template scenes, filled once the GLBs finish loading.
        this.modelTemplates = {
            'mountain lion': null,
            bear: null
        };
        this.modelsReady = this.loadModels();
    }

    async loadModels() {
        const loader = new GLTFLoader();
        await Promise.all(Object.keys(MODEL_SOURCES).map(async (type) => {
            try {
                this.modelTemplates[type] = await loadTemplate(loader, type);
            } catch (error) {
                console.warn(`Failed to load ${type} model, using fallback:`, error);
            }
        }));
    }

    prewarmPool() {
        // Kicks off loading (already started in the constructor) and tops up the
        // pool once both models are ready.
        this.modelsReady.then(() => {
            this.ensurePooled('mountain lion');
            this.ensurePooled('bear');
        });
    }

    ensurePooled(type) {
        if (!this.modelTemplates[type] || this.predatorPool[type].length > 0) return;

        const predator = this.createFromTemplate(type);
        predator.visible = false;
        this.scene.add(predator);
        this.predatorPool[type].push(predator);
    }

    createFromTemplate(type) {
        const wrapper = new THREE.Group();
        const inner = new THREE.Group();
        const rig = rigStaticModel(this.modelTemplates[type], MODEL_SOURCES[type].height, type);
        inner.add(rig.inner);

        const config = MODEL_SOURCES[type];
        const light = new THREE.PointLight(config.lightColor, config.lightIntensity, config.lightDistance);
        light.position.set(config.height * 0.44, config.height * 1.18, rig.box.max.z + config.height * 0.78);
        inner.add(light);

        // Cool fill light keeps dark fur readable without flattening the night scene.
        const fill = new THREE.PointLight(0x9db9d6, type === 'bear' ? 9 : 3.5, 9);
        fill.position.set(-config.height * 0.88, config.height * 1.4, rig.box.max.z * 0.7);
        inner.add(fill);

        wrapper.add(inner);
        wrapper.userData.type = type;
        wrapper.userData.inner = inner;
        wrapper.userData.legs = [];
        wrapper.userData.rig = rig;
        wrapper.userData.keyLight = light;
        wrapper.userData.keyLightBase = config.lightIntensity;
        wrapper.userData.fillLight = fill;
        return wrapper;
    }

    acquirePredator(type) {
        const key = type === 'mountain lion' ? 'mountain lion' : 'bear';
        const pooled = this.predatorPool[key].pop();

        if (pooled) {
            pooled.visible = true;
            return pooled;
        }

        // Fall back to primitive models if the GLB is not available (yet).
        return this.modelTemplates[key]
            ? this.createFromTemplate(key)
            : this.createPrimitive(key);
    }

    createPrimitive(type) {
        const primitive = type === 'mountain lion' ? this.createMountainLion() : this.createBear();

        // Primitive models are built head-first along +X; the attack code faces
        // predators with lookAt(), so rotate them to face +Z like the GLBs.
        const wrapper = new THREE.Group();
        const inner = new THREE.Group();
        primitive.rotation.y = -Math.PI / 2;
        inner.add(primitive);

        const config = MODEL_SOURCES[type];
        const fill = new THREE.PointLight(0x9db9d6, type === 'mountain lion' ? 5 : 8, 9);
        fill.position.set(-config.height * 0.9, config.height * 1.25, 2);
        inner.add(fill);

        wrapper.add(inner);
        wrapper.userData.type = type === 'mountain lion' ? 'mountain lion' : 'bear';
        wrapper.userData.inner = inner;
        wrapper.userData.legs = primitive.userData.legs || [];
        return wrapper;
    }

    releasePredator(predator) {
        if (!predator) return;

        predator.visible = false;
        predator.position.set(0, 0, 0);
        predator.rotation.set(0, 0, 0);
        predator.scale.setScalar(1);

        const inner = predator.userData.inner;
        if (inner) {
            inner.rotation.set(0, 0, 0);
            inner.position.set(0, 0, 0);
        }

        if (predator.userData.rig) {
            resetPose(predator.userData.rig);
        }

        if (predator.userData.keyLight && predator.userData.keyLightBase !== undefined) {
            predator.userData.keyLight.intensity = predator.userData.keyLightBase;
        }

        const legs = predator.userData.legs || [];
        legs.forEach((leg) => {
            leg.rotation.set(0, 0, 0);
        });

        if (!predator.parent) {
            this.scene.add(predator);
        }

        const key = predator.userData.type === 'mountain lion' ? 'mountain lion' : 'bear';
        this.predatorPool[key].push(predator);
    }

    createMountainLion() {
        const group = new THREE.Group();

        // Body color - tawny/tan
        const bodyColor = 0xb8860b;
        const darkColor = 0x8b7355;

        // Main body - elongated
        const bodyGeometry = new THREE.CapsuleGeometry(0.35, 1.2, 8, 16);
        const bodyMaterial = new THREE.MeshStandardMaterial({
            color: bodyColor,
            roughness: 0.8
        });
        const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
        body.rotation.z = Math.PI / 2;
        body.position.set(0, 0.5, 0);
        group.add(body);

        // Head
        const headGeometry = new THREE.SphereGeometry(0.25, 12, 12);
        const head = new THREE.Mesh(headGeometry, bodyMaterial);
        head.position.set(0.8, 0.6, 0);
        head.scale.set(1.2, 1, 0.9);
        group.add(head);

        // Snout
        const snoutGeometry = new THREE.ConeGeometry(0.12, 0.25, 8);
        const snoutMaterial = new THREE.MeshStandardMaterial({ color: 0xdeb887 });
        const snout = new THREE.Mesh(snoutGeometry, snoutMaterial);
        snout.rotation.z = -Math.PI / 2;
        snout.position.set(1.05, 0.55, 0);
        group.add(snout);

        // Ears
        const earGeometry = new THREE.ConeGeometry(0.08, 0.15, 6);
        const earMaterial = new THREE.MeshStandardMaterial({ color: darkColor });

        const leftEar = new THREE.Mesh(earGeometry, earMaterial);
        leftEar.position.set(0.75, 0.85, -0.12);
        leftEar.rotation.x = -0.2;
        group.add(leftEar);

        const rightEar = new THREE.Mesh(earGeometry, earMaterial);
        rightEar.position.set(0.75, 0.85, 0.12);
        rightEar.rotation.x = 0.2;
        group.add(rightEar);

        // Eyes - glowing in dark
        const eyeGeometry = new THREE.SphereGeometry(0.04, 8, 8);
        const eyeMaterial = new THREE.MeshStandardMaterial({
            color: 0xffff00,
            emissive: 0xffaa00,
            emissiveIntensity: 2
        });

        const leftEye = new THREE.Mesh(eyeGeometry, eyeMaterial);
        leftEye.position.set(0.95, 0.65, -0.1);
        group.add(leftEye);

        const rightEye = new THREE.Mesh(eyeGeometry, eyeMaterial);
        rightEye.position.set(0.95, 0.65, 0.1);
        group.add(rightEye);

        // Legs
        const legGeometry = new THREE.CylinderGeometry(0.06, 0.05, 0.4, 8);
        const legMaterial = new THREE.MeshStandardMaterial({ color: bodyColor });

        // Front legs
        const frontLeftLeg = new THREE.Mesh(legGeometry, legMaterial);
        frontLeftLeg.position.set(0.4, 0.2, -0.2);
        group.add(frontLeftLeg);

        const frontRightLeg = new THREE.Mesh(legGeometry, legMaterial);
        frontRightLeg.position.set(0.4, 0.2, 0.2);
        group.add(frontRightLeg);

        // Back legs
        const backLeftLeg = new THREE.Mesh(legGeometry, legMaterial);
        backLeftLeg.position.set(-0.5, 0.2, -0.2);
        group.add(backLeftLeg);

        const backRightLeg = new THREE.Mesh(legGeometry, legMaterial);
        backRightLeg.position.set(-0.5, 0.2, 0.2);
        group.add(backRightLeg);

        // Long tail
        const tailGeometry = new THREE.CylinderGeometry(0.04, 0.02, 0.8, 8);
        const tail = new THREE.Mesh(tailGeometry, bodyMaterial);
        tail.position.set(-0.9, 0.5, 0);
        tail.rotation.z = Math.PI / 4;
        group.add(tail);

        // Add point light for dramatic effect
        const predatorLight = new THREE.PointLight(0xffaa00, 1, 5);
        predatorLight.position.set(0.9, 0.7, 0);
        group.add(predatorLight);

        group.userData.type = 'mountain lion';
        group.userData.legs = [frontLeftLeg, frontRightLeg, backLeftLeg, backRightLeg];

        return group;
    }

    createBear() {
        const group = new THREE.Group();

        // Body color - dark brown/black
        const bodyColor = 0x2d1f1a;
        const lightColor = 0x3d2f2a;

        // Main body - bulky
        const bodyGeometry = new THREE.SphereGeometry(0.6, 12, 12);
        const bodyMaterial = new THREE.MeshStandardMaterial({
            color: bodyColor,
            roughness: 0.9
        });
        const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
        body.scale.set(1.3, 0.9, 1);
        body.position.set(0, 0.6, 0);
        group.add(body);

        // Rear body
        const rearGeometry = new THREE.SphereGeometry(0.5, 12, 12);
        const rear = new THREE.Mesh(rearGeometry, bodyMaterial);
        rear.position.set(-0.6, 0.55, 0);
        group.add(rear);

        // Head - rounder
        const headGeometry = new THREE.SphereGeometry(0.35, 12, 12);
        const head = new THREE.Mesh(headGeometry, bodyMaterial);
        head.position.set(0.7, 0.8, 0);
        group.add(head);

        // Snout
        const snoutGeometry = new THREE.CylinderGeometry(0.12, 0.15, 0.25, 8);
        const snoutMaterial = new THREE.MeshStandardMaterial({ color: lightColor });
        const snout = new THREE.Mesh(snoutGeometry, snoutMaterial);
        snout.rotation.z = Math.PI / 2;
        snout.position.set(1.0, 0.7, 0);
        group.add(snout);

        // Nose
        const noseGeometry = new THREE.SphereGeometry(0.06, 8, 8);
        const noseMaterial = new THREE.MeshStandardMaterial({ color: 0x111111 });
        const nose = new THREE.Mesh(noseGeometry, noseMaterial);
        nose.position.set(1.15, 0.7, 0);
        group.add(nose);

        // Round ears
        const earGeometry = new THREE.SphereGeometry(0.1, 8, 8);

        const leftEar = new THREE.Mesh(earGeometry, bodyMaterial);
        leftEar.position.set(0.6, 1.1, -0.2);
        group.add(leftEar);

        const rightEar = new THREE.Mesh(earGeometry, bodyMaterial);
        rightEar.position.set(0.6, 1.1, 0.2);
        group.add(rightEar);

        // Eyes - smaller, glowing
        const eyeGeometry = new THREE.SphereGeometry(0.04, 8, 8);
        const eyeMaterial = new THREE.MeshStandardMaterial({
            color: 0xff6600,
            emissive: 0xff4400,
            emissiveIntensity: 2
        });

        const leftEye = new THREE.Mesh(eyeGeometry, eyeMaterial);
        leftEye.position.set(0.9, 0.9, -0.15);
        group.add(leftEye);

        const rightEye = new THREE.Mesh(eyeGeometry, eyeMaterial);
        rightEye.position.set(0.9, 0.9, 0.15);
        group.add(rightEye);

        // Thick legs
        const legGeometry = new THREE.CylinderGeometry(0.12, 0.1, 0.5, 8);
        const legMaterial = new THREE.MeshStandardMaterial({ color: bodyColor });

        // Front legs
        const frontLeftLeg = new THREE.Mesh(legGeometry, legMaterial);
        frontLeftLeg.position.set(0.3, 0.25, -0.3);
        group.add(frontLeftLeg);

        const frontRightLeg = new THREE.Mesh(legGeometry, legMaterial);
        frontRightLeg.position.set(0.3, 0.25, 0.3);
        group.add(frontRightLeg);

        // Back legs
        const backLeftLeg = new THREE.Mesh(legGeometry, legMaterial);
        backLeftLeg.position.set(-0.6, 0.25, -0.3);
        group.add(backLeftLeg);

        const backRightLeg = new THREE.Mesh(legGeometry, legMaterial);
        backRightLeg.position.set(-0.6, 0.25, 0.3);
        group.add(backRightLeg);

        // Small tail
        const tailGeometry = new THREE.SphereGeometry(0.08, 8, 8);
        const tail = new THREE.Mesh(tailGeometry, bodyMaterial);
        tail.position.set(-1.0, 0.5, 0);
        group.add(tail);

        // Add point light for dramatic effect
        const predatorLight = new THREE.PointLight(0xff4400, 1.5, 6);
        predatorLight.position.set(0.9, 0.9, 0);
        group.add(predatorLight);

        group.userData.type = 'bear';
        group.userData.legs = [frontLeftLeg, frontRightLeg, backLeftLeg, backRightLeg];

        return group;
    }

    spawnPredator(type, playerPosition) {
        // Remove any existing predator
        this.removePredator();

        this.activePredator = this.acquirePredator(type);
        const predator = this.activePredator;
        const isBear = predator.userData.type === 'bear';

        // Ambush from the player's view, not from a fixed world-space side. A
        // small offset keeps the animal three-quarter visible as it approaches.
        const forward = this.camera.getWorldDirection(new THREE.Vector3());
        forward.y = 0;
        if (forward.lengthSq() < 0.001) forward.set(0, 0, -1);
        forward.normalize();
        const right = new THREE.Vector3().crossVectors(forward, this.camera.up).normalize();
        const spawnDistance = isBear ? 6 : 6.8;

        predator.position.copy(playerPosition).setY(0);
        predator.position.addScaledVector(forward, spawnDistance);
        predator.position.addScaledVector(right, isBear ? -0.65 : 0.65);

        predator.position.y = this.groundHeight(predator.position.x, predator.position.z);

        // Both the GLB templates and the rotated primitives face +Z, so a plain
        // lookAt makes the predator face the player.
        predator.lookAt(playerPosition.x, predator.position.y, playerPosition.z);

        if (!predator.parent) {
            this.scene.add(predator);
        }

        return predator;
    }

    animateAttack(targetPosition, duration, onComplete) {
        if (!this.activePredator) return;

        const startPosition = this.activePredator.position.clone();
        const targetGround = targetPosition.clone().setY(0);
        const approachDirection = targetGround.clone().sub(startPosition).setY(0).normalize();
        const rightDirection = new THREE.Vector3(-approachDirection.z, 0, approachDirection.x);
        const isBear = this.activePredator.userData.type === 'bear';
        const rig = this.activePredator.userData.rig;
        const frontOffset = rig
            ? rig.box.max.z
            : (isBear ? 1.15 : 0.95);
        const stopDistance = Math.max(isBear ? 1.6 : 1.25, frontOffset + (isBear ? 0.84 : 0.62));
        const impactPosition = targetGround.clone().addScaledVector(approachDirection, -stopDistance);
        const approachPosition = startPosition.clone().lerp(impactPosition, isBear ? 0.58 : 0.54);
        const impactHeight = isBear ? 0 : 0.22;
        const jumpHeight = isBear ? 0 : 0.78;
        const animalHeight = MODEL_SOURCES[this.activePredator.userData.type].height;

        const startTime = performance.now();
        const predator = this.activePredator;
        const inner = predator.userData.inner;
        const legs = predator.userData.legs || [];
        const keyLight = predator.userData.keyLight;
        const keyLightBase = predator.userData.keyLightBase ?? 1;
        const cameraStartPosition = this.camera.position.clone();
        const cameraStartQuaternion = this.camera.quaternion.clone();
        const cameraTargetQuaternion = new THREE.Quaternion();
        const cameraFocus = new THREE.Vector3();
        const muzzle = new THREE.Vector3();
        const paw = new THREE.Vector3();
        const jaw = rig?.bones.get('jaw');
        const beam = this.flashlightLights.map(light => light.intensity);
        predator.userData.beam = beam;
        const prevPosition = startPosition.clone();
        let travelDistance = 0;
        let pounceProgress = 0;

        predator.scale.setScalar(1);

        const animate = () => {
            const elapsed = performance.now() - startTime;
            const progress = Math.min(elapsed / duration, 1);
            let speed = 0;
            let airborne = 0;
            let turnBias = 0;

            if (isBear) {
                const prevStridePhase = travelDistance * 3.2;
                if (progress < 0.62) {
                    const chargeT = progress / 0.62;
                    const easeCharge = THREE.MathUtils.clamp(chargeT * chargeT * (2.2 - 1.2 * chargeT), 0, 1);
                    speed = THREE.MathUtils.clamp(chargeT * 1.4, 0.35, 1)
                        * (1 - THREE.MathUtils.smoothstep(progress, 0.54, 0.64));
                    predator.position.lerpVectors(startPosition, approachPosition, easeCharge);
                    predator.position.addScaledVector(rightDirection, Math.sin(prevStridePhase * 0.5) * 0.08 * speed);
                    predator.position.y = Math.abs(Math.sin(prevStridePhase)) * 0.08 * speed;
                } else {
                    const lungeT = (progress - 0.62) / 0.38;
                    const easeLunge = 1 - Math.pow(1 - lungeT, 3);
                    predator.position.lerpVectors(approachPosition, impactPosition, easeLunge);
                    predator.position.y = 0;
                }
            } else {
                if (progress < 0.60) {
                    const stalkMove = THREE.MathUtils.smoothstep(progress, 0, 0.50);
                    const weave = Math.sin(stalkMove * Math.PI) * 0.42;
                    turnBias = Math.cos(stalkMove * Math.PI) * (progress < 0.50 ? 1 : 0);
                    speed = progress < 0.50 ? Math.sin((progress / 0.50) * Math.PI) : 0;
                    predator.position.lerpVectors(startPosition, approachPosition, stalkMove);
                    predator.position.addScaledVector(rightDirection, weave);
                    predator.position.y = 0;
                    pounceProgress = 0;
                } else {
                    pounceProgress = THREE.MathUtils.clamp((progress - 0.60) / 0.30, 0, 1);
                    const easePounce = 1 - Math.pow(1 - pounceProgress, 2.4);
                    airborne = 4 * pounceProgress * (1 - pounceProgress);
                    predator.position.lerpVectors(approachPosition, impactPosition, easePounce);
                    predator.position.y = impactHeight * easePounce + airborne * jumpHeight;
                }
            }

            const ground = this.groundHeight(predator.position.x, predator.position.z);
            predator.position.y += ground;
            travelDistance += Math.hypot(predator.position.x - prevPosition.x, predator.position.z - prevPosition.z);
            prevPosition.copy(predator.position);
            const stridePhase = travelDistance * (isBear ? 3.2 : 4.2);

            if (inner) {
                if (isBear) {
                    inner.rotation.z = Math.sin(stridePhase * 0.5) * 0.065 * speed;
                    inner.rotation.x = 0;
                } else {
                    inner.rotation.z = -turnBias * 0.05;
                    inner.rotation.x = progress >= 0.60 ? (pounceProgress - 0.42) * 0.38 * airborne : 0;
                }
            }

            if (rig) {
                applyAttackPose(rig, progress, elapsed, {
                    stridePhase,
                    speed,
                    airborne,
                    turnBias,
                    swipeSide: 1
                });
                // Preserve the scripted jump and lift only when a paw would
                // sink into the road during the crouch, stride or landing.
                inner.position.y = 0;
                predator.updateMatrixWorld(true);
                let floor = ground;
                for (const index of rig.paws) {
                    rig.mesh.getVertexPosition(index, paw).applyMatrix4(rig.mesh.matrixWorld);
                    floor = Math.min(floor, paw.y);
                }
                inner.position.y = ground - floor;
            } else if (legs.length) {
                if (progress < 0.62) {
                    legs.forEach((leg, i) => {
                        leg.rotation.x = Math.sin(stridePhase + i * Math.PI / 2) * (isBear ? 0.24 : 0.32) * speed;
                    });
                } else {
                    legs.forEach((leg, i) => {
                        leg.rotation.x = i < 2 ? -0.8 : 0.5;
                    });
                }
            }

            if (keyLight) {
                keyLight.intensity = keyLightBase * (0.65 + 0.8 * THREE.MathUtils.smoothstep(progress, 0.1, 0.85));
            }

            // The road beam would overexpose fur at arm's length. Let the
            // side lights take over as the player flinches and the animal closes.
            const flinch = THREE.MathUtils.smoothstep(progress, 0.03, 0.27);
            const close = THREE.MathUtils.smoothstep(progress, 0.42, 0.78);
            const exposure = 1 - flinch * (0.91 + 0.085 * close);
            this.flashlightLights.forEach((light, i) => {
                light.intensity = beam[i] * exposure;
            });

            predator.lookAt(targetGround.x, predator.position.y, targetGround.z);

            const rearBoost = isBear ? THREE.MathUtils.smoothstep(progress, 0.54, 0.72) * 0.04 : 0;
            this.camera.position.copy(cameraStartPosition);
            cameraFocus.set(
                predator.position.x,
                ground + animalHeight * (0.55 + rearBoost) + (predator.position.y - ground) * 0.25,
                predator.position.z
            );
            // Track the hinge, which follows the skull without bobbing as
            // the mouth opens. Ease from a full-body view into the lunge.
            if (jaw) {
                jaw.getWorldPosition(muzzle);
                cameraFocus.lerp(muzzle, THREE.MathUtils.smoothstep(progress, 0.34, 0.78));
            }
            this.camera.lookAt(cameraFocus);
            cameraTargetQuaternion.copy(this.camera.quaternion);
            const revealProgress = THREE.MathUtils.smoothstep(progress, 0, 0.16);
            this.camera.quaternion.slerpQuaternions(
                cameraStartQuaternion,
                cameraTargetQuaternion,
                revealProgress
            );

            const revealFlinch = THREE.MathUtils.smoothstep(progress, 0.08, 0.15)
                * (1 - THREE.MathUtils.smoothstep(progress, 0.16, 0.24));
            this.camera.position.y -= revealFlinch * 0.014;

            if (isBear) {
                if (progress > 0.08 && progress < 0.62) {
                    const thud = Math.pow(Math.max(0, -Math.sin(stridePhase)), 6) * 0.022 * (0.4 + 0.6 * progress);
                    this.camera.position.y -= thud;
                }
                if (progress > 0.78) {
                    const swipeHit = THREE.MathUtils.clamp((progress - 0.78) / 0.22, 0, 1);
                    const hitWave = Math.sin(swipeHit * Math.PI);
                    this.camera.position.x -= hitWave * 0.045;
                    this.camera.position.y -= hitWave * 0.022;
                    this.camera.rotateZ(hitWave * 0.048 + Math.sin(elapsed * 0.07) * hitWave * 0.015);
                }
            } else {
                const lungeShake = airborne * 0.012;
                const biteProgress = THREE.MathUtils.clamp((progress - 0.84) / 0.16, 0, 1);
                const biteShake = progress > 0.84 ? Math.sin(biteProgress * Math.PI) : 0;
                const shake = lungeShake + biteShake * 0.036;
                this.camera.position.x += Math.sin(elapsed * 0.085) * shake;
                this.camera.position.y += Math.sin(elapsed * 0.105 + 1.4) * shake * 0.65 - biteShake * 0.035;
                this.camera.rotateZ(Math.sin(elapsed * 0.068) * shake * 0.3);
            }

            if (progress < 1) {
                this.attackAnimationId = requestAnimationFrame(animate);
            } else {
                this.attackAnimationId = null;
                if (onComplete) onComplete();
            }
        };

        animate();
    }

    removePredator() {
        if (this.attackAnimationId) {
            cancelAnimationFrame(this.attackAnimationId);
            this.attackAnimationId = null;
        }

        if (this.activePredator) {
            const { beam } = this.activePredator.userData;
            if (beam) {
                this.flashlightLights.forEach((light, i) => { light.intensity = beam[i]; });
                delete this.activePredator.userData.beam;
            }
            this.releasePredator(this.activePredator);
            this.activePredator = null;
        }
    }

    reset() {
        this.removePredator();
    }
}
