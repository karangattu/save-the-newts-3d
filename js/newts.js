import * as THREE from 'three';

const _moveDir = new THREE.Vector3();
const _scaledDir = new THREE.Vector3();

let wartyBumpMap = null;
function getWartyBumpMap() {
    if (wartyBumpMap) return wartyBumpMap;
    if (typeof document === 'undefined') return null;

    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 1200; i++) {
        const x = Math.random() * size;
        const y = Math.random() * size;
        const radius = 1.5 + Math.random() * 6.5;

        const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
        grad.addColorStop(0, '#e2e2e2');
        grad.addColorStop(0.45, '#b6b6b6');
        grad.addColorStop(1, '#808080');

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
    }

    for (let i = 0; i < 1600; i++) {
        const x = Math.random() * size;
        const y = Math.random() * size;
        ctx.fillStyle = Math.random() > 0.5 ? 'rgba(215,215,215,0.28)' : 'rgba(95,95,95,0.25)';
        ctx.fillRect(x, y, 1.5, 1.5);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(3, 1.5);
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 8;
    wartyBumpMap = texture;
    return wartyBumpMap;
}

let newtRoughnessMap = null;
function getNewtRoughnessMap() {
    if (newtRoughnessMap) return newtRoughnessMap;
    if (typeof document === 'undefined') return null;

    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#525252';
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 900; i++) {
        const x = Math.random() * size;
        const y = Math.random() * size;
        const r = 2 + Math.random() * 8;
        const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, '#383838');
        grad.addColorStop(1, 'rgba(90,90,90,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(3, 1.5);
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 8;
    newtRoughnessMap = texture;
    return newtRoughnessMap;
}

let sparkTexture = null;
function getSparkTexture() {
    if (sparkTexture) return sparkTexture;
    if (typeof document === 'undefined') return null;

    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;
    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.28, 'rgba(255,255,255,0.8)');
    grad.addColorStop(0.65, 'rgba(255,255,255,0.2)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    sparkTexture = texture;
    return sparkTexture;
}

