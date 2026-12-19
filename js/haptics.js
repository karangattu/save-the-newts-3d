export const HAPTIC_PATTERNS = Object.freeze({
    tap: 12,
    toggle: 22,
    quickTurn: 18,
    newtPickup: [35, 45, 55],
    bonusNewtPickup: [35, 35, 50, 35, 70],
    nearMiss: [55, 35, 55],
    carHit: [180, 50, 120, 40, 220],
    gameOver: [110, 50, 110, 50, 140]
});

export function supportsVibration(nav = globalThis.navigator) {
    return Boolean(nav && typeof nav.vibrate === 'function');
}

export function triggerVibration(pattern, nav = globalThis.navigator) {
    if (!supportsVibration(nav)) return false;
    try {
        return Boolean(nav.vibrate(pattern));
    } catch {
        return false;
    }
}

export function cancelVibration(nav = globalThis.navigator) {
    return triggerVibration(0, nav);
}
