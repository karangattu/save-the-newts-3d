import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { CarManager } from '../../js/cars.js';

describe('CarManager logic', () => {
    test('setQualityLevel updates maxCars for low-end devices', () => {
        const manager = Object.create(CarManager.prototype);
        manager.isLowEnd = true;

        manager.setQualityLevel(1);
        expect(manager.maxCars).toBe(6);

        manager.setQualityLevel(2);
        expect(manager.maxCars).toBe(8);

        manager.setQualityLevel(3);
        expect(manager.maxCars).toBe(9);
    });

    test('setQualityLevel updates maxCars for regular devices', () => {
        const manager = Object.create(CarManager.prototype);
        manager.isLowEnd = false;

        manager.setQualityLevel(1);
        expect(manager.maxCars).toBe(8);

        manager.setQualityLevel(2);
        expect(manager.maxCars).toBe(11);

        manager.setQualityLevel(3);
        expect(manager.maxCars).toBe(14);
    });

    test('boxesIntersect returns true for overlap and edge-touching', () => {
        const manager = Object.create(CarManager.prototype);
        const a = { minX: 0, maxX: 2, minZ: 0, maxZ: 2 };

        expect(manager.boxesIntersect(a, { minX: 1, maxX: 3, minZ: 1, maxZ: 3 })).toBe(true);
        expect(manager.boxesIntersect(a, { minX: 2, maxX: 4, minZ: 2, maxZ: 4 })).toBe(true);
        expect(manager.boxesIntersect(a, { minX: 2.01, maxX: 4, minZ: 2.01, maxZ: 4 })).toBe(false);
    });

    test('getCarBoundingBox uses larger bounds for semi than motorcycle', () => {
        const manager = Object.create(CarManager.prototype);

        const semi = manager.getCarBoundingBox({
            vehicleType: 'semi',
            mesh: { position: { x: 10, z: -5 } }
        });

        const motorcycle = manager.getCarBoundingBox({
            vehicleType: 'motorcycle',
            mesh: { position: { x: 10, z: -5 } }
        });

        expect(semi.maxX - semi.minX).toBeGreaterThan(motorcycle.maxX - motorcycle.minX);
        expect(semi.maxZ - semi.minZ).toBeGreaterThan(motorcycle.maxZ - motorcycle.minZ);
    });

    test('vehicle collisions turn with the car at the creek crossing', () => {
        const manager = Object.create(CarManager.prototype);
        manager.cars = [{ vehicleType: 'car', mesh: {
            position: { x: 0, z: 0 }, rotation: { y: Math.PI / 2 }
        }}];
        const hit = (x, z) => manager.checkCollision({
            minX: x - 0.3, maxX: x + 0.3, minZ: z - 0.3, maxZ: z + 0.3
        }).collision;
        expect(hit(2, 0)).toBe(true);
        expect(hit(0, 2)).toBe(false);
    });

    test('checkNearMiss triggers once when near miss occurs without collision', () => {
        const manager = Object.create(CarManager.prototype);
        manager.nearMissCooldown = 0.5;
        manager.lastNearMiss = 0.5;
        manager.cars = [{
            vehicleType: 'car',
            isStealth: true,
            hasTriggeredNearMiss: false,
            mesh: { position: { x: 0, z: 0 } }
        }];

        const nearMissBox = { minX: -2, maxX: 2, minZ: -3, maxZ: 3 };
        const collisionBox = { minX: 5, maxX: 6, minZ: 5, maxZ: 6 };

        const result = manager.checkNearMiss(nearMissBox, collisionBox);
        expect(result).toEqual({ nearMiss: true, isStealth: true });
        expect(manager.cars[0].hasTriggeredNearMiss).toBe(true);
        expect(manager.lastNearMiss).toBe(0);

        expect(manager.checkNearMiss(nearMissBox, collisionBox)).toBeNull();
    });

    test('Tesla car body mesh has correct forward orientation (front is at positive Z, rear is at negative Z)', () => {
        const manager = Object.create(CarManager.prototype);
        manager.sharedMaterials = {
            glass: new THREE.MeshBasicMaterial(),
            glassStealth: new THREE.MeshBasicMaterial(),
            rubber: new THREE.MeshBasicMaterial(),
            chrome: new THREE.MeshBasicMaterial(),
            headlightOff: new THREE.MeshBasicMaterial(),
            headlightGlow: new THREE.MeshBasicMaterial(),
            turnSignal: new THREE.MeshBasicMaterial(),
            taillightOff: new THREE.MeshBasicMaterial(),
            taillightOn: new THREE.MeshBasicMaterial(),
            wheel: new THREE.MeshBasicMaterial(),
            hubcap: new THREE.MeshBasicMaterial(),
            seatBlack: new THREE.MeshBasicMaterial(),
            mirror: new THREE.MeshBasicMaterial()
        };

        manager.enableDynamicLights = false;
        manager.qualityLevel = 3;
        // Exercise the real build path including the merge optimizer.
        const group = manager.createVehicleMesh(false, 'car');

        // The body shell is merge-optimized: find the merged mesh tagged as body.
        const bodyMesh = group.children.find(child => child.userData && child.userData.isBody);
        expect(bodyMesh).toBeDefined();

        const geometry = bodyMesh.geometry;
        const positionAttr = geometry.attributes.position;
        expect(positionAttr).toBeDefined();

        let maxZ = -Infinity;
        let minZ = Infinity;
        let maxZIndex = -1;
        let minZIndex = -1;

        for (let i = 0; i < positionAttr.count; i++) {
            const z = positionAttr.getZ(i);
            if (z > maxZ) {
                maxZ = z;
                maxZIndex = i;
            }
            if (z < minZ) {
                minZ = z;
                minZIndex = i;
            }
        }

        expect(maxZIndex).not.toBe(-1);
        expect(minZIndex).not.toBe(-1);

        const frontY = positionAttr.getY(maxZIndex);
        const rearY = positionAttr.getY(minZIndex);

        // Under correct orientation:
        // The front-most part of the body (max Z, which is the front lip) should be lower than
        // the rear-most part of the body (min Z, which is the rear bumper).
        expect(frontY).toBeLessThan(rearY);
    });

    test('Model 3 body and canopy use sedan proportions', () => {
        const manager = Object.create(CarManager.prototype);
        const body = manager.createModel3BodyGeometry();
        const canopy = manager.createModel3CanopyGeometry();
        body.computeBoundingBox();
        canopy.computeBoundingBox();

        expect(body.boundingBox.max.z - body.boundingBox.min.z).toBeCloseTo(4.72, 2);
        expect(body.boundingBox.max.x - body.boundingBox.min.x).toBeLessThanOrEqual(1.88);
        expect(canopy.boundingBox.max.y).toBeCloseTo(1.44, 2);
    });

    test('sedan traffic shares the Model 3 design', () => {
        const manager = Object.create(CarManager.prototype);
        const model = { userData: { isModel3: true } };
        manager.createCarMesh = () => model;

        const sedan = manager.createSedanMesh(false);

        expect(sedan).toBe(model);
        expect(sedan.userData.isModel3).toBe(true);
        expect(sedan.userData.isLongRange).toBe(true);
    });

    test('uses two rotated headlight glow points for Tesla-style cars', () => {
        const manager = Object.create(CarManager.prototype);
        const positions = new Float32Array(9);
        const colors = new Float32Array(9);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geometry.setDrawRange = (start, count) => { geometry.drawRange = { start, count }; };
        manager.lightGlowPositions = positions;
        manager.lightGlows = { geometry };
        manager.cars = [{
            vehicleType: 'car',
            isStealth: false,
            mesh: { position: { x: 10, z: 20 }, rotation: { y: Math.PI / 2 } }
        }];

        manager.updateLightGlows();

        expect(geometry.drawRange.count).toBe(3);
        expect(positions[0]).toBeCloseTo(12.45);
        expect(positions[1]).toBeCloseTo(0.7);
        expect(positions[2]).toBeCloseTo(20.62);
        expect(positions[3]).toBeCloseTo(12.45);
        expect(positions[4]).toBeCloseTo(0.7);
        expect(positions[5]).toBeCloseTo(19.38);
    });
});