let splatTexture = null;
function getSplatTexture() {
    if (splatTexture) return splatTexture;
    if (typeof document === 'undefined') return null;

    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;
    const grad = ctx.createRadialGradient(c, c, 4, c, c, c * 0.9);
    grad.addColorStop(0, 'rgba(120,40,10,0.95)');
    grad.addColorStop(0.6, 'rgba(70,28,6,0.8)');
    grad.addColorStop(1, 'rgba(40,16,4,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    splatTexture = texture;
    return splatTexture;
}

export class NewtManager {
    constructor(scene, flashlight, roadCurve = null, isLowEnd = false) {
        this.scene = scene;
        this.flashlight = flashlight;
        this.roadCurve = roadCurve;
        this.isLowEnd = isLowEnd;

        this.newts = [];
        this.rescuedCount = 0;
        this.levelNewtsRescued = 0;

        // Spawn settings
        this.baseSpawnInterval = 3; // seconds
        this.spawnTimer = 0;
        this.roadWidth = 12;
        this.roadLength = 520;

        // Rescue settings
        this.rescueDistance = 1.5; // Auto-rescue distance

        // Speed multiplier (for endless mode)
        this.speedMultiplier = 1;

        // Rescue celebration particles
        this.rescueEffects = [];

        // Newt pooling to avoid runtime allocations
        this.newtPool = [];

        this.qualityLevel = isLowEnd ? 1 : 3;
        this.maxActiveNewts = isLowEnd ? 8 : 14;
        this.illuminationCheckInterval = isLowEnd ? 3 : 1;
        this.illuminationCheckCounter = 0;

        this._spawnDirection = new THREE.Vector3();

        // Reusable statics for getRoadDataAtZ to avoid per-call allocations
        this._rdPoint = new THREE.Vector3();
        this._rdTangent = new THREE.Vector3();
        this._rdNormal = new THREE.Vector3();
        this._rdResult = { point: null, tangent: null, normal: null, t: 0 };
        this._rdFallback = {
            point: new THREE.Vector3(),
            tangent: new THREE.Vector3(0, 0, 1),
            normal: new THREE.Vector3(1, 0, 0),
            t: 0
        };
    }

    setRoadCurve(roadCurve) {
        this.roadCurve = roadCurve;

        if (!roadCurve) return;

        let minZ = Infinity;
        let maxZ = -Infinity;
        for (let i = 0; i <= 120; i++) {
            const point = roadCurve.getPoint(i / 120);
            minZ = Math.min(minZ, point.z);
            maxZ = Math.max(maxZ, point.z);
        }

        this.roadLength = Math.max(280, maxZ - minZ);
        this.precomputeRoadData();
    }

    createNewtMesh() {
        const group = new THREE.Group();

        const high = !this.isLowEnd && this.qualityLevel > 1;
        const detail = high ? 16 : (this.qualityLevel <= 1 ? 6 : 8);
        const capsuleSegments = high ? 8 : (this.qualityLevel <= 1 ? 3 : 4);

        const bumpMap = getWartyBumpMap();
        const roughnessMap = getNewtRoughnessMap();
        const MaterialClass = high ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;

        const bodyMatOptions = {
            color: 0x5C1A0A,
            roughness: 0.36,
            metalness: 0.05,
            bumpMap: bumpMap,
            bumpScale: 0.014,
            roughnessMap: roughnessMap || bumpMap
        };
        const bellyMatOptions = {
            color: 0xF07020,
            roughness: 0.36,
            metalness: 0.05,
            bumpMap: bumpMap,
            bumpScale: 0.011,
            roughnessMap: roughnessMap || bumpMap
        };
        if (high) {
            bodyMatOptions.clearcoat = 0.65;
            bodyMatOptions.clearcoatRoughness = 0.22;
            bellyMatOptions.clearcoat = 0.65;
            bellyMatOptions.clearcoatRoughness = 0.22;
        }

        const bodyMaterial = new MaterialClass(bodyMatOptions);
        const bellyMaterial = new MaterialClass(bellyMatOptions);

        const bodyGeometry = new THREE.CapsuleGeometry(0.14, 0.5, capsuleSegments, detail);
        const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
        body.rotation.z = Math.PI / 2;
        body.scale.set(1, 0.8, 1.2);
        body.position.set(0, 0.12, 0);
        body.castShadow = !this.isLowEnd;
        body.receiveShadow = !this.isLowEnd;
        group.add(body);

        const bellyGeometry = new THREE.CapsuleGeometry(0.13, 0.48, capsuleSegments, detail);
        const belly = new THREE.Mesh(bellyGeometry, bellyMaterial);
        belly.rotation.z = Math.PI / 2;
        belly.scale.set(1, 0.6, 1.15);
        belly.position.set(0, 0.06, 0);
        belly.castShadow = !this.isLowEnd;
        belly.receiveShadow = !this.isLowEnd;
        group.add(belly);

        const headGroup = new THREE.Group();

        const headGeometry = new THREE.SphereGeometry(0.14, detail, detail);
        const head = new THREE.Mesh(headGeometry, bodyMaterial);
        head.scale.set(1.2, 0.6, 1.15);
        head.castShadow = !this.isLowEnd;
        head.receiveShadow = !this.isLowEnd;
        headGroup.add(head);

        const headBellyGeometry = new THREE.SphereGeometry(0.13, detail, detail);
        const headBelly = new THREE.Mesh(headBellyGeometry, bellyMaterial);
        headBelly.scale.set(1.15, 0.55, 1.12);
        headBelly.position.set(0.02, -0.02, 0);
        headGroup.add(headBelly);

        headGroup.position.set(0.38, 0.12, 0);
        group.add(headGroup);

        const eyeGeometry = new THREE.SphereGeometry(0.04, high ? 16 : 8, high ? 14 : 8);
        const pupilGeometry = new THREE.SphereGeometry(0.018, high ? 12 : 6, high ? 10 : 6);
        pupilGeometry.scale(1, 1, 0.35);

        const leftEyeMaterial = new THREE.MeshStandardMaterial({
            color: 0xFFAA00,
            roughness: 0.1,
            metalness: 0.1
        });
        const rightEyeMaterial = leftEyeMaterial.clone();

        const pupilMaterial = new THREE.MeshStandardMaterial({
            color: 0x000000,
            roughness: 0.05,
            metalness: 0.1
        });

        const leftEye = new THREE.Mesh(eyeGeometry, leftEyeMaterial);
        const leftPupil = new THREE.Mesh(pupilGeometry, pupilMaterial);
        leftPupil.position.set(0, 0, 0.036);
        leftEye.add(leftPupil);
        leftEye.position.set(0.42, 0.16, 0.1);
        leftEye.rotation.y = Math.PI / 6;
        leftEye.rotation.x = -Math.PI / 12;
        group.add(leftEye);

        const rightEye = new THREE.Mesh(eyeGeometry, rightEyeMaterial);
        const rightPupil = new THREE.Mesh(pupilGeometry, pupilMaterial);
        rightPupil.position.set(0, 0, 0.036);
        rightEye.add(rightPupil);
        rightEye.position.set(0.42, 0.16, -0.1);
        rightEye.rotation.y = -Math.PI / 6;
        rightEye.rotation.x = -Math.PI / 12;
        group.add(rightEye);

        const eyelidGeometry = new THREE.SphereGeometry(0.042, high ? 14 : 8, high ? 10 : 8);
        eyelidGeometry.scale(1, 0.4, 1.15);

        const leftEyelidMaterial = new THREE.MeshStandardMaterial({
            color: 0xFFAA00,
            roughness: 0.7,
            metalness: 0.05
        });
        const rightEyelidMaterial = leftEyelidMaterial.clone();

        const leftEyelid = new THREE.Mesh(eyelidGeometry, leftEyelidMaterial);
        leftEyelid.position.set(0.42, 0.125, 0.165);
        group.add(leftEyelid);

        const rightEyelid = new THREE.Mesh(eyelidGeometry, rightEyelidMaterial);
        rightEyelid.position.set(0.42, 0.125, -0.165);
        group.add(rightEyelid);

        group.userData.eyes = { left: leftEye, right: rightEye };
        group.userData.eyelids = { left: leftEyelid, right: rightEyelid };

        const tailGeometry = new THREE.ConeGeometry(0.12, 0.65, detail);
        const tail = new THREE.Mesh(tailGeometry, bodyMaterial);
        tail.rotation.z = Math.PI / 2;
        tail.scale.set(1.0, 1.0, 0.35);
        tail.castShadow = !this.isLowEnd;
        tail.receiveShadow = !this.isLowEnd;

        const tailBellyGeometry = new THREE.ConeGeometry(0.11, 0.6, detail);
        const tailBelly = new THREE.Mesh(tailBellyGeometry, bellyMaterial);
        tailBelly.rotation.z = Math.PI / 2;
        tailBelly.scale.set(1.0, 1.0, 0.3);

        const tailGroup = new THREE.Group();
        tailGroup.position.set(-0.35, 0, 0);

        tail.position.set(-0.13, 0.11, 0);
        tailBelly.position.set(-0.1, 0.08, 0);
        tailGroup.add(tail);
        tailGroup.add(tailBelly);
        group.add(tailGroup);

        const createLeg = (x, z, isFront, isRight) => {
            const legGroup = new THREE.Group();
            legGroup.position.set(x, 0.1, z);

            const legMesh = new THREE.Mesh(
                new THREE.CapsuleGeometry(0.035, 0.16, high ? 6 : 3, detail),
                bodyMaterial
            );
            legMesh.position.y = -0.07;
            legMesh.rotation.x = isRight ? -0.5 : 0.5;
            legMesh.rotation.z = isFront ? -0.2 : 0.2;

            const foot = new THREE.Mesh(
                new THREE.SphereGeometry(0.045, detail, detail),
                bellyMaterial
            );
            foot.scale.set(1.2, 0.4, 1.2);
            foot.position.set(isFront ? 0.02 : -0.02, -0.15, isRight ? 0.08 : -0.08);

            legGroup.add(legMesh);
            legGroup.add(foot);

            return legGroup;
        };

        const frontRightLeg = createLeg(0.2, 0.1, true, true);
        const frontLeftLeg = createLeg(0.2, -0.1, true, false);
        group.add(frontRightLeg);
        group.add(frontLeftLeg);

        const backRightLeg = createLeg(-0.15, 0.1, false, true);
        const backLeftLeg = createLeg(-0.15, -0.1, false, false);
        group.add(backRightLeg);
        group.add(backLeftLeg);

        group.scale.set(1.2, 1.2, 1.2);

        group.userData.legs = {
            frontRight: frontRightLeg,
            frontLeft: frontLeftLeg,
            backRight: backRightLeg,
            backLeft: backLeftLeg
        };
        group.userData.tail = tailGroup;
        group.userData.head = headGroup;
        group.userData.bodyMaterial = bodyMaterial;
        group.userData.bellyMaterial = bellyMaterial;

        return group;
    }

    getNewtFromPool() {
        if (this.newtPool.length > 0) {
            const mesh = this.newtPool.pop();
            mesh.visible = true;
            return mesh;
        }
        return this.createNewtMesh();
    }

    resetNewtAppearance(mesh) {
        mesh.rotation.set(0, 0, 0);

        const isBonus = !!mesh.userData.isBonus;
        const eyes = mesh.userData.eyes;
        const eyelids = mesh.userData.eyelids;
        if (eyes) {
            const zPos = isBonus ? 0.138 : 0.175;
            eyes.left.position.z = zPos;
            eyes.right.position.z = -zPos;

            const eyeColor = isBonus ? 0x0F0C0B : 0xFFAA00;
            eyes.left.material.color.setHex(eyeColor);
            eyes.left.material.emissive.setHex(0x000000);
            eyes.left.material.emissiveIntensity = 0;
            eyes.right.material.color.setHex(eyeColor);
            eyes.right.material.emissive.setHex(0x000000);
            eyes.right.material.emissiveIntensity = 0;
        }

        if (eyelids) {
            if (isBonus) {
                eyelids.left.position.z = 0.135;
                eyelids.right.position.z = -0.135;
                eyelids.left.material.color.setHex(0x16181A);
                eyelids.right.material.color.setHex(0x16181A);
            } else {
                eyelids.left.position.z = 0.165;
                eyelids.right.position.z = -0.165;
                eyelids.left.material.color.setHex(0xFFAA00);
                eyelids.right.material.color.setHex(0xFFAA00);
            }
        }

        if (isBonus) {
            mesh.userData.bodyMaterial.color.setHex(0x16181A);
            mesh.userData.bellyMaterial.color.setHex(0xFF3300);
            mesh.userData.bodyMaterial.emissive.setHex(0x220000);
            mesh.userData.bellyMaterial.emissive.setHex(0x220000);
        } else {
            mesh.userData.bodyMaterial.color.setHex(0x643216);
            mesh.userData.bellyMaterial.color.setHex(0xFFAA00);
            mesh.userData.bodyMaterial.emissive.setHex(0x000000);
            mesh.userData.bellyMaterial.emissive.setHex(0x000000);
        }

        const legs = mesh.userData.legs;
        if (legs) {
            legs.frontRight.rotation.set(0, 0, 0);
            legs.frontLeft.rotation.set(0, 0, 0);
            legs.backRight.rotation.set(0, 0, 0);
            legs.backLeft.rotation.set(0, 0, 0);
        }

        if (mesh.userData.tail) {
            mesh.userData.tail.rotation.set(0, 0, 0);
        }
        if (mesh.userData.head) {
            mesh.userData.head.rotation.set(0, 0, 0);
        }
    }

    releaseNewtMesh(mesh) {
        if (!mesh) return;
        mesh.visible = false;
        this.scene.remove(mesh);
        this.newtPool.push(mesh);
    }

    prewarmPool(count) {
        const targetCount = Math.max(0, count | 0);
        while (this.newtPool.length < targetCount) {
            const mesh = this.createNewtMesh();
            mesh.visible = false;
            mesh.position.set(0, -100, 0);
            this.scene.add(mesh);
            this.newtPool.push(mesh);
        }
    }

    setQualityLevel(level) {
        this.qualityLevel = Math.max(0, Math.min(3, level | 0));
        this.maxActiveNewts = this.qualityLevel <= 1 ? 8 : (this.qualityLevel === 2 ? 11 : 14);
        this.illuminationCheckInterval = this.qualityLevel <= 1 ? 3 : (this.qualityLevel === 2 ? 2 : 1);
    }

    spawnNewt() {
        const mesh = this.getNewtFromPool();
        if (!mesh.parent) {
            this.scene.add(mesh);
        } else {
            mesh.visible = true;
        }
        mesh.userData.isBonus = Math.random() < 0.15; // 15% chance to be a bonus newt
        this.resetNewtAppearance(mesh);

        // Random spawn position at road edge along the curved road
        const side = Math.random() > 0.5 ? 1 : -1;
        const z = (Math.random() - 0.5) * (this.roadLength - 60);

        let startPosition, targetPosition, roadNormal;

        if (this.roadCurve) {
            const roadData = this.getRoadDataAtZ(z);
            const roadCenter = roadData.point;
            roadNormal = roadData.normal;

            const edgeOffset = roadNormal.clone().multiplyScalar(side * (this.roadWidth / 2 + 2));
            startPosition = roadCenter.clone().add(edgeOffset);

            const targetOffset = roadNormal.clone().multiplyScalar(-side * (this.roadWidth / 2 + 2));
            targetPosition = roadCenter.clone().add(targetOffset);
        } else {
            startPosition = new THREE.Vector3(side * (this.roadWidth / 2 + 2), 0, z);
            targetPosition = new THREE.Vector3(-side * (this.roadWidth / 2 + 2), 0, z);
            roadNormal = new THREE.Vector3(1, 0, 0);
        }

        mesh.position.copy(startPosition);

        this._spawnDirection.subVectors(targetPosition, startPosition).normalize();
        // Newt head is along local +X, so rotate to face movement direction
        mesh.rotation.y = Math.atan2(-this._spawnDirection.z, this._spawnDirection.x);

        const newt = {
            mesh: mesh,
            startPosition: startPosition.clone(),
            targetPosition: targetPosition.clone(),
            roadNormal: roadNormal.clone(),
            speed: (0.3 + Math.random() * 0.4) * this.speedMultiplier,
            isIlluminated: false,
            illuminationTime: 0,
            walkCycle: Math.random() * Math.PI * 2,
            pauseTimer: 0,
            isPaused: false,
            pauseDuration: 0,
            nextPauseIn: 2 + Math.random() * 4,
            blinkTimer: 1 + Math.random() * 3,
            blinkTime: 0,
            isBonus: mesh.userData.isBonus
        };

        this.newts.push(newt);
    }

    precomputeRoadData() {
        this.precomputedRoadData = [];
        if (!this.roadCurve) return;

        const steps = 300;
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const point = this.roadCurve.getPoint(t);
            const tangent = this.roadCurve.getTangent(t);
            const normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
            this.precomputedRoadData.push({
                point,
                tangent,
                normal,
                t
            });
        }
    }

    getRoadDataAtZ(z) {
        if (!this.roadCurve || !this.precomputedRoadData || this.precomputedRoadData.length === 0) {
            if (!this._rdFallback) {
                this._rdFallback = {
                    point: new THREE.Vector3(),
                    tangent: new THREE.Vector3(0, 0, 1),
                    normal: new THREE.Vector3(1, 0, 0),
                    t: 0
                };
            }
            this._rdFallback.point.set(0, 0, z);
            return this._rdFallback;
        }

        const data = this.precomputedRoadData;
        let low = 0;
        let high = data.length - 1;

        // Road samples are monotonic in Z, so only the two samples around the
        // requested position can be closest.
        while (high - low > 1) {
            const middle = (low + high) >> 1;
            if (data[middle].point.z <= z) {
                low = middle;
            } else {
                high = middle;
            }
        }

        return Math.abs(data[low].point.z - z) <= Math.abs(data[high].point.z - z)
            ? data[low]
            : data[high];
    }

    update(deltaTime, elapsedTime, playerPosition) {
        const elapsedMinutes = elapsedTime / 60;
        const spawnInterval = this.baseSpawnInterval / (1 + elapsedMinutes * 0.3);

        this.spawnTimer += deltaTime;
        if (this.spawnTimer >= spawnInterval) {
            if (this.newts.length < this.maxActiveNewts) {
                this.spawnNewt();
            }
            this.spawnTimer = 0;
        }

        this.illuminationCheckCounter++;
        const shouldCheckIllumination =
            this.illuminationCheckCounter % this.illuminationCheckInterval === 0;

        const rescuedNewts = [];

        for (let i = this.newts.length - 1; i >= 0; i--) {
            const newt = this.newts[i];

            if (newt.isPaused) {
                newt.pauseTimer += deltaTime;
                if (newt.pauseTimer >= newt.pauseDuration) {
                    newt.isPaused = false;
                    newt.pauseTimer = 0;
                    newt.nextPauseIn = 3 + Math.random() * 5;
                }
            } else {
                newt.nextPauseIn -= deltaTime;
                if (newt.nextPauseIn <= 0 && Math.random() < 0.3) {
                    newt.isPaused = true;
                    newt.pauseTimer = 0;
                    newt.pauseDuration = 0.5 + Math.random() * 1.5;
                } else if (newt.nextPauseIn <= 0) {
                    newt.nextPauseIn = 2 + Math.random() * 3;
                }
            }

            if (!newt.isPaused) {
                _moveDir.subVectors(newt.targetPosition, newt.mesh.position);
                const distanceToTarget = _moveDir.length();
                _moveDir.normalize();

                const moveDistance = newt.speed * deltaTime;
                _scaledDir.copy(_moveDir).multiplyScalar(moveDistance);
                newt.mesh.position.add(_scaledDir);
                newt.walkCycle += deltaTime * newt.speed * 12;

                if (distanceToTarget < 0.5 || newt.mesh.position.distanceTo(newt.startPosition) > newt.startPosition.distanceTo(newt.targetPosition)) {
                    this.releaseNewtMesh(newt.mesh);
                    this.newts.splice(i, 1);
                    continue;
                }
            }

            const legs = newt.mesh.userData.legs;
            if (legs && !newt.isPaused) {
                const phase = newt.walkCycle;
                const swingX = 0.38;
                const swingZ = 0.17;

                legs.frontRight.rotation.x = Math.sin(phase) * swingX;
                legs.frontRight.rotation.z = -0.2 + Math.cos(phase) * swingZ;

                legs.backLeft.rotation.x = Math.sin(phase) * swingX;
                legs.backLeft.rotation.z = 0.2 - Math.cos(phase) * swingZ;

                legs.frontLeft.rotation.x = Math.sin(phase + Math.PI) * swingX;
                legs.frontLeft.rotation.z = 0.2 - Math.cos(phase + Math.PI) * swingZ;

                legs.backRight.rotation.x = Math.sin(phase + Math.PI) * swingX;
                legs.backRight.rotation.z = -0.2 + Math.cos(phase + Math.PI) * swingZ;
            } else if (legs && newt.isPaused) {
                const settle = Math.exp(-8 * deltaTime);
                legs.frontRight.rotation.x *= settle;
                legs.frontLeft.rotation.x *= settle;
                legs.backRight.rotation.x *= settle;
                legs.backLeft.rotation.x *= settle;
            }

            const newtTail = newt.mesh.userData.tail;
            if (newtTail) {
                const targetTailYaw = newt.isPaused
                    ? Math.sin(elapsedTime * 1.4 + newt.walkCycle) * 0.08
                    : Math.sin(newt.walkCycle * 1.35) * 0.26;
                newtTail.rotation.y += (targetTailYaw - newtTail.rotation.y) * Math.min(1, deltaTime * 10);
                newtTail.rotation.z = newt.isPaused ? 0 : Math.sin(newt.walkCycle * 0.7) * 0.045;
            }

            const newtHead = newt.mesh.userData.head;
            if (newtHead) {
                const targetLook = newt.isPaused
                    ? Math.sin(elapsedTime * 1.7 + newt.walkCycle) * 0.2
                    : Math.sin(newt.walkCycle) * 0.055;
                newtHead.rotation.y += (targetLook - newtHead.rotation.y) * Math.min(1, deltaTime * 8);
                newtHead.rotation.z = newt.isPaused ? 0 : Math.sin(newt.walkCycle * 2) * 0.035;
            }

            const movingBob = newt.isPaused ? 0 : Math.abs(Math.sin(newt.walkCycle * 2)) * 0.018;
            newt.mesh.position.y = 0.006 + movingBob;
            const targetBodyRoll = newt.isPaused ? 0 : Math.sin(newt.walkCycle) * 0.035;
            newt.mesh.rotation.z += (targetBodyRoll - newt.mesh.rotation.z) * Math.min(1, deltaTime * 10);
            if (!newt.isPaused) {
                // Face head toward movement direction (head is along local +X)
                newt.mesh.rotation.y = Math.atan2(-_moveDir.z, _moveDir.x) + Math.sin(newt.walkCycle * 0.7) * 0.01;
            }

            const eyelids = newt.mesh.userData.eyelids;
            if (eyelids) {
                if (newt.blinkTimer === undefined) newt.blinkTimer = 1 + Math.random() * 3;
                if (newt.blinkTime === undefined) newt.blinkTime = 0;
                newt.blinkTimer -= deltaTime;
                if (newt.blinkTimer <= 0 && newt.blinkTime <= 0) {
                    newt.blinkTime = 0.14;
                    newt.blinkTimer = 2.5 + Math.random() * 3.5;
                }
                let blink = 0;
                if (newt.blinkTime > 0) {
                    newt.blinkTime = Math.max(0, newt.blinkTime - deltaTime);
                    blink = Math.sin((newt.blinkTime / 0.14) * Math.PI);
                }
                eyelids.left.position.y = 0.125 + blink * 0.035;
                eyelids.right.position.y = 0.125 + blink * 0.035;
            }

            const isIlluminated = shouldCheckIllumination
                ? this.flashlight.isPointIlluminated(newt.mesh.position)
                : newt.isIlluminated;

            if (newt.isIlluminated !== isIlluminated) {
                newt.isIlluminated = isIlluminated;

                const eyes = newt.mesh.userData.eyes;
                const isBonus = !!newt.mesh.userData.isBonus;
                if (eyes) {
                    if (isIlluminated && !isBonus) {
                        eyes.left.material.color.setHex(0xDDAA20);
                        eyes.left.material.emissive.setHex(0xFFCC00);
                        eyes.left.material.emissiveIntensity = 0.8;
                        eyes.right.material.color.setHex(0xDDAA20);
                        eyes.right.material.emissive.setHex(0xFFCC00);
                        eyes.right.material.emissiveIntensity = 0.8;
                    } else {
                        const eyeColor = isBonus ? 0x0F0C0B : 0xFFAA00;
                        eyes.left.material.color.setHex(eyeColor);
                        eyes.left.material.emissive.setHex(0x000000);
                        eyes.left.material.emissiveIntensity = 0;
                        eyes.right.material.color.setHex(eyeColor);
                        eyes.right.material.emissive.setHex(0x000000);
                        eyes.right.material.emissiveIntensity = 0;
                    }
                }
            }

            if (newt.isIlluminated) {
                newt.illuminationTime += deltaTime;
            }

            const dx = playerPosition.x - newt.mesh.position.x;
            const dz = playerPosition.z - newt.mesh.position.z;
            const distance = Math.sqrt(dx * dx + dz * dz);

            if (distance < this.rescueDistance) {
                if (newt.isBonus && this.flashlight && typeof this.flashlight.activateBonusBrightness === 'function') {
                    this.flashlight.activateBonusBrightness(5);
                }
                this.releaseNewtMesh(newt.mesh);
                this.newts.splice(i, 1);
                this.rescuedCount++;
                rescuedNewts.push(newt);
                continue;
            }
        }

        this.updateRescueEffects(deltaTime);

        return rescuedNewts;
    }

    setSpeedMultiplier(mult) {
        this.speedMultiplier = mult;
    }

    createRescueEffect(position, isBonus = false) {
        if (this.rescueEffects.length >= 5) {
            const oldest = this.rescueEffects.shift();
            this.scene.remove(oldest.points);
            oldest.geometry.dispose();
        }

        const count = 20;
        const positions = new Float32Array(count * 3);
        const velocities = [];

        for (let i = 0; i < count; i++) {
            positions[i * 3] = position.x;
            positions[i * 3 + 1] = position.y + 0.2;
            positions[i * 3 + 2] = position.z;

            velocities.push(
                (Math.random() - 0.5) * 3,
                2 + Math.random() * 4,
                (Math.random() - 0.5) * 3
            );
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));

        const material = new THREE.PointsMaterial({
            color: isBonus ? 0xff4444 : 0x44ff88,
            map: getSparkTexture(),
            size: 0.22,
            transparent: true,
            opacity: 1.0,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });

        const points = new THREE.Points(geometry, material);
        this.scene.add(points);

        this.rescueEffects.push({
            points,
            geometry,
            material,
            velocities,
            life: 0,
            maxLife: 1.0
        });
    }

    updateRescueEffects(deltaTime) {
        for (let i = this.rescueEffects.length - 1; i >= 0; i--) {
            const effect = this.rescueEffects[i];
            effect.life += deltaTime;

            if (effect.life >= effect.maxLife) {
                this.scene.remove(effect.points);
                effect.geometry.dispose();
                effect.material.dispose();
                this.rescueEffects.splice(i, 1);
                continue;
            }

            const positions = effect.geometry.attributes.position.array;
            const count = positions.length / 3;

            for (let j = 0; j < count; j++) {
                const vi = j * 3;
                positions[vi] += effect.velocities[vi] * deltaTime;
                positions[vi + 1] += effect.velocities[vi + 1] * deltaTime;
                positions[vi + 2] += effect.velocities[vi + 2] * deltaTime;
                effect.velocities[vi + 1] -= 6 * deltaTime;
            }

            effect.geometry.attributes.position.needsUpdate = true;
            effect.material.opacity = 1.0 - (effect.life / effect.maxLife);
        }
    }

    getRescuedCount() {
        return this.rescuedCount;
    }

    getNewts() {
        return this.newts;
    }

    crushNewt(newt) {
        const index = this.newts.indexOf(newt);
        if (index > -1) {
            this.createSplatEffect(newt.mesh.position.clone());
            this.releaseNewtMesh(newt.mesh);
            this.newts.splice(index, 1);
            return true;
        }
        return false;
    }

    createSplatEffect(position) {
        const splatGeometry = new THREE.CircleGeometry(0.45, 16);
        const splatTex = getSplatTexture();
        const splatMaterial = new THREE.MeshStandardMaterial({
            color: 0x442200,
            map: splatTex,
            roughness: 0.7,
            transparent: true,
            opacity: 0.85
        });
        const splat = new THREE.Mesh(splatGeometry, splatMaterial);
        splat.rotation.x = -Math.PI / 2;
        splat.position.copy(position);
        splat.position.y = 0.02;
        this.scene.add(splat);

        setTimeout(() => {
            this.scene.remove(splat);
            splatGeometry.dispose();
            splatMaterial.dispose();
        }, 5000);
    }

    reset() {
        this.newts.forEach(newt => {
            this.releaseNewtMesh(newt.mesh);
        });
        this.newts = [];
        this.rescuedCount = 0;
        this.spawnTimer = 0;

        this.rescueEffects.forEach(effect => {
            this.scene.remove(effect.points);
            effect.geometry.dispose();
            effect.material.dispose();
        });
        this.rescueEffects = [];
    }
}
