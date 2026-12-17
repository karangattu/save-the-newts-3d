import { describe, expect, test } from 'vitest';
import { LevelManager } from '../../js/levels.js';

describe('LevelManager logic', () => {
    test('setQualityLevel updates rain update interval and active fraction', () => {
        const manager = Object.create(LevelManager.prototype);

        manager.setQualityLevel(1);
        expect(manager.rainUpdateInterval).toBe(5);
        expect(manager.rainActiveFraction).toBe(0.45);

        manager.setQualityLevel(2);
        expect(manager.rainUpdateInterval).toBe(4);
        expect(manager.rainActiveFraction).toBe(0.7);

        manager.setQualityLevel(3);
        expect(manager.rainUpdateInterval).toBe(3);
        expect(manager.rainActiveFraction).toBe(1);
    });

    test('getScaledCount uses density scale by quality level', () => {
        const manager = Object.create(LevelManager.prototype);

        manager.qualityLevel = 1;
        expect(manager.getScaledCount(10)).toBe(5);

        manager.qualityLevel = 2;
        expect(manager.getScaledCount(10)).toBe(7);

        manager.qualityLevel = 3;
        expect(manager.getScaledCount(10)).toBe(10);
    });

    test('both arms and the apex resolve to the correct patrol distance and side', () => {
        const level = Object.create(LevelManager.prototype);
        const road = level.createAlmaBridgeRoadCurve();
        expect(road.frame(130).tangent.z).toBeLessThan(-0.9);
        expect(road.frame(210).tangent.x).toBeLessThan(-0.9);
        expect(road.frame(300).tangent.z).toBeGreaterThan(0.9);
        for (let d = road.start; d < road.end; d++) {
            for (const l of [-13, -4.9, 0, 4.9, 19]) {
                const p = road.offset(d, l);
                expect(road.nearest(p.x, p.z).distance).toBe(d);
                expect(road.lateralAt(p.x, p.z)).toBeCloseTo(l, 3);
            }
        }
        for (const limit of [road.start, road.end]) {
            const p = road.offset(limit + (limit === road.start ? -5 : 5), 2);
            expect(road.constrain(p)).toBe(0);
            expect(p.distanceTo(road.offset(limit, 2))).toBeLessThan(0.01);
        }
    });

    test('getWindStrength only returns wind in level 3', () => {
        const manager = Object.create(LevelManager.prototype);
        manager.windStrength = 0.9;

        manager.currentLevel = 2;
        expect(manager.getWindStrength()).toBe(0);

        manager.currentLevel = 3;
        expect(manager.getWindStrength()).toBe(0.9);
    });

    test('createWesternToads creates toad objects in levelObjects and scene', () => {
        const manager = Object.create(LevelManager.prototype);
        manager.scene = { add: () => {} };
        manager.levelObjects = [];
        manager.westernToads = [];
        manager.getScaledCount = (c) => c;

        manager.createWesternToads(4);
        expect(manager.levelObjects.length).toBe(4);
        expect(manager.westernToads.length).toBe(4);
        expect(manager.createBananaSlugs).toBeUndefined();
    });

    test('updateWesternToads advances toad position and hop height', () => {
        const manager = Object.create(LevelManager.prototype);
        const group = { position: { x: 0, y: 0, z: 0 }, rotation: { y: 0 } };
        manager.westernToads = [{
            group,
            speed: 1,
            hopFreq: 2,
            direction: 0,
            phase: 0,
            minZ: -100,
            maxZ: 100
        }];

        manager.updateWesternToads(0.5);
        expect(group.position.z).toBeGreaterThan(0);
        expect(group.position.y).toBeGreaterThan(0);
    });
});