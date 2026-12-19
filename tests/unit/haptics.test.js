import { describe, expect, test, vi } from 'vitest';
import {
    HAPTIC_PATTERNS,
    supportsVibration,
    triggerVibration,
    cancelVibration
} from '../../js/haptics.js';

describe('haptics helper', () => {
    test('detects vibration support safely', () => {
        expect(supportsVibration({ vibrate: () => true })).toBe(true);
        expect(supportsVibration({})).toBe(false);
        expect(supportsVibration(null)).toBe(false);
    });

    test('triggers every defined haptic pattern', () => {
        const vibrate = vi.fn(() => true);
        const nav = { vibrate };

        for (const pattern of Object.values(HAPTIC_PATTERNS)) {
            expect(triggerVibration(pattern, nav)).toBe(true);
            expect(vibrate).toHaveBeenLastCalledWith(pattern);
        }

        expect(HAPTIC_PATTERNS.newtPickup).toEqual([35, 45, 55]);
        expect(HAPTIC_PATTERNS.bonusNewtPickup).toEqual([35, 35, 50, 35, 70]);
        expect(HAPTIC_PATTERNS.carHit).toEqual([180, 50, 120, 40, 220]);
    });

    test('handles unsupported devices and thrown errors gracefully', () => {
        expect(triggerVibration(HAPTIC_PATTERNS.carHit, {})).toBe(false);
        expect(triggerVibration(HAPTIC_PATTERNS.newtPickup, {
            vibrate: () => {
                throw new Error('blocked');
            }
        })).toBe(false);
    });

    test('cancelVibration sends zero duration', () => {
        const vibrate = vi.fn(() => true);
        expect(cancelVibration({ vibrate })).toBe(true);
        expect(vibrate).toHaveBeenCalledWith(0);
    });
});
