// cars.js - Car traffic with normal and stealth variants, collision detection
import * as THREE from 'three';
import { ROAD_WIDTH } from './limekiln.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Vehicle types
const VEHICLE_TYPES = {
    CAR: 'car',
    SEDAN: 'sedan',
    SUV: 'suv',
    TRUCK: 'truck',
    SEMI: 'semi',
    MOTORCYCLE: 'motorcycle'
};

export class CarManager {
    constructor(scene, roadCurve = null, options = {}) {
        this.scene = scene;
        this.roadCurve = roadCurve;
        this.isLowEnd = !!options.isLowEnd;
        this.enableDynamicLights = options.enableDynamicLights !== false;

        this.cars = [];

        // Spawn settings
        this.baseSpawnInterval = 4; // seconds
        this.spawnTimer = 0;
        this.roadWidth = ROAD_WIDTH;
        this.roadLength = 520;

        // Stealth car settings
        this.baseStealthChance = 0.1;
        this.stealthChanceIncrease = 0.05;

        // Near-miss tracking
        this.lastNearMiss = 0;
        this.nearMissCooldown = 0.5;

        // Callback for newt crush events
        this.onNewtCrushed = null;

        // Difficulty multiplier (for endless mode)
        this.difficultyMultiplier = 1;

        // Shared materials to reduce draw calls
        this.sharedMaterials = this.createSharedMaterials();

        // Body material cache: one material per (color, finish) instead of per vehicle
        this._bodyMatCache = new Map();

        this.qualityLevel = this.isLowEnd ? 1 : 3;
        this.maxCars = this.isLowEnd ? 7 : 14;

        // Car object pool
        this.carPool = new Map();
        this.initPool();

        this._tmpNormal = new THREE.Vector3();
        this._tmpLaneOffset = new THREE.Vector3();
        this._tmpTargetPos = new THREE.Vector3();
        this._tmpCurvePoint = new THREE.Vector3();
        this._tmpTangent = new THREE.Vector3();

        // Scratch collision boxes (avoid per-frame allocations)
        this._carBox = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
        this._carBox2 = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
        this._newtBox = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };

        // Cached curve length (getLength() is expensive — do not call per frame)
        this._curveLength = roadCurve ? roadCurve.getLength() : 0;

        // Shared glow texture + points cloud for head/taillight halos
        this._glowTexture = this.createGlowTexture();
        this.lightGlows = null;
        this.lightGlowPositions = null;
        this.initLightGlows();

