import { describe, expect, test } from 'vitest';
import {
    computeResponsiveFov,
    classifyTouchZone,
    getJoystickMaxRadius,
    computeJoystickState,
    computeTouchLookDelta
} from '../../js/mobileControls.js';

describe('mobileControls math helpers', () => {
    test('computeResponsiveFov preserves base FOV on landscape and widens on portrait', () => {
        expect(computeResponsiveFov(1280, 720)).toBe(75);
        expect(computeResponsiveFov(844, 390)).toBe(75);
        expect(computeResponsiveFov(800, 800)).toBe(75);
        expect(computeResponsiveFov(0, 844)).toBe(75);
        expect(computeResponsiveFov(390, 0)).toBe(75);

        const phonePortrait = computeResponsiveFov(390, 844);
        expect(phonePortrait).toBeGreaterThan(95);
        expect(phonePortrait).toBeLessThanOrEqual(100);

        const ultraTall = computeResponsiveFov(200, 1200);
        expect(ultraTall).toBe(100);
    });

    test('classifyTouchZone splits landscape and portrait screens ergonomically', () => {
        expect(classifyTouchZone(100, 200, 844, 390)).toBe('move');
        expect(classifyTouchZone(370, 50, 844, 390)).toBe('move');
        expect(classifyTouchZone(400, 200, 844, 390)).toBe('look');

        expect(classifyTouchZone(100, 600, 390, 844)).toBe('move');
        expect(classifyTouchZone(100, 200, 390, 844)).toBe('look');
        expect(classifyTouchZone(250, 600, 390, 844)).toBe('look');
    });

    test('getJoystickMaxRadius scales with smaller viewport axis and stays clamped', () => {
        expect(getJoystickMaxRadius(320, 568)).toBeCloseTo(43.2);
        expect(getJoystickMaxRadius(200, 300)).toBe(42);
        expect(getJoystickMaxRadius(1200, 900)).toBe(56);
    });

    test('computeJoystickState applies deadzone, smooth curve, clamping, and Y inversion', () => {
        expect(computeJoystickState(0, 0, 50)).toEqual({
            x: 0,
            y: 0,
            knobX: 0,
            knobY: 0,
            magnitude: 0
        });

        const insideDeadZone = computeJoystickState(4, 0, 50);
        expect(insideDeadZone.x).toBe(0);
        expect(insideDeadZone.y).toBe(0);
        expect(insideDeadZone.magnitude).toBe(0);
        expect(insideDeadZone.knobX).toBe(4);

        const midUp = computeJoystickState(0, -25, 50);
        expect(midUp.x).toBeCloseTo(0);
        expect(midUp.y).toBeGreaterThan(0.2);
        expect(midUp.y).toBeLessThan(0.5);
        expect(midUp.knobY).toBe(-25);

        const clamped = computeJoystickState(120, 0, 50);
        expect(clamped.x).toBeCloseTo(1);
        expect(clamped.y).toBeCloseTo(0);
        expect(clamped.knobX).toBe(50);
        expect(clamped.magnitude).toBeCloseTo(1);
    });

    test('computeTouchLookDelta accelerates fast flicks, damps vertical drift, and clamps spikes', () => {
        const slow = computeTouchLookDelta(4, 4, 32, 390, 844);
        const fast = computeTouchLookDelta(80, 0, 16, 390, 844);
        const fastPerPx = Math.abs(fast.deltaYaw) / 80;
        const slowPerPx = Math.abs(slow.deltaYaw) / 4;
        expect(fastPerPx).toBeGreaterThan(slowPerPx * 2);
        expect(fast.yawVelocity).toBeLessThan(0);

        const balanced = computeTouchLookDelta(2, 2, 16, 390, 844);
        expect(Math.abs(balanced.deltaPitch / balanced.deltaYaw)).toBeCloseTo(0.58);

        const undamped = computeTouchLookDelta(20, 10, 16, 390, 844);
        const horizontalScan = computeTouchLookDelta(40, 10, 16, 390, 844);
        expect(Math.abs(horizontalScan.deltaPitch)).toBeCloseTo(Math.abs(undamped.deltaPitch) * 0.55);

        const spike = computeTouchLookDelta(9999, -9999, 16, 390, 844);
        expect(Math.abs(spike.deltaYaw)).toBeLessThan(Math.PI * 3);
        expect(Number.isFinite(spike.yawVelocity)).toBe(true);
    });
});
