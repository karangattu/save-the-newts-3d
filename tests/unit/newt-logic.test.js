import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { LimekilnRoad, SHOULDER } from '../../js/limekiln.js';
import { NewtManager } from '../../js/newts.js';

describe('NewtManager logic', () => {
    test('setQualityLevel updates max active newts and illumination interval', () => {
        const manager = Object.create(NewtManager.prototype);

        manager.setQualityLevel(0);
        expect(manager.maxActiveNewts).toBe(8);
        expect(manager.illuminationCheckInterval).toBe(3);

        manager.setQualityLevel(2);
        expect(manager.maxActiveNewts).toBe(11);
        expect(manager.illuminationCheckInterval).toBe(2);

        manager.setQualityLevel(3);
        expect(manager.maxActiveNewts).toBe(14);
        expect(manager.illuminationCheckInterval).toBe(1);
    });

    test('newts start and finish on opposite shoulders within the playable bend', () => {
        const road = new LimekilnRoad();
        const manager = new NewtManager(new THREE.Scene(), null, road, true);
        for (let i = 0; i < 30; i++) {
            manager.spawnNewt(road.offset(210, 0), i === 0);
            const { startPosition: a, targetPosition: b } = manager.newts.pop();
            const d = road.nearest(a.x, a.z).distance;
            expect(d).toBeGreaterThanOrEqual(road.start);
            expect(d).toBeLessThanOrEqual(road.end);
            expect(Math.abs(road.lateralAt(a.x, a.z))).toBeCloseTo(SHOULDER, 1);
            expect(road.lateralAt(a.x, a.z)).toBeCloseTo(-road.lateralAt(b.x, b.z), 1);
        }
    });

    test('update uses elapsed-time spawn scaling', () => {
        let spawnCalls = 0;
        const manager = Object.create(NewtManager.prototype);
        manager.baseSpawnInterval = 3;
        manager.spawnTimer = 0;
        manager.maxActiveNewts = 10;
        manager.newts = [];
        manager.spawnNewt = () => {
            spawnCalls += 1;
        };
        manager.illuminationCheckCounter = 0;
        manager.illuminationCheckInterval = 1;
        manager.updateRescueEffects = () => { };

        manager.update(1.9, 120, { x: 0, z: 0 });
        expect(spawnCalls).toBe(1);
        expect(manager.spawnTimer).toBe(0);

        manager.update(1.0, 120, { x: 0, z: 0 });
        expect(spawnCalls).toBe(1);
    });

    test('rescuing bonus newt calls activateBonusBrightness', () => {
        let brightnessActivated = false;
        const manager = Object.create(NewtManager.prototype);
        manager.rescueDistance = 2;
        manager.flashlight = {
            activateBonusBrightness: () => { brightnessActivated = true; },
            isPointIlluminated: () => false
        };
        manager.releaseNewtMesh = () => { };
        manager.newts = [{
            mesh: {
                position: { x: 0, y: 0, z: 0, distanceTo: () => 0, add: () => { } },
                rotation: { x: 0, y: 0, z: 0 },
                userData: {}
            },
            isBonus: true,
            isPaused: false,
            speed: 0,
            startPosition: { distanceTo: () => 0 },
            targetPosition: { distanceTo: () => 1 },
            pauseTimer: 0,
            pauseDuration: 0,
            nextPauseIn: 10
        }];
        manager.rescuedCount = 0;
        manager.illuminationCheckCounter = 0;
        manager.illuminationCheckInterval = 1;
        manager.updateRescueEffects = () => { };
        manager.spawnTimer = 0;
        manager.baseSpawnInterval = 10;

        const rescued = manager.update(0.1, 0, { x: 0, z: 0 });

        expect(brightnessActivated).toBe(true);
        expect(manager.newts.length).toBe(0);
        expect(manager.rescuedCount).toBe(1);
        expect(rescued.length).toBe(1);
    });

    test('createSplatEffect tracks splats and updateSplatEffects disposes them after 5s', () => {
        const scene = new THREE.Scene();
        const manager = new NewtManager(scene, null, new LimekilnRoad(), true);
        const origSetTimeout = globalThis.setTimeout;
        let timeoutCalled = false;
        globalThis.setTimeout = (...args) => {
            timeoutCalled = true;
            return origSetTimeout(...args);
        };
        try {
            manager.createSplatEffect(new THREE.Vector3(1, 0, 2));
        } finally {
            globalThis.setTimeout = origSetTimeout;
        }

        expect(timeoutCalled).toBe(false);
        expect(manager.splatEffects.length).toBe(1);
        const effect = manager.splatEffects[0];
        expect(effect.mesh.parent).toBe(scene);

        let geoDisposed = false;
        let matDisposed = false;
        effect.geometry.dispose = () => { geoDisposed = true; };
        effect.material.dispose = () => { matDisposed = true; };

        manager.updateSplatEffects(4.9);
        expect(manager.splatEffects.length).toBe(1);
        expect(effect.mesh.parent).toBe(scene);
        expect(geoDisposed).toBe(false);
        expect(matDisposed).toBe(false);

        manager.updateSplatEffects(0.2);
        expect(manager.splatEffects.length).toBe(0);
        expect(effect.mesh.parent).toBeNull();
        expect(geoDisposed).toBe(true);
        expect(matDisposed).toBe(true);
    });

    test('reset removes and disposes active splatEffects immediately', () => {
        const scene = new THREE.Scene();
        const manager = new NewtManager(scene, null, new LimekilnRoad(), true);
        manager.createSplatEffect(new THREE.Vector3(0, 0, 0));
        expect(manager.splatEffects.length).toBe(1);

        const effect = manager.splatEffects[0];
        let geoDisposed = false;
        let matDisposed = false;
        effect.geometry.dispose = () => { geoDisposed = true; };
        effect.material.dispose = () => { matDisposed = true; };

        manager.reset();
        expect(manager.splatEffects.length).toBe(0);
        expect(effect.mesh.parent).toBeNull();
        expect(geoDisposed).toBe(true);
        expect(matDisposed).toBe(true);
    });
});