        // Scratch objects for per-frame headlight-cone matrices (no per-frame allocs)
        this._conePos = new THREE.Vector3();
        this._coneQuat = new THREE.Quaternion();
        this._coneScl = new THREE.Vector3();
        this._coneMat = new THREE.Matrix4();
        this._coneUp = new THREE.Vector3(0, 1, 0);
        this.headlightCones = null;
        this.initHeadlightCones();
    }

    createConeTexture() {
        if (typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const vertical = ctx.createLinearGradient(0, 0, 0, size);
        vertical.addColorStop(0, 'rgba(255,245,220,0.9)');
        vertical.addColorStop(0.25, 'rgba(255,242,214,0.58)');
        vertical.addColorStop(0.55, 'rgba(255,242,214,0.24)');
        vertical.addColorStop(0.82, 'rgba(255,242,214,0.06)');
        vertical.addColorStop(1, 'rgba(255,242,214,0)');
        ctx.fillStyle = vertical;
        ctx.fillRect(0, 0, size, size);
        ctx.globalCompositeOperation = 'destination-in';
        const horizontal = ctx.createLinearGradient(0, 0, size, 0);
        horizontal.addColorStop(0, 'rgba(0,0,0,0)');
        horizontal.addColorStop(0.18, 'rgba(0,0,0,0.65)');
        horizontal.addColorStop(0.32, 'rgba(0,0,0,1)');
        horizontal.addColorStop(0.68, 'rgba(0,0,0,1)');
        horizontal.addColorStop(0.82, 'rgba(0,0,0,0.65)');
        horizontal.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = horizontal;
        ctx.fillRect(0, 0, size, size);
        const texture = new THREE.CanvasTexture(canvas);
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.colorSpace = THREE.SRGBColorSpace;
        return texture;
    }

    initHeadlightCones() {
        const capacity = 32; // Two beams per car, one for motorcycles.
        // A soft pool on the pavement and a tapered volume in the mist share
        // a single instanced draw. Texture V=1 is the bright end at the lamp.
        const pool = new THREE.BufferGeometry();
        pool.setAttribute('position', new THREE.Float32BufferAttribute([
            -.32, .026, 0, .32, .026, 0,
            -.84, .026, 1.6, .84, .026, 1.6,
            -1.95, .026, 9, 1.95, .026, 9
        ], 3));
        pool.setAttribute('uv', new THREE.Float32BufferAttribute([0,1, 1,1, 0,.86, 1,.86, 0,0, 1,0], 2));
        pool.setIndex([0,1,2, 1,3,2, 2,3,4, 3,5,4]);
        pool.computeVertexNormals();
        const tint = new THREE.BufferAttribute(new Float32Array(6 * 4), 4);
        for (let i = 0; i < 6; i++) tint.setXYZW(i, 1, 1, 1, i < 2 ? 0 : .76);
        pool.setAttribute('color', tint);

        const beam = new THREE.CylinderGeometry(.09, 1.45, 8, 14, 1, true)
            .rotateX(-Math.PI / 2).translate(0, 0, 4);
        const { position, uv } = beam.attributes;
        const scattering = new THREE.BufferAttribute(new Float32Array(position.count * 4), 4);
        for (let i = 0; i < position.count; i++) {
            position.setY(i, .7 + position.getY(i) * .48 - position.getZ(i) * .055);
            uv.setX(i, .5);
            scattering.setXYZW(i, 1, 1, 1, .085);
        }
        beam.setAttribute('color', scattering);
        const geo = mergeGeometries([pool, beam]);
        const mat = new THREE.MeshBasicMaterial({
            map: this.createConeTexture(),
            vertexColors: true,
            color: 0xfff2d6,
            transparent: true,
            opacity: 0.5,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide
        });
        this.headlightCones = new THREE.InstancedMesh(geo, mat, capacity);
        this.headlightCones.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.headlightCones.frustumCulled = false;
        this.headlightCones.count = 0;
        this.headlightCones.renderOrder = 5;
        this.scene.add(this.headlightCones);
    }

    // Cone width/length per vehicle type (semi throws farther, bike narrower).
    getConeScale(vehicleType, out) {
        if (vehicleType === VEHICLE_TYPES.SEMI) return out.set(1.3, 1, 1.4);
        if (vehicleType === VEHICLE_TYPES.MOTORCYCLE) return out.set(0.5, 1, 0.6);
        if (vehicleType === VEHICLE_TYPES.TRUCK) return out.set(1.1, 1, 1.0);
        return out.set(1, 1, 1);
    }

    getConeFrontZ(vehicleType) {
        if (vehicleType === VEHICLE_TYPES.SEMI) return 4.32;
        if (vehicleType === VEHICLE_TYPES.MOTORCYCLE) return 1.22;
        if (vehicleType === VEHICLE_TYPES.TRUCK) return 2.48;
        if (vehicleType === VEHICLE_TYPES.SUV) return 2.18;
        if (vehicleType === VEHICLE_TYPES.SEDAN) return 2.38;
        return 2.36;
    }

    updateHeadlightCones() {
        if (!this.headlightCones) return;
        let idx = 0;
        const cap = this.headlightCones.instanceMatrix.count;
        for (const car of this.cars) {
            if (car.isStealth || idx >= cap) continue;
            const mesh = car.mesh;
            this._coneQuat.setFromAxisAngle(this._coneUp, mesh.rotation.y);
            this.getConeScale(car.vehicleType, this._coneScl);
            const bike = car.vehicleType === VEHICLE_TYPES.MOTORCYCLE;
            const front = this.getConeFrontZ(car.vehicleType);
            for (let lamp = 0; lamp < (bike ? 1 : 2) && idx < cap; lamp++) {
                const x = bike ? 0 : (lamp ? .62 : -.62);
                this._conePos.set(x, 0, front).applyQuaternion(this._coneQuat).add(mesh.position);
                this._coneMat.compose(this._conePos, this._coneQuat, this._coneScl);
                this.headlightCones.setMatrixAt(idx++, this._coneMat);
            }
        }
        this.headlightCones.count = idx;
        this.headlightCones.instanceMatrix.needsUpdate = true;
    }

    createGlowTexture() {
        if (typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const c = size / 2;
        const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
        grad.addColorStop(0, 'rgba(255,255,255,1)');
        grad.addColorStop(0.18, 'rgba(255,255,255,0.85)');
        grad.addColorStop(0.42, 'rgba(255,255,255,0.36)');
        grad.addColorStop(0.72, 'rgba(255,255,255,0.08)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
        const texture = new THREE.CanvasTexture(canvas);
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.colorSpace = THREE.SRGBColorSpace;
        return texture;
    }

    // One Points cloud for every vehicle light halo => 2 extra draw calls total
    // instead of per-car sprites.
    initLightGlows() {
        const maxPoints = 32 * 3; // two headlights and one taillight per vehicle
        this.lightGlowPositions = new Float32Array(maxPoints * 3);
        const colors = new Float32Array(maxPoints * 3);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(this.lightGlowPositions, 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        const material = new THREE.PointsMaterial({
            size: 1.6,
            map: this._glowTexture,
            vertexColors: true,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            sizeAttenuation: true
        });
        this.lightGlows = new THREE.Points(geometry, material);
        this.lightGlows.frustumCulled = false;
        this.lightGlows.geometry.setDrawRange(0, 0);
        this.scene.add(this.lightGlows);
    }

    createLicensePlateTexture() {
        if (typeof document === 'undefined') return null;
        const w = 256;
        const h = 128;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = '#f2f2ee';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#1f3b73';
        ctx.lineWidth = 6;
        ctx.strokeRect(5, 5, w - 10, h - 10);

        ctx.fillStyle = '#c82020';
        ctx.font = 'italic 700 22px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('California', w / 2, 32);

        ctx.fillStyle = '#18346e';
        ctx.font = '800 50px monospace';
        ctx.fillText('8NWT409', w / 2, 92);

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        return tex;
    }

    createSharedMaterials() {
        const glassMat = this.isLowEnd
            ? new THREE.MeshStandardMaterial({
                color: 0x142437,
                roughness: 0.08, metalness: 0.35
            })
            : new THREE.MeshPhysicalMaterial({
                color: 0x142437,
                roughness: 0.08, metalness: 0.35,
                clearcoat: 1.0, clearcoatRoughness: 0.05, reflectivity: 0.95
            });
        const plateTex = this.createLicensePlateTexture();
        return {
            glass: glassMat,
            glassStealth: new THREE.MeshStandardMaterial({
                color: 0x111118,
                roughness: 0.05, metalness: 0.9
            }),
            wheel: new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.85 }),
            hubcap: new THREE.MeshStandardMaterial({ color: 0xa5b2be, roughness: 0.29, metalness: 0.55 }),
            chrome: new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.12, metalness: 0.95 }),
            rubber: new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.95 }),
            mirror: new THREE.MeshStandardMaterial({ color: 0xaaccdd, roughness: 0.05, metalness: 1.0 }),
            seatBlack: new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 }),
            licensePlate: new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: plateTex,
                roughness: 0.42,
                metalness: 0.12
            }),
            headlightGlow: new THREE.MeshStandardMaterial({
                color: 0xf5f8ff, emissive: 0xe8f0ff, emissiveIntensity: 2.2
            }),
            headlightOff: new THREE.MeshStandardMaterial({
                color: 0x333340, roughness: 0.3, metalness: 0.6
            }),
            taillightOn: new THREE.MeshStandardMaterial({
                color: 0xff1a1a, emissive: 0xff0000, emissiveIntensity: 1.1
            }),
            taillightOff: new THREE.MeshStandardMaterial({
                color: 0x440000, emissive: 0x000000, emissiveIntensity: 0
            }),
            turnSignal: new THREE.MeshStandardMaterial({
                color: 0xffaa00, emissive: 0xffaa00, emissiveIntensity: 0.3
            })
        };
    }

    setRoadCurve(roadCurve) {
        this.roadCurve = roadCurve;
        this._curveLength = roadCurve ? roadCurve.getLength() : 0;
    }

    setDifficultyMultiplier(mult) {
        this.difficultyMultiplier = mult;
    }

    setQualityLevel(level) {
        this.qualityLevel = Math.max(0, Math.min(3, level | 0));

        if (this.qualityLevel <= 1) {
            this.maxCars = this.isLowEnd ? 6 : 8;
        } else if (this.qualityLevel === 2) {
            this.maxCars = this.isLowEnd ? 8 : 11;
        } else {
            this.maxCars = this.isLowEnd ? 9 : 14;
        }

        const showDynamicHeadlights = this.enableDynamicLights && this.qualityLevel >= 2;
        const showRiderDetail = this.qualityLevel >= 2;
        if (this.carPool) {
            this.carPool.forEach(pool => {
                pool.meshes.forEach(mesh => {
                    mesh.traverse(child => {
                        if (child.userData.carHeadlight) {
                            child.visible = showDynamicHeadlights;
                        }
                    });
                    if (mesh.userData.riderDetail) {
                        mesh.userData.riderDetail.visible = showRiderDetail;
                    }
                });
            });
        }
    }

    initPool() {
        const types = Object.values(VEHICLE_TYPES);
        for (const type of types) {
            const pool = { meshes: [], available: [] };
            for (let i = 0; i < 3; i++) {
                const mesh = this.copyVehicle(pool, type, false);
                mesh.visible = false;
                this.scene.add(mesh);
                pool.meshes.push(mesh);
                pool.available.push(mesh);
            }
            // Pre-create 1 stealth variant per type
            const stealthMesh = this.createVehicleMesh(true, type);
            stealthMesh.visible = false;
            stealthMesh.userData.isStealth = true;
            this.scene.add(stealthMesh);
            pool.meshes.push(stealthMesh);
            pool.available.push(stealthMesh);
            this.carPool.set(type, pool);
        }
    }

    // Merged meshes are immutable. Reuse their GPU buffers even when traffic
    // exceeds the initial pool instead of rebuilding a vehicle mid-frame.
    copyVehicle(pool, type, isStealth) {
        const source = pool?.meshes.find(mesh => !!mesh.userData.isStealth === isStealth);
        if (!source || this.enableDynamicLights) return this.createVehicleMesh(isStealth, type);

        const group = new THREE.Group();
        group.userData = { ...source.userData };
        if (!isStealth && (type === VEHICLE_TYPES.CAR || type === VEHICLE_TYPES.SEDAN || type === VEHICLE_TYPES.SUV)) {
            group.userData.bodyMat = this.createBodyMaterial(false, this.getRandomCarColor());
        }
        for (const child of source.children) {
            const copy = child.clone();
            if (child.userData.isBody) copy.material = group.userData.bodyMat;
            if (child === source.userData.riderDetail) group.userData.riderDetail = copy;
            group.add(copy);
        }
        return group;
    }

    acquireFromPool(vehicleType, isStealth) {
        const pool = this.carPool.get(vehicleType);
        if (pool) {
            const idx = pool.available.findIndex(m => !!m.userData.isStealth === isStealth);
            if (idx !== -1) {
                const mesh = pool.available.splice(idx, 1)[0];
                mesh.visible = true;
                return mesh;
            }
        }
        const mesh = this.copyVehicle(pool, vehicleType, isStealth);
        if (isStealth) mesh.userData.isStealth = true;
        this.scene.add(mesh);
        if (pool) pool.meshes.push(mesh);
        return mesh;
    }

    releaseToPool(car) {
        car.mesh.visible = false;
        const pool = this.carPool.get(car.vehicleType);
        if (pool) {
            pool.available.push(car.mesh);
        } else {
            this.scene.remove(car.mesh);
        }
    }

    getRandomVehicleType() {
        // Full traffic mix — cars/SUVs are Model 3 / Y / X family, truck is
        // Cybertruck-style, semi is Tesla Semi-style, plus motorcycles.
        const rand = Math.random();
        if (rand < 0.32) return VEHICLE_TYPES.CAR;      // Model 3
        if (rand < 0.52) return VEHICLE_TYPES.SEDAN;    // Model 3 variant
        if (rand < 0.70) return VEHICLE_TYPES.SUV;      // Model Y / X
        if (rand < 0.85) return VEHICLE_TYPES.TRUCK;    // Cybertruck-style
        if (rand < 0.92) return VEHICLE_TYPES.SEMI;     // Tesla Semi-style
        return VEHICLE_TYPES.MOTORCYCLE;
    }

    createVehicleMesh(isStealth, vehicleType) {
        let group;
        switch (vehicleType) {
            case VEHICLE_TYPES.MOTORCYCLE:
                group = this.createMotorcycleMesh(isStealth);
                break;
            case VEHICLE_TYPES.TRUCK:
                group = this.createTruckMesh(isStealth);
                break;
            case VEHICLE_TYPES.SEMI:
                group = this.createSemiMesh(isStealth);
                break;
            case VEHICLE_TYPES.SUV:
                group = this.createSUVMesh(isStealth);
                break;
            case VEHICLE_TYPES.SEDAN:
                group = this.createSedanMesh(isStealth);
                break;
            default:
                group = this.createCarMesh(isStealth);
                break;
        }
        // Merge static parts by material: ~25-100 meshes per vehicle → ~8-12.
        // Lights, targets and the rider-detail subgroup are preserved.
        return this.optimizeVehicle(group);
    }

    // Flatten every static mesh in the group into one merged mesh per
    // (material, detail-flag), baking local transforms. Runs once per pooled
    // vehicle at build time — zero per-frame cost, far fewer draw calls and
    // shadow casters at runtime.
    optimizeVehicle(group) {
        group.updateMatrixWorld(true);
        const inv = group.matrixWorld.clone().invert();
        const buckets = new Map(); // key -> { material, detail, geos, castShadow }
        const rel = new THREE.Matrix4();
        const meshes = [];
        group.traverse(child => { if (child.isMesh) meshes.push(child); });
        for (const mesh of meshes) {
            mesh.updateMatrix();
            rel.copy(inv).multiply(mesh.matrixWorld);
            let geo = mesh.geometry.clone().applyMatrix4(rel);
            if (geo.index) geo = geo.toNonIndexed();
            // Rider limbs live under the riderDetail subgroup so quality
            // scaling can hide them without touching the merged silhouette.
            let detail = false;
            let node = mesh.parent;
            while (node && node !== group) {
                if (node.name === 'riderDetail') { detail = true; break; }
                node = node.parent;
            }
            const key = `${mesh.material.uuid}:${detail ? 1 : 0}`;
            let bucket = buckets.get(key);
            if (!bucket) {
                bucket = { material: mesh.material, detail, geos: [], castShadow: false, receiveShadow: false };
                buckets.set(key, bucket);
            }
            bucket.geos.push(geo);
            bucket.castShadow = bucket.castShadow || mesh.castShadow;
            bucket.receiveShadow = bucket.receiveShadow || mesh.receiveShadow;
            mesh.geometry.dispose();
        }
        // Remove merged meshes (and the now-empty detail subgroup); keep lights.
        for (const mesh of meshes) mesh.parent.remove(mesh);
        for (const bucket of buckets.values()) {
            const merged = mergeGeometries(bucket.geos, false);
            for (const geo of bucket.geos) geo.dispose();
            const mergedMesh = new THREE.Mesh(merged, bucket.material);
            mergedMesh.castShadow = bucket.castShadow;
            mergedMesh.receiveShadow = bucket.receiveShadow;
            if (bucket.material === group.userData.bodyMat) mergedMesh.userData.isBody = true;
            if (bucket.detail) {
                let detailGroup = group.userData.riderDetail;
                if (!detailGroup || !detailGroup.parent) {
                    detailGroup = new THREE.Group();
                    detailGroup.name = 'riderDetail';
                    group.add(detailGroup);
                    group.userData.riderDetail = detailGroup;
                }
                detailGroup.add(mergedMesh);
            } else {
                group.add(mergedMesh);
            }
        }
        if (group.userData.riderDetail) {
            group.userData.riderDetail.visible = this.qualityLevel >= 2;
        }
        return group;
    }

    getRandomCarColor() {
        // Tesla-style palette: white, black, red, blue, silver, gray, midnight
        const colors = [0xf2f2f2, 0x1a1a1a, 0xb91c1c, 0x3e6ae1, 0xc5c9ce, 0x5c5e62, 0x1e3a5f, 0x8b7355];
        return colors[Math.floor(Math.random() * colors.length)];
    }

    cachedBodyMaterial(color, roughness, metalness, isStealth) {
        if (!this._bodyMatCache) this._bodyMatCache = new Map();
        const key = `${isStealth ? 's' : 'n'}:${color}:${roughness}:${metalness}`;
        let mat = this._bodyMatCache.get(key);
        if (!mat) {
            if (!this.isLowEnd) {
                mat = new THREE.MeshPhysicalMaterial({
                    color: isStealth ? 0x111111 : color,
                    roughness: isStealth ? 0.95 : roughness,
                    metalness: isStealth ? 0.1 : metalness,
                    clearcoat: isStealth ? 0.05 : 0.92,
                    clearcoatRoughness: isStealth ? 0.9 : 0.1,
                    reflectivity: isStealth ? 0.1 : 0.9
                });
            } else {
                mat = new THREE.MeshStandardMaterial({
                    color: isStealth ? 0x111111 : color,
                    roughness: isStealth ? 0.95 : roughness,
                    metalness: isStealth ? 0.1 : metalness
                });
            }
            this._bodyMatCache.set(key, mat);
        }
        return mat;
    }

    createBodyMaterial(isStealth, color) {
        return this.cachedBodyMaterial(color, 0.22, 0.72, isStealth);
    }

    // Loft rounded-rectangle cross-sections along the car's length. Unlike a
    // side-profile extrusion, this gives the nose, haunches and canopy their
    // own widths and slopes instead of reading as one tall rectangular slab.
    createLoftGeometry(stations) {
        const ring = [
            [0, 1], [0.35, 1], [0.64, 0.99], [0.86, 0.94], [0.98, 0.85],
            [1, 0.64], [1, 0.36], [0.96, 0.16], [0.82, 0.04], [0.5, 0],
            [0, 0], [-0.5, 0], [-0.82, 0.04], [-0.96, 0.16], [-1, 0.36],
            [-1, 0.64], [-0.98, 0.85], [-0.86, 0.94], [-0.64, 0.99], [-0.35, 1]
        ];
        const ringSize = ring.length;
        const positions = [];
        const uvs = [];
        const indices = [];

        for (let i = 0; i < stations.length; i++) {
            const station = stations[i];
            for (let j = 0; j < ringSize; j++) {
                const [x, y] = ring[j];
                positions.push(x * station.w, station.b + (station.t - station.b) * y, station.z);
                uvs.push(j / ringSize, i / (stations.length - 1));
            }
        }

        for (let i = 0; i < stations.length - 1; i++) {
            for (let j = 0; j < ringSize; j++) {
                const next = (j + 1) % ringSize;
                const a = i * ringSize + j;
                const b = i * ringSize + next;
                const c = (i + 1) * ringSize + j;
                const d = (i + 1) * ringSize + next;
                indices.push(a, c, b, b, c, d);
            }
        }

        const rearCenter = positions.length / 3;
        positions.push(0, (stations[0].b + stations[0].t) * 0.5, stations[0].z);
        uvs.push(0.5, 0);
        const frontCenter = positions.length / 3;
        const front = stations[stations.length - 1];
        positions.push(0, (front.b + front.t) * 0.5, front.z);
        uvs.push(0.5, 1);
        const frontStart = (stations.length - 1) * ringSize;

        for (let j = 0; j < ringSize; j++) {
            const next = (j + 1) % ringSize;
            indices.push(rearCenter, j, next);
            indices.push(frontCenter, frontStart + next, frontStart + j);
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        geometry.computeBoundingBox();
        return geometry;
    }

    addHeadlight(group, frontZ, yLight) {
        const light = new THREE.SpotLight(0xf5f8ff, 2.5, 25, 0.5, 0.6);
        light.position.set(0, yLight, frontZ);
        light.target.position.set(0, 0, frontZ + 20);
        light.castShadow = false;
        light.userData.carHeadlight = true;
        group.add(light);
        group.add(light.target);
    }

    addTeslaLights(group, isStealth, frontZ, rearZ, yLight = 0.58) {
        // Thin horizontal LED headlight bars
        const headMat = isStealth ? this.sharedMaterials.headlightOff : this.sharedMaterials.headlightGlow;
        const barGeo = new THREE.BoxGeometry(0.52, 0.055, 0.07);
        const leftBar = new THREE.Mesh(barGeo, headMat);
        leftBar.position.set(0.62, yLight, frontZ);
        group.add(leftBar);
        const rightBar = new THREE.Mesh(barGeo, headMat);
        rightBar.position.set(-0.62, yLight, frontZ);
        group.add(rightBar);

        // Amber corner markers
        const markerGeo = new THREE.BoxGeometry(0.12, 0.05, 0.05);
        const mL = new THREE.Mesh(markerGeo, this.sharedMaterials.turnSignal);
        mL.position.set(0.95, yLight, frontZ - 0.02);
        group.add(mL);
        const mR = new THREE.Mesh(markerGeo, this.sharedMaterials.turnSignal);
        mR.position.set(-0.95, yLight, frontZ - 0.02);
        group.add(mR);

        if (!isStealth && this.enableDynamicLights && this.qualityLevel >= 2) {
            this.addHeadlight(group, frontZ, yLight);
        }

        // Continuous red taillight bar
        const tailMat = isStealth ? this.sharedMaterials.taillightOff : this.sharedMaterials.taillightOn;
        const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.06, 0.06), tailMat);
        tailBar.position.set(0, yLight + 0.08, rearZ);
        group.add(tailBar);
    }

    addAeroWheels(group, xOffset, zOffset, radius = 0.34, zPos = 0) {
        const radialSegs = this.isLowEnd ? 6 : 8;
        const tubularSegs = this.isLowEnd ? 16 : 24;
        const hubSegs = this.isLowEnd ? 18 : 24;
        const capSegs = this.isLowEnd ? 12 : 18;
        const tireGeo = new THREE.TorusGeometry(radius * 0.78, radius * 0.22, radialSegs, tubularSegs);
        tireGeo.scale(1, 1, 1.5);
        const hubGeo = new THREE.CylinderGeometry(radius * 0.67, radius * 0.67, 0.19, hubSegs);
        const capGeo = new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, 0.03, capSegs);
        const spokeGeo = new THREE.BoxGeometry(0.022, radius * 0.56, 0.045);

        const positions = [
            { x: xOffset, z: zPos + zOffset },
            { x: -xOffset, z: zPos + zOffset },
            { x: xOffset, z: zPos - zOffset },
            { x: -xOffset, z: zPos - zOffset }
        ];

        positions.forEach(pos => {
            const side = Math.sign(pos.x);
            const outerX = pos.x + side * 0.115;
            const wheel = new THREE.Mesh(tireGeo, this.sharedMaterials.wheel);
            wheel.rotation.y = Math.PI / 2;
            wheel.position.set(pos.x, radius, pos.z);
            wheel.castShadow = true;
            group.add(wheel);

            const hub = new THREE.Mesh(hubGeo, this.sharedMaterials.rubber);
            hub.rotation.z = Math.PI / 2;
            hub.position.set(pos.x, radius, pos.z);
            group.add(hub);

            const rim = new THREE.Mesh(new THREE.RingGeometry(radius * 0.59, radius * 0.68, hubSegs), this.sharedMaterials.hubcap);
            rim.rotation.y = side * Math.PI / 2;
            rim.position.set(outerX, radius, pos.z);
            group.add(rim);

            for (let i = 0; i < 7; i++) {
                const angle = i * Math.PI * 2 / 7;
                const spoke = new THREE.Mesh(spokeGeo, this.sharedMaterials.hubcap);
                spoke.position.set(
                    outerX,
                    radius + Math.cos(angle) * radius * 0.36,
                    pos.z + Math.sin(angle) * radius * 0.36
                );
                spoke.rotation.x = angle + side * 0.18;
                group.add(spoke);
            }

            const cap = new THREE.Mesh(capGeo, this.sharedMaterials.hubcap);
            cap.rotation.z = Math.PI / 2;
            cap.position.set(outerX + side * 0.02, radius, pos.z);
            group.add(cap);
        });
    }

    addBarBetween(group, from, to, width, material) {
        const start = new THREE.Vector3(...from);
        const end = new THREE.Vector3(...to);
        const direction = end.clone().sub(start);
        const length = direction.length();
        const bar = new THREE.Mesh(new THREE.BoxGeometry(width, length, width), material);
        bar.position.copy(start).add(end).multiplyScalar(0.5);
        bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
        group.add(bar);
        return bar;
    }

    addWheelArchTrims(group, xOffset, zOffset, radius) {
        const archGeo = new THREE.TorusGeometry(
            radius + 0.025,
            0.022,
            4,
            this.isLowEnd ? 12 : 18,
            Math.PI
        );
        for (const side of [-1, 1]) {
            for (const z of [zOffset, -zOffset]) {
                const arch = new THREE.Mesh(archGeo, this.sharedMaterials.rubber);
                arch.rotation.y = Math.PI / 2;
                arch.position.set(side * (xOffset + 0.015), radius, z);
                group.add(arch);
            }
        }
    }

    // Cross-sections run rear to front so the surface normals face out.
    createModel3BodyGeometry() {
        return this.createLoftGeometry([
            { z: -2.36, w: 0.79, b: 0.30, t: 0.88 },
            { z: -2.26, w: 0.88, b: 0.25, t: 0.93 },
            { z: -1.65, w: 0.94, b: 0.20, t: 0.98 },
            { z: -0.45, w: 0.94, b: 0.19, t: 0.95 },
            { z: 0.90, w: 0.94, b: 0.20, t: 0.93 },
            { z: 1.45, w: 0.93, b: 0.21, t: 0.88 },
            { z: 2.18, w: 0.87, b: 0.24, t: 0.80 },
            { z: 2.36, w: 0.76, b: 0.27, t: 0.76 }
        ]);
    }

    createModel3CanopyGeometry() {
        return this.createCabinGeometry([
            [-1.91, 0.78, 0.95], [-1.44, 0.79, 1.16], [-0.9, 0.78, 1.39],
            [-0.35, 0.78, 1.44], [0.14, 0.78, 1.39], [0.98, 0.8, 0.91]
        ], 0.86);
    }

    createCabinGeometry(profile, base) {
        return this.createLoftGeometry(profile.map(([z, w, t]) => ({ z, w, b: base, t })));
    }

    createCarMesh(isStealth) {
        const group = this.buildPassengerVehicle(isStealth, {
            body: this.createModel3BodyGeometry(),
            glass: this.createModel3CanopyGeometry(),
            width: 0.94, front: 2.36, rear: -2.36, axle: 1.44, radius: 0.34,
            belt: 0.92, roof: 1.44, rearWindow: -1.87, rearPillar: -0.90
        });
        group.userData.isModel3 = true;
        return group;
    }

    createSedanMesh(isStealth) {
        const group = this.createCarMesh(isStealth);
        group.userData.isLongRange = true;
        return group;
    }

    createSUVMesh(isStealth) {
        const group = this.buildPassengerVehicle(isStealth, {
            body: this.createLoftGeometry([
                { z: -2.18, w: 0.89, b: 0.36, t: 1.02 },
                { z: -2.02, w: 0.99, b: 0.29, t: 1.08 },
                { z: -1.45, w: 1.02, b: 0.25, t: 1.09 },
                { z: 0.85, w: 1.02, b: 0.25, t: 1.04 },
                { z: 1.5, w: 1.01, b: 0.28, t: 0.98 },
                { z: 2.04, w: 0.96, b: 0.31, t: 0.88 },
                { z: 2.18, w: 0.86, b: 0.34, t: 0.83 }
            ]),
            glass: this.createCabinGeometry([
                [-2.06, 0.85, 1.06], [-1.46, 0.86, 1.56], [-0.8, 0.86, 1.63],
                [-0.35, 0.86, 1.64], [0.14, 0.86, 1.59], [0.98, 0.88, 1.01]
            ], 0.96),
            width: 1.02, front: 2.18, rear: -2.18, axle: 1.40, radius: 0.38,
            belt: 1.02, roof: 1.64, rearWindow: -2.04, rearPillar: -1.46
        });
        group.userData.isModelYX = true;
        return group;
    }

    createTruckMesh(isStealth) {
        const group = this.buildPassengerVehicle(isStealth, {
            body: this.createLoftGeometry([
                { z: -2.55, w: 0.97, b: 0.39, t: 1.09 },
                { z: -2.40, w: 1.03, b: 0.33, t: 1.12 },
                { z: -1.2, w: 1.03, b: 0.30, t: 1.14 },
                { z: 0.94, w: 1.03, b: 0.30, t: 1.06 },
                { z: 2.35, w: 1.0, b: 0.36, t: 0.88 },
                { z: 2.48, w: 0.94, b: 0.40, t: 0.83 }
            ]),
            glass: this.createCabinGeometry([
                [-1.24, 0.87, 1.09], [-1.05, 0.87, 1.65], [-0.35, 0.87, 1.73],
                [0.14, 0.87, 1.68], [0.98, 0.89, 1.05]
            ], 0.99),
            width: 1.03, front: 2.48, rear: -2.55, axle: 1.60, radius: 0.42,
            belt: 1.06, roof: 1.73, rearWindow: -1.24, rearPillar: -1.05,
            pickup: true
        });
        group.userData.isCybertruck = true;
        return group;
    }

    buildPassengerVehicle(isStealth, spec) {
        const { body, glass, width, front, rear, axle, radius, belt, roof, rearWindow, rearPillar, pickup } = spec;
        const group = new THREE.Group();
        const paint = pickup
            ? this.cachedBodyMaterial(0xb9bdc2, 0.32, 0.65, isStealth)
            : this.createBodyMaterial(isStealth, this.getRandomCarColor());
        group.userData.bodyMat = paint;
        const mats = this.sharedMaterials;
        const shell = new THREE.Mesh(body, paint);
        shell.castShadow = shell.receiveShadow = true;
        group.add(shell, new THREE.Mesh(glass, isStealth ? mats.glassStealth : mats.glass));

        const bar = (a, b, size, mat) => this.addBarBetween(group, a, b, size, mat);
        const panel = (x, y, z, w, h, d, material) => {
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
            mesh.position.set(x, y, z);
            group.add(mesh);
        };
        const head = isStealth ? mats.headlightOff : mats.headlightGlow;
        const tail = isStealth ? mats.taillightOff : mats.taillightOn;
        const glassWidth = width - 0.16;
        for (const side of [-1, 1]) {
            const x = side * width;
            const edge = side * glassWidth;
            const rail = edge * 0.87;
            // Framed windshield, roof rails, B and C pillars, and belt trim.
            bar([edge, belt, 0.95], [rail, roof - 0.06, 0.14], 0.055, paint);
            bar([rail, roof - 0.06, 0.14], [rail, roof - 0.015, -0.35], 0.055, paint);
            bar([rail, roof - 0.015, -0.35], [rail, roof - 0.065, rearPillar], 0.055, paint);
            bar([rail, roof - 0.065, rearPillar], [edge, belt, rearWindow], 0.085, paint);
            bar([edge, belt, -0.35], [edge, roof - 0.10, -0.35], 0.065, mats.rubber);
            bar([edge, belt, 0.97], [edge, belt + 0.045, rearWindow], 0.028, mats.rubber);

            bar([x, belt - 0.13, -0.35], [x, radius, -0.35], 0.012, mats.rubber);
            for (const z of [-0.84, -0.13]) panel(x, belt - 0.14, z, 0.025, 0.035, 0.18, mats.hubcap);
            panel(x, radius - 0.055, 0, 0.06, 0.09, 2 * (axle - radius), mats.rubber);
            bar([edge, belt, 0.68], [x + side * 0.08, belt + 0.12, 0.63], 0.05, mats.rubber);
            panel(x + side * 0.08, belt + 0.13, 0.62, 0.21, 0.105, 0.14, paint);

            // Recessed light surrounds and wraparound LED strips.
            bar([side * 0.32, 0.68, front - 0.035], [x * 0.83, 0.71, front - 0.035], 0.125, mats.rubber);
            bar([side * 0.34, 0.69, front + 0.015], [x * 0.84, 0.72, front + 0.015], 0.065, head);
            const frontCorner = [x * (pickup ? 0.95 : 0.89), 0.73, front - 0.035];
            const rearCorner = [x * (pickup ? 0.97 : 0.92), 0.77, rear + 0.03];
            bar([x * 0.84, 0.72, front + 0.015], frontCorner, 0.055, head);
            bar(frontCorner, [x * (pickup ? 0.99 : 0.94), 0.75, front - 0.22], 0.045, head);
            bar([x * 0.86, 0.76, rear], rearCorner, 0.07, tail);
            bar(rearCorner, [x, 0.80, rear + 0.24], 0.07, tail);
            bar([x * 0.86, 0.76, rear], [x * 0.73, 0.66, rear - 0.018], 0.05, tail);
        }
        if (pickup) {
            panel(0, 1.10, -1.87, 1.78, 0.10, 1.21, mats.rubber);
            panel(0, 0.7, front, 0.70, 0.04, 0.06, head);
        }
        panel(0, 0.76, rear, width * 1.74, 0.062, 0.07, tail);
        panel(0, radius + 0.045, front, 1.24, 0.12, 0.05, mats.rubber);
        panel(0, radius + 0.035, rear, 1.48, 0.10, 0.06, mats.rubber);
        panel(0, 0.575, rear, 0.44, 0.13, 0.04, mats.licensePlate || mats.hubcap);
        this.addAeroWheels(group, width - 0.055, axle, radius);
        this.addWheelArchTrims(group, width, axle, radius);
        if (!isStealth && this.enableDynamicLights && this.qualityLevel >= 2) {
            this.addHeadlight(group, front, 0.7);
        }
        return group;
    }

    createSemiMesh(isStealth) {
        const group = new THREE.Group();
        const bodyColor = isStealth ? 0x111111 : this.getRandomCarColor();
        const cabMat = this.cachedBodyMaterial(bodyColor, 0.35, 0.5, isStealth);
        const glassMat = isStealth ? this.sharedMaterials.glassStealth : this.sharedMaterials.glass;

        // Cab body
        const cab = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.7, 2.5), cabMat);
        cab.position.set(0, 1.35, 3);
        cab.castShadow = true;
        group.add(cab);

        // Cab roof / air deflector
        const deflector = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.7, 1.3), cabMat);
        deflector.position.set(0, 2.5, 3.3);
        group.add(deflector);
        // Deflector sloped front
        const deflSlope = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.15, 0.8), cabMat);
        deflSlope.position.set(0, 2.88, 3.0);
        deflSlope.rotation.x = 0.5;
        group.add(deflSlope);

        // Windshield
        const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.85, 0.08), glassMat);
        windshield.position.set(0, 2.1, 4.28);
        windshield.rotation.x = 0.12;
        group.add(windshield);

        // Side windows
        const sideGeo = new THREE.BoxGeometry(0.06, 0.65, 1.6);
        const sideL = new THREE.Mesh(sideGeo, glassMat);
        sideL.position.set(1.22, 2.0, 3);
        group.add(sideL);
        const sideR = new THREE.Mesh(sideGeo, glassMat);
        sideR.position.set(-1.22, 2.0, 3);
        group.add(sideR);

        // Tesla Semi: body-color aero bumper, closed nose (no grille, no diesel parts)
        const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.4, 0.3), cabMat);
        bumper.position.set(0, 0.5, 4.35);
        group.add(bumper);

        // Closed aero panel + thin lower intake
        const aeroPanel = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.5, 0.06), cabMat);
        aeroPanel.position.set(0, 0.95, 4.28);
        group.add(aeroPanel);
        const intake = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.12, 0.06), this.sharedMaterials.rubber);
        intake.position.set(0, 0.62, 4.30);
        group.add(intake);

        // Aero side skirts instead of fuel tanks
        const skirtGeo = new THREE.BoxGeometry(0.25, 0.5, 1.8);
        const skirtL = new THREE.Mesh(skirtGeo, cabMat);
        skirtL.position.set(1.30, 0.5, 2.2);
        group.add(skirtL);
        const skirtR = new THREE.Mesh(skirtGeo, cabMat);
        skirtR.position.set(-1.30, 0.5, 2.2);
        group.add(skirtR);

        // Flush steps
        const stepGeo = new THREE.BoxGeometry(0.3, 0.08, 0.6);
        const stepL = new THREE.Mesh(stepGeo, this.sharedMaterials.rubber);
        stepL.position.set(1.25, 0.3, 3.5);
        group.add(stepL);
        const stepR = new THREE.Mesh(stepGeo, this.sharedMaterials.rubber);
        stepR.position.set(-1.25, 0.3, 3.5);
        group.add(stepR);

        // Camera pods instead of large diesel mirrors (Tesla Semi has no big mirrors)
        const podGeo = new THREE.BoxGeometry(0.18, 0.1, 0.3);
        const podL = new THREE.Mesh(podGeo, this.sharedMaterials.rubber);
        podL.position.set(1.30, 2.1, 3.8);
        group.add(podL);
        const podR = new THREE.Mesh(podGeo, this.sharedMaterials.rubber);
        podR.position.set(-1.30, 2.1, 3.8);
        group.add(podR);

        // Trailer
        const trailerMat = new THREE.MeshStandardMaterial({
            color: isStealth ? 0x0a0a0a : 0xcccccc,
            roughness: 0.8
        });
        const trailer = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.8, 8), trailerMat);
        trailer.position.set(0, 1.9, -2.5);
        trailer.castShadow = true;
        group.add(trailer);

        // Trailer underframe
        const frame = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.15, 8), this.sharedMaterials.rubber);
        frame.position.set(0, 0.4, -2.5);
        group.add(frame);

        // Mud flaps behind trailer wheels
        const flapGeo = new THREE.BoxGeometry(0.5, 0.4, 0.05);
        const flapL = new THREE.Mesh(flapGeo, this.sharedMaterials.rubber);
        flapL.position.set(1.2, 0.35, -4.2);
        group.add(flapL);
        const flapR = new THREE.Mesh(flapGeo, this.sharedMaterials.rubber);
        flapR.position.set(-1.2, 0.35, -4.2);
        group.add(flapR);

        // Rear reflectors
        const reflGeo = new THREE.BoxGeometry(0.2, 0.2, 0.04);
        const reflMat = new THREE.MeshStandardMaterial({
            color: 0xff4400, emissive: 0xff2200, emissiveIntensity: 0.2
        });
        const reflL = new THREE.Mesh(reflGeo, reflMat);
        reflL.position.set(1.1, 1.0, -6.52);
        group.add(reflL);
        const reflR = new THREE.Mesh(reflGeo, reflMat);
        reflR.position.set(-1.1, 1.0, -6.52);
        group.add(reflR);

        // Wheels - cab
        this.addWheels(group, 1.1, 0.8, 0.42, 3);
        // Wheels - trailer front
        this.addWheels(group, 1.2, 0.8, 0.42, -1);
        // Wheels - trailer back
        this.addWheels(group, 1.2, 0.8, 0.42, -3.5);

        this.addTeslaLights(group, isStealth, 4.32, -6.52, 0.95);

        group.userData.isLarge = true;
        return group;
    }

    // Helper: realistic spoked wheel with tire, rim, spokes, brake disc + caliper.
    addMotoWheel(group, z, radius = 0.35) {
        const y = radius;
        // Tire (torus) — axle along X
        const tire = new THREE.Mesh(
            new THREE.TorusGeometry(radius - 0.075, 0.075, 10, 22),
            this.sharedMaterials.wheel
        );
        tire.rotation.y = Math.PI / 2;
        tire.position.set(0, y, z);
        tire.castShadow = true;
        group.add(tire);

        // Rim ring
        const rim = new THREE.Mesh(
            new THREE.TorusGeometry(radius * 0.52, 0.022, 8, 20),
            this.sharedMaterials.hubcap
        );
        rim.rotation.y = Math.PI / 2;
        rim.position.set(0, y, z);
        group.add(rim);

        // Spokes (5 thin blades in the YZ plane)
        const spokeLen = radius * 0.95;
        const spokeGeo = new THREE.BoxGeometry(0.022, spokeLen, 0.035);
        for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2;
            const spoke = new THREE.Mesh(spokeGeo, this.sharedMaterials.hubcap);
            spoke.position.set(0, y, z);
            spoke.rotation.x = a;
            // Offset so each spoke runs hub → rim instead of through the hub
            spoke.translateY(spokeLen * 0.5 - 0.03);
            group.add(spoke);
        }

        // Hub
        const hub = new THREE.Mesh(
            new THREE.CylinderGeometry(0.05, 0.05, 0.09, 10),
            this.sharedMaterials.hubcap
        );
        hub.rotation.z = Math.PI / 2;
        hub.position.set(0, y, z);
        group.add(hub);

        // Brake disc (steel) + caliper (dark) on the left side
        const disc = new THREE.Mesh(
            new THREE.CylinderGeometry(radius * 0.42, radius * 0.42, 0.02, 18),
            this.sharedMaterials.chrome
        );
        disc.rotation.z = Math.PI / 2;
        disc.position.set(0.055, y, z);
        group.add(disc);
        const caliper = new THREE.Mesh(
            new THREE.BoxGeometry(0.05, 0.1, 0.07),
            this.sharedMaterials.rubber
        );
        caliper.position.set(0.055, y + radius * 0.3, z - radius * 0.18);
        group.add(caliper);
    }

    createMotorcycleMesh(isStealth) {
        // Realistic sport-touring motorcycle with rider — spoked wheels, fairing,
        // sculpted tank/tail, detailed engine + exhaust, articulated rider.
        const group = new THREE.Group();
        const bodyColor = isStealth ? 0x111111 : this.getRandomCarColor();
        const bodyMat = new THREE.MeshStandardMaterial({
            color: bodyColor,
            roughness: isStealth ? 0.95 : 0.25,
            metalness: isStealth ? 0.1 : 0.75
        });
        const darkPlastic = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.6, metalness: 0.2 });
        const glassMat = isStealth ? this.sharedMaterials.glassStealth : this.sharedMaterials.glass;

        // YXZ so rotation.z leans the bike around its local forward axis.
        group.rotation.order = 'YXZ';

        // Rider limbs live here; merged separately so low quality can hide them.
        const riderDetail = new THREE.Group();
        riderDetail.name = 'riderDetail';
        group.add(riderDetail);

        // ── Wheels (tire + rim + spokes + brake hardware) ──
        this.addMotoWheel(group, 1.1, 0.35);
        this.addMotoWheel(group, -0.7, 0.35);

        // ── Front end: dual forks, triple clamp, fender ──
        const forkOuterGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.5, 8);
        const forkInnerGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.35, 8);
        for (const side of [0.09, -0.09]) {
            const lower = new THREE.Mesh(forkOuterGeo, darkPlastic);
            lower.position.set(side, 0.42, 1.02);
            lower.rotation.x = 0.32;
            group.add(lower);
            const stanchion = new THREE.Mesh(forkInnerGeo, this.sharedMaterials.chrome);
            stanchion.position.set(side, 0.72, 0.90);
            stanchion.rotation.x = 0.32;
            group.add(stanchion);
        }
        // Triple clamp + steering stem
        const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.12), darkPlastic);
        clamp.position.set(0, 0.94, 0.80);
        group.add(clamp);

        // Front fender hugging the tire (curved segment)
        const fenderGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.16, 12, 1, true, -0.5, 1.1);
        const fenderF = new THREE.Mesh(fenderGeo, bodyMat);
        fenderF.rotation.z = Math.PI / 2;
        fenderF.rotation.y = Math.PI / 2;
        fenderF.position.set(0, 0.35, 1.1);
        group.add(fenderF);

        // ── Fairing: nose cone + side panels + windscreen ──
        const nose = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.42), bodyMat);
        nose.position.set(0, 0.78, 1.02);
        nose.rotation.x = 0.28;
        nose.castShadow = true;
        group.add(nose);
        for (const side of [0.20, -0.20]) {
            const panel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.7), bodyMat);
            panel.position.set(side, 0.62, 0.68);
            panel.rotation.x = 0.12;
            panel.castShadow = true;
            group.add(panel);
            // Fairing vent (dark inset)
            const vent = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12, 0.3), darkPlastic);
            vent.position.set(side + (side > 0 ? 0.035 : -0.035), 0.60, 0.68);
            group.add(vent);
        }
        // Clear windscreen
        const screen = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.04, 0.34), glassMat);
        screen.position.set(0, 1.02, 0.86);
        screen.rotation.x = -0.55;
        group.add(screen);

        // ── Frame: twin spars + swingarm + chain ──
        for (const side of [0.09, -0.09]) {
            const spar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 1.1), darkPlastic);
            spar.position.set(side, 0.68, 0.05);
            spar.rotation.x = -0.08;
            group.add(spar);
            // Swingarm blade pivot → rear axle
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.95), darkPlastic);
            arm.position.set(side * 1.6, 0.38, -0.28);
            group.add(arm);
        }
        // Rear shock
        const shock = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.35, 8), this.sharedMaterials.turnSignal);
        shock.position.set(0, 0.55, -0.45);
        shock.rotation.x = 0.5;
        group.add(shock);
        // Chain (left side) + sprockets
        const chain = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 0.85), this.sharedMaterials.rubber);
        chain.position.set(-0.12, 0.36, -0.28);
        group.add(chain);
        const sprocket = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 12), this.sharedMaterials.hubcap);
        sprocket.rotation.z = Math.PI / 2;
        sprocket.position.set(-0.12, 0.35, -0.7);
        group.add(sprocket);

        // ── Sculpted fuel tank + cap ──
        const tankGeo = new THREE.SphereGeometry(0.5, 14, 12);
        const tank = new THREE.Mesh(tankGeo, bodyMat);
        tank.scale.set(0.46, 0.30, 0.85);
        tank.position.set(0, 0.82, 0.15);
        tank.castShadow = true;
        group.add(tank);
        // Knee dents (dark scallops each side)
        for (const side of [0.20, -0.20]) {
            const dent = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), darkPlastic);
            dent.scale.set(0.4, 0.7, 1.2);
            dent.position.set(side, 0.76, 0.05);
            group.add(dent);
        }
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 10), this.sharedMaterials.chrome);
        cap.position.set(0, 0.965, 0.22);
        group.add(cap);

        // ── Engine: crankcase + cooling fins + radiator + exhaust ──
        const crank = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.28, 0.45), this.sharedMaterials.hubcap);
        crank.position.set(0, 0.42, 0.15);
        group.add(crank);
        for (let i = 0; i < 4; i++) {
            const fin = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.02, 0.4), darkPlastic);
            fin.position.set(0, 0.36 + i * 0.055, 0.15);
            group.add(fin);
        }
        const radiator = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.28, 0.06), darkPlastic);
        radiator.position.set(0, 0.52, 0.62);
        radiator.rotation.x = 0.25;
        group.add(radiator);
        // Headers → collector → muffler (right side)
        for (const side of [0.08, -0.08]) {
            const header = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.5, 8), this.sharedMaterials.chrome);
            header.position.set(side, 0.38, 0.42);
            header.rotation.x = 1.1;
            group.add(header);
        }
        const midPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.7, 8), this.sharedMaterials.chrome);
        midPipe.rotation.x = Math.PI / 2;
        midPipe.position.set(0.16, 0.30, -0.15);
        group.add(midPipe);
        const mufflerGeo = new THREE.CylinderGeometry(0.055, 0.065, 0.55, 10);
        mufflerGeo.rotateX(Math.PI / 2);
        const muffler = new THREE.Mesh(mufflerGeo, this.sharedMaterials.chrome);
        muffler.position.set(0.24, 0.34, -0.62);
        group.add(muffler);
        const tipGeo = new THREE.CylinderGeometry(0.058, 0.058, 0.05, 10);
        tipGeo.rotateX(Math.PI / 2);
        const tip = new THREE.Mesh(tipGeo, darkPlastic);
        tip.position.set(0.24, 0.34, -0.90);
        group.add(tip);

        // ── Seat + tail unit ──
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.5), this.sharedMaterials.seatBlack);
        seat.position.set(0, 0.86, -0.30);
        group.add(seat);
        const pad = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.28), this.sharedMaterials.seatBlack);
        pad.position.set(0, 0.90, -0.60);
        group.add(pad);
        const tail = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.5), bodyMat);
        tail.position.set(0, 0.92, -0.72);
        tail.rotation.x = -0.18;
        tail.castShadow = true;
        group.add(tail);
        // Rear hugger fender over the wheel
        const hugger = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.4), darkPlastic);
        hugger.position.set(0, 0.62, -0.70);
        group.add(hugger);

        // ── Controls: clip-ons, grips, levers, mirrors, pegs ──
        for (const side of [1, -1]) {
            const clip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 8), darkPlastic);
            clip.rotation.z = Math.PI / 2;
            clip.rotation.y = side * 0.35;
            clip.position.set(side * 0.24, 0.98, 0.72);
            group.add(clip);
            const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.14, 8), this.sharedMaterials.rubber);
            grip.rotation.z = Math.PI / 2;
            grip.position.set(side * 0.38, 0.98, 0.66);
            group.add(grip);
            // Brake/clutch lever
            const lever = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.015, 0.03), this.sharedMaterials.chrome);
            lever.position.set(side * 0.32, 0.96, 0.76);
            lever.rotation.y = side * 0.3;
            group.add(lever);
            // Mirror stalk + head
            const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 6), darkPlastic);
            stalk.position.set(side * 0.26, 1.10, 0.74);
            stalk.rotation.z = side * -0.4;
            group.add(stalk);
            const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.04), darkPlastic);
            mirror.position.set(side * 0.32, 1.20, 0.74);
            group.add(mirror);
            const mirrorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.01), this.sharedMaterials.mirror);
            mirrorGlass.position.set(side * 0.32, 1.20, 0.765);
            group.add(mirrorGlass);
            // Foot peg + boot anchor
            const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 8), this.sharedMaterials.rubber);
            peg.rotation.z = Math.PI / 2;
            peg.position.set(side * 0.22, 0.32, -0.15);
            group.add(peg);
        }

        // ── Rider: leathers, limbs to bars/pegs, helmet with visor ──
        const leatherMat = new THREE.MeshStandardMaterial({ color: isStealth ? 0x0a0a0a : 0x1d1d20, roughness: 0.7 });
        // Hips on seat
        const hips = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.3), leatherMat);
        hips.position.set(0, 0.95, -0.32);
        group.add(hips);
        // Thighs (hips → knees hugging tank) + shins (knees → pegs) + boots
        for (const side of [0.13, -0.13]) {
            const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.28, 4, 8), leatherMat);
            thigh.position.set(side, 0.86, -0.02);
            thigh.rotation.x = 1.25;
            thigh.rotation.z = side > 0 ? -0.25 : 0.25;
            riderDetail.add(thigh);
            const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.26, 4, 8), leatherMat);
            shin.position.set(side * 1.35, 0.58, -0.10);
            shin.rotation.x = 0.25;
            riderDetail.add(shin);
            const boot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.26), this.sharedMaterials.rubber);
            boot.position.set(side * 1.4, 0.33, -0.12);
            riderDetail.add(boot);
        }
        // Torso leaning into the wind
        const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.36, 4, 10), leatherMat);
        torso.rotation.x = 0.85;
        torso.position.set(0, 1.18, -0.02);
        torso.castShadow = true;
        group.add(torso);
        // Race hump behind the neck
        const hump = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), leatherMat);
        hump.scale.set(1, 0.7, 1.3);
        hump.position.set(0, 1.28, -0.28);
        group.add(hump);
        // Shoulders + arms bent to the clip-ons + gloves
        for (const side of [0.19, -0.19]) {
            const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), leatherMat);
            shoulder.position.set(side, 1.28, 0.12);
            group.add(shoulder);
            const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.24, 4, 8), leatherMat);
            upperArm.position.set(side, 1.16, 0.32);
            upperArm.rotation.x = 0.9;
            riderDetail.add(upperArm);
            const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.26, 4, 8), leatherMat);
            forearm.position.set(side * 1.45, 1.04, 0.55);
            forearm.rotation.x = 1.15;
            forearm.rotation.z = side > 0 ? -0.35 : 0.35;
            riderDetail.add(forearm);
            const glove = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), this.sharedMaterials.rubber);
            glove.position.set(side * 1.95, 0.99, 0.66);
            riderDetail.add(glove);
        }

        // Helmet (chin bar + visor + spoiler)
        const helmetMat = new THREE.MeshStandardMaterial({
            color: isStealth ? 0x050505 : (Math.random() > 0.5 ? 0x222222 : bodyColor),
            roughness: 0.25, metalness: 0.3
        });
        const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.155, 14, 12), helmetMat);
        helmet.position.set(0, 1.44, 0.28);
        helmet.castShadow = true;
        group.add(helmet);
        const chinBar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.16), helmetMat);
        chinBar.position.set(0, 1.37, 0.38);
        group.add(chinBar);
        const visorMat = isStealth ? this.sharedMaterials.glassStealth : this.sharedMaterials.glass;
        const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.06), visorMat);
        visor.position.set(0, 1.44, 0.415);
        visor.rotation.x = -0.15;
        group.add(visor);
        const spoiler = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.08), helmetMat);
        spoiler.position.set(0, 1.50, 0.14);
        spoiler.rotation.x = 0.4;
        group.add(spoiler);

        // Dual LED headlights in the nose
        if (!isStealth) {
            for (const side of [0.09, -0.09]) {
                const lamp = new THREE.Mesh(
                    new THREE.SphereGeometry(0.055, 10, 10),
                    this.sharedMaterials.headlightGlow
                );
                lamp.position.set(side, 0.76, 1.22);
                lamp.scale.set(1, 0.7, 0.6);
                group.add(lamp);
            }
            // Front turn signals on stalks
            for (const side of [0.22, -0.22]) {
                const signal = new THREE.Mesh(
                    new THREE.BoxGeometry(0.06, 0.05, 0.04),
                    this.sharedMaterials.turnSignal
                );
                signal.position.set(side, 0.82, 0.98);
                group.add(signal);
            }

            if (this.enableDynamicLights && this.qualityLevel >= 2) {
                const light = new THREE.SpotLight(0xffffee, 1.5, 25, 0.4, 0.5);
                light.position.set(0, 0.76, 1.22);
                light.target.position.set(0, 0, 15);
                light.userData.carHeadlight = true;
                group.add(light);
                group.add(light.target);
            }
        }

        // LED taillight strip + rear signals + plate
        const tailMat = isStealth ? this.sharedMaterials.taillightOff : this.sharedMaterials.taillightOn;
        const taillight = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.04), tailMat);
        taillight.position.set(0, 0.92, -0.975);
        group.add(taillight);
        for (const side of [0.14, -0.14]) {
            const signal = new THREE.Mesh(
                new THREE.BoxGeometry(0.05, 0.04, 0.03),
                this.sharedMaterials.turnSignal
            );
            signal.position.set(side, 0.86, -0.96);
            group.add(signal);
        }
        const plate = new THREE.Mesh(
            new THREE.BoxGeometry(0.15, 0.1, 0.02),
            new THREE.MeshStandardMaterial({ color: 0xffffee, roughness: 0.5 })
        );
        plate.position.set(0, 0.72, -0.96);
        plate.rotation.x = -0.2;
        group.add(plate);

        group.userData.isMotorcycle = true;
        return group;
    }

    // ─── HELPER METHODS ────────────────────────────────────────────

    addWheels(group, xOffset, zOffset, radius = 0.35, zPos = 0) {
        const wheelGeo = new THREE.CylinderGeometry(radius, radius, 0.28, 10);
        const hubGeo = new THREE.CylinderGeometry(radius * 0.45, radius * 0.45, 0.3, 8);

        const positions = [
            { x: xOffset, z: zPos + zOffset },
            { x: -xOffset, z: zPos + zOffset },
            { x: xOffset, z: zPos - zOffset },
            { x: -xOffset, z: zPos - zOffset }
        ];

        positions.forEach(pos => {
            // Tire
            const wheel = new THREE.Mesh(wheelGeo, this.sharedMaterials.wheel);
            wheel.rotation.z = Math.PI / 2;
            wheel.position.set(pos.x, radius, pos.z);
            group.add(wheel);

            // Hubcap
            const hub = new THREE.Mesh(hubGeo, this.sharedMaterials.hubcap);
            hub.rotation.z = Math.PI / 2;
            hub.position.set(pos.x, radius, pos.z);
            group.add(hub);
        });
    }

    // ─── SPAWNING & MOVEMENT ───────────────────────────────────────

    spawnCar(elapsedTime) {
        // Determine if stealth car
        const elapsedMinutes = elapsedTime / 60;
        let stealthChance = this.baseStealthChance;
        if (elapsedMinutes > 2) {
            stealthChance += (elapsedMinutes - 2) * this.stealthChanceIncrease;
        }
        stealthChance *= this.difficultyMultiplier;
        const isStealth = Math.random() < stealthChance;

        // Get random vehicle type
        const vehicleType = this.getRandomVehicleType();
        const mesh = this.acquireFromPool(vehicleType, isStealth);

        const lane = (Math.random() > 0.5 ? 1 : -1) * this.roadWidth / 4;

        // Direction based on lane
        const direction = lane > 0 ? 1 : -1;

        // Start at either end of the road curve
        let startT, startPoint, startTangent;
        if (direction > 0) {
            startT = 0;
        } else {
            startT = 1;
        }

        if (this.roadCurve) {
            startPoint = this.roadCurve.getPoint(startT);
            startTangent = this.roadCurve.getTangent(startT);
        } else {
            startPoint = new THREE.Vector3(0, 0, direction > 0 ? -this.roadLength / 2 : this.roadLength / 2);
            startTangent = new THREE.Vector3(0, 0, direction > 0 ? 1 : -1);
        }

        // Calculate lane offset (perpendicular to road direction)
        const normal = new THREE.Vector3(-startTangent.z, 0, startTangent.x).normalize();
        const laneOffset = normal.clone().multiplyScalar(lane);
        const finalPosition = startPoint.clone().add(laneOffset);

        mesh.position.copy(finalPosition);

        // Rotate car to face direction of travel
        const angle = Math.atan2(startTangent.x, startTangent.z);
        mesh.rotation.y = angle + (direction > 0 ? 0 : Math.PI);

        // Speed varies by vehicle type
        let baseSpeed = 8;
        if (vehicleType === VEHICLE_TYPES.MOTORCYCLE) baseSpeed = 12;
        if (vehicleType === VEHICLE_TYPES.SEMI) baseSpeed = 6;
        if (vehicleType === VEHICLE_TYPES.TRUCK) baseSpeed = 7;

        const car = {
            mesh: mesh,
            lane: lane,
            direction: direction,
            speed: baseSpeed + Math.random() * 6,
            isStealth: isStealth,
            hasTriggeredNearMiss: false,
            vehicleType: vehicleType,
            curveT: startT,
            targetPosition: finalPosition.clone(),
            roll: 0,
            phase: Math.random() * Math.PI * 2
        };

        this.cars.push(car);
    }

    update(deltaTime, elapsedTime) {
        // Update spawn rate based on elapsed time
        const elapsedMinutes = elapsedTime / 60;
        const spawnInterval = this.baseSpawnInterval / ((1 + elapsedMinutes * 0.15) * this.difficultyMultiplier);

        // Spawn timer
        this.spawnTimer += deltaTime;
        if (this.spawnTimer >= spawnInterval && this.cars.length < this.maxCars) {
            this.spawnCar(elapsedTime);
            this.spawnTimer = 0;
        }

        // Update cooldown
        this.lastNearMiss += deltaTime;

        // Update each car
        for (let i = this.cars.length - 1; i >= 0; i--) {
            const car = this.cars[i];

            if (this.roadCurve) {
                // Move along the curved road (cached length — getLength() is costly)
                const curveLength = this._curveLength || (this._curveLength = this.roadCurve.getLength());
                const moveDistance = car.speed * deltaTime;
                const tDelta = moveDistance / curveLength;

                // Update curve position
                car.curveT += car.direction * tDelta;

                // Check if car reached end of road
                if (car.curveT > 1 || car.curveT < 0) {
                    this.releaseToPool(car);
                    this.cars.splice(i, 1);
                    continue;
                }

                // Get new position on curve (scratch vectors, no allocation)
                const curvePoint = this.roadCurve.getPointAt(car.curveT, this._tmpCurvePoint);
                const tangent = this.roadCurve.getTangentAt(car.curveT, this._tmpTangent);

                // Calculate lane offset
                this._tmpNormal.set(-tangent.z, 0, tangent.x).normalize();
                this._tmpLaneOffset.copy(this._tmpNormal).multiplyScalar(car.lane);
                this._tmpTargetPos.copy(curvePoint).add(this._tmpLaneOffset);

                // Match the lane even at low frame rates.
                car.mesh.position.copy(this._tmpTargetPos);

                // Smooth rotation
                const targetAngle = Math.atan2(tangent.x, tangent.z) + (car.direction > 0 ? 0 : Math.PI);
                const currentRotation = car.mesh.rotation.y;

                let angleDiff = targetAngle - currentRotation;
                while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
                while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
                car.mesh.rotation.y = currentRotation + angleDiff * (1 - Math.exp(-18 * deltaTime));

                // Motorcycles lean into curvature plus a faint idle sway.
                if (car.vehicleType === VEHICLE_TYPES.MOTORCYCLE) {
                    const targetRoll = THREE.MathUtils.clamp(-angleDiff * 6, -0.28, 0.28) +
                        Math.sin(elapsedTime * 2.2 + car.phase) * 0.02;
                    car.roll += (targetRoll - car.roll) * Math.min(1, deltaTime * 6);
                    car.mesh.rotation.z = car.roll;
                }

            } else {
                // Fallback: straight road movement
                car.mesh.position.z += car.direction * car.speed * deltaTime;

                const removeZ = this.roadLength / 2 + 20;
                if (car.mesh.position.z > removeZ || car.mesh.position.z < -removeZ) {
                    this.releaseToPool(car);
                    this.cars.splice(i, 1);
                }
            }
        }

        this.updateLightGlows();
        this.updateHeadlightCones();
    }

    // Position the shared glow points at each active car's head/taillights.
    updateLightGlows() {
        if (!this.lightGlows) return;

        const positions = this.lightGlowPositions;
        const colors = this.lightGlows.geometry.attributes.color.array;
        const maxPoints = positions.length / 3;
        let idx = 0;

        for (let i = 0; i < this.cars.length; i++) {
            const car = this.cars[i];
            if (car.isStealth) continue;

            const mesh = car.mesh;
            const isSemi = car.vehicleType === VEHICLE_TYPES.SEMI;
            const isMoto = car.vehicleType === VEHICLE_TYPES.MOTORCYCLE;
            const isTruck = car.vehicleType === VEHICLE_TYPES.TRUCK;
            const isSUV = car.vehicleType === VEHICLE_TYPES.SUV;
            const isSedan = car.vehicleType === VEHICLE_TYPES.SEDAN;
            // Keep the glow sprites just outside the lamp lenses so the
            // depth buffer only hides them from behind the vehicle.
            const frontZ = this.getConeFrontZ(car.vehicleType) + 0.09;
            const backZ = (isSemi ? -6.52 : (isMoto ? -0.95 : (isTruck ? -2.55 : (isSUV ? -2.18 : (isSedan ? -2.38 : -2.36))))) - 0.09;
            const y = isSemi ? 0.9 : 0.7;
            const headlightOffsets = isMoto ? [0] : [-0.62, 0.62];
            if (idx + headlightOffsets.length + 1 > maxPoints) break;

            // Headlight halos (warm white) — at the car's local front corners
            const sin = Math.sin(mesh.rotation.y);
            const cos = Math.cos(mesh.rotation.y);
            for (const side of headlightOffsets) {
                positions[idx * 3] = mesh.position.x + cos * side + sin * frontZ;
                positions[idx * 3 + 1] = y;
                positions[idx * 3 + 2] = mesh.position.z - sin * side + cos * frontZ;
                colors[idx * 3] = 1.0;
                colors[idx * 3 + 1] = 0.93;
                colors[idx * 3 + 2] = 0.75;
                idx++;
            }

            // Taillight halo (red) — at the car's local rear
            positions[idx * 3] = mesh.position.x + sin * backZ;
            positions[idx * 3 + 1] = y;
            positions[idx * 3 + 2] = mesh.position.z + cos * backZ;
            colors[idx * 3] = 1.0;
            colors[idx * 3 + 1] = 0.12;
            colors[idx * 3 + 2] = 0.08;
            idx++;
            // Motorcycles carry a small strip — double the sample so the
            // additive Points blob reads at the same distance as car bars.
            if (isMoto && idx < maxPoints) {
                positions[idx * 3] = mesh.position.x + cos * 0.12 + sin * backZ;
                positions[idx * 3 + 1] = y;
                positions[idx * 3 + 2] = mesh.position.z - sin * 0.12 + cos * backZ;
                colors[idx * 3] = 1.0;
                colors[idx * 3 + 1] = 0.12;
                colors[idx * 3 + 2] = 0.08;
                idx++;
            }
        }

        this.lightGlows.geometry.setDrawRange(0, idx);
        this.lightGlows.geometry.attributes.position.needsUpdate = true;
        this.lightGlows.geometry.attributes.color.needsUpdate = true;
    }

    // ─── COLLISION DETECTION ───────────────────────────────────────

    // Writes a car's bounds into `out` (no allocation in hot loops).
    fillCarBox(car, out) {
        const pos = car.mesh.position;

        let halfWidth = 0.94;
        let halfLength = 2.36;

        if (car.vehicleType === VEHICLE_TYPES.MOTORCYCLE) {
            halfWidth = 0.3;
            halfLength = 1;
        } else if (car.vehicleType === VEHICLE_TYPES.SEMI) {
            halfWidth = 1.3;
            halfLength = 6.5;
        } else if (car.vehicleType === VEHICLE_TYPES.TRUCK) {
            halfWidth = 1;
            halfLength = 2.5;
        } else if (car.vehicleType === VEHICLE_TYPES.SUV) {
            halfWidth = 1.1;
            halfLength = 2.1;
        }

        out.minX = pos.x - halfWidth;
        out.maxX = pos.x + halfWidth;
        out.minZ = pos.z - halfLength;
        out.maxZ = pos.z + halfLength;
        return out;
    }

    _scratchCarBox() {
        if (!this._carBox) this._carBox = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
        return this._carBox;
    }

    // Test the player or newt in vehicle space as the car rounds the hairpin.
    intersectsCar(box, car, bounds) {
        const yaw = car.mesh.rotation?.y || 0;
        const sin = Math.sin(yaw), cos = Math.cos(yaw);
        const dx = (box.minX + box.maxX) / 2 - car.mesh.position.x;
        const dz = (box.minZ + box.maxZ) / 2 - car.mesh.position.z;
        const radius = (box.maxX - box.minX) / 2;
        return Math.abs(dx * cos - dz * sin) <= (bounds.maxX - bounds.minX) / 2 + radius &&
            Math.abs(dx * sin + dz * cos) <= (bounds.maxZ - bounds.minZ) / 2 + radius;
    }

    checkCollision(playerBox) {
        const carBox = this._scratchCarBox();
        for (const car of this.cars) {
            if (this.intersectsCar(playerBox, car, this.fillCarBox(car, carBox))) {
                return { collision: true, isStealth: car.isStealth };
            }
        }
        return { collision: false };
    }

    checkNearMiss(playerNearMissBox, playerCollisionBox) {
        if (this.lastNearMiss < this.nearMissCooldown) return null;

        const carBox = this._scratchCarBox();
        for (const car of this.cars) {
            if (car.hasTriggeredNearMiss) continue;

            this.fillCarBox(car, carBox);

            if (this.intersectsCar(playerNearMissBox, car, carBox) &&
                !this.intersectsCar(playerCollisionBox, car, carBox)) {
                car.hasTriggeredNearMiss = true;
                this.lastNearMiss = 0;
                return { nearMiss: true, isStealth: car.isStealth };
            }
        }
        return null;
    }

    getCarBoundingBox(car) {
        return this.fillCarBox(car, {
            minX: 0, maxX: 0, minZ: 0, maxZ: 0
        });
    }

    boxesIntersect(box1, box2) {
        return !(box1.maxX < box2.minX || box1.minX > box2.maxX ||
            box1.maxZ < box2.minZ || box1.minZ > box2.maxZ);
    }

    getCars() {
        return this.cars;
    }

    checkNewtCollisions(newts) {
        const crushedNewts = [];
        const carBox = this._carBox;
        const newtBox = this._newtBox;

        for (const car of this.cars) {
            this.fillCarBox(car, carBox);

            for (const newt of newts) {
                const newtPos = newt.mesh.position;
                newtBox.minX = newtPos.x - 0.3;
                newtBox.maxX = newtPos.x + 0.3;
                newtBox.minZ = newtPos.z - 0.3;
                newtBox.maxZ = newtPos.z + 0.3;

                if (this.intersectsCar(newtBox, car, carBox)) {
                    crushedNewts.push(newt);
                }
            }
        }

        return crushedNewts;
    }

    reset() {
        this.cars.forEach(car => {
            this.releaseToPool(car);
        });
        this.cars = [];
        this.spawnTimer = 0;
        this.lastNearMiss = 0;
        if (this.lightGlows) {
            this.lightGlows.geometry.setDrawRange(0, 0);
        }
        if (this.headlightCones) {
            this.headlightCones.count = 0;
        }
    }
}