describe('traffic rendering', () => {
    const manager = new CarManager(new THREE.Scene(), null, { enableDynamicLights: false });

    test('projects two beams for a car, one for a bike and none for stealth traffic', () => {
        const mesh = new THREE.Group();
        mesh.rotation.y = Math.PI / 2;
        manager.cars = [
            { vehicleType: 'suv', mesh },
            { vehicleType: 'motorcycle', mesh },
            { vehicleType: 'car', mesh, isStealth: true }
        ];
        manager.updateHeadlightCones();
        const beams = manager.headlightCones;
        expect(beams.count).toBe(3);
        const matrix = new THREE.Matrix4();
        beams.getMatrixAt(2, matrix);
        expect(matrix.elements[12]).toBeCloseTo(1.22);
        expect(matrix.elements[14]).toBeCloseTo(0);
        manager.cars = [];
        manager.updateHeadlightCones();
        expect(beams.count).toBe(0);
    });

    test('windshield and roof face outward', () => {
        const canopy = new THREE.Mesh(manager.createModel3CanopyGeometry(), manager.sharedMaterials.glass);
        const ray = new THREE.Raycaster(new THREE.Vector3(0, 3, -0.35), new THREE.Vector3(0, -1, 0));
        expect(ray.intersectObject(canopy)[0].point.y).toBeCloseTo(1.44, 2);
    });

    test.each(['car', 'sedan', 'suv', 'truck'])('%s has unobstructed windows and running lights', type => {
        const car = manager.createVehicleMesh(false, type);
        const visibleMaterial = (origin, direction) => new THREE.Raycaster(
            new THREE.Vector3(...origin), new THREE.Vector3(...direction)
        ).intersectObject(car)[0]?.object.material;
        expect(visibleMaterial([3, 1.16, 0], [-1, 0, 0]) === manager.sharedMaterials.glass).toBe(true);
        expect(visibleMaterial([0.55, 0.70, 4], [0, 0, -1]) === manager.sharedMaterials.headlightGlow).toBe(true);
        expect(visibleMaterial([0.55, 0.76, -4], [0, 0, 1]) === manager.sharedMaterials.taillightOn).toBe(true);
    });

    test.each([false, true])('overflow vehicles share geometry and keep independent transforms (stealth %s)', stealth => {
        const cars = Array.from({ length: 4 }, () => manager.acquireFromPool('car', stealth));
        const first = cars[0], last = cars[3];
        expect(last.position).not.toBe(first.position);
        expect(last.children[0].geometry === first.children[0].geometry).toBe(true);
        expect(!!last.userData.isStealth).toBe(stealth);
        expect(last.visible).toBe(true);
        cars.forEach(mesh => manager.releaseToPool({ mesh, vehicleType: 'car' }));
    });
});
