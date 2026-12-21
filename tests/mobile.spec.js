import { test, expect } from './component-test';

test.describe('Mobile friendliness', () => {
    test.beforeEach(async ({ page }) => {
        await page.evaluate(async () => {
            const { UIManager } = await import('/js/ui.js');
            window.ui = new UIManager();
            window.ui.showStartScreen();
        });
    });

    test('no rotation blocker exists in portrait or landscape', async ({ page }) => {
        for (const viewport of [
            { width: 390, height: 844 },
            { width: 844, height: 390 },
            { width: 1280, height: 720 }
        ]) {
            await page.setViewportSize(viewport);
            await expect(page.locator('#rotate-hint')).toHaveCount(0);
        }
    });

    test('flashlight and quick-turn buttons render cleanly on mobile', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.evaluate(() => {
            window.ui.hideStartScreen();
            document.getElementById('mobile-controls').classList.remove('hidden');
            window.ui.hud.classList.remove('hidden');
        });
        for (const id of ['#flashlight-toggle-btn', '#quick-turn-btn']) {
            const box = await page.evaluate(selector => {
                const el = document.querySelector(selector);
                if (!el) return null;
                const r = el.getBoundingClientRect();
                return { width: r.width, height: r.height };
            }, id);
            expect(box).not.toBeNull();
            expect(box.width).toBeGreaterThanOrEqual(44);
            expect(box.height).toBeGreaterThanOrEqual(44);
        }
    });

    test('click-to-start says "Click" on desktop and "Tap" on mobile', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 720 });
        await expect(page.locator('#click-to-start-screen')).toContainText('Click to Start');

        await page.setViewportSize({ width: 390, height: 844 });
        await page.evaluate(async () => {
            document.querySelectorAll('#click-to-start-screen, #loading-screen, #video-screen, #battery-boost, #rescue-feedback, #level-indicator').forEach(el => el.remove());
            const { UIManager } = await import('/js/ui.js');
            new UIManager();
        });
        await expect(page.locator('#click-to-start-screen')).toContainText('Tap to Start');
    });

    test('HUD and controls stay inside viewport without overlap in portrait and landscape', async ({ page }) => {
        const viewports = [
            { width: 320, height: 568 },
            { width: 390, height: 844 },
            { width: 640, height: 320 },
            { width: 844, height: 390 }
        ];

        for (const viewport of viewports) {
            await page.setViewportSize(viewport);
            await page.evaluate(() => {
                window.ui.hideStartScreen();
                window.ui.hud.classList.remove('hidden');
                document.getElementById('mobile-controls').classList.remove('hidden');
                document.getElementById('level-indicator').classList.remove('hidden');
            });

            const rects = await page.evaluate(() => {
                const pick = id => {
                    const el = document.getElementById(id);
                    const r = el.getBoundingClientRect();
                    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
                };
                return {
                    w: window.innerWidth,
                    h: window.innerHeight,
                    hud: pick('hud'),
                    level: pick('level-indicator'),
                    light: pick('flashlight-toggle-btn'),
                    turn: pick('quick-turn-btn'),
                    fullscreen: pick('fullscreen-btn')
                };
            });

            const overlaps = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);

            for (const key of ['hud', 'level', 'light', 'turn', 'fullscreen']) {
                expect(rects[key].left, `${viewport.width}x${viewport.height} ${key} left`).toBeGreaterThanOrEqual(0);
                expect(rects[key].top, `${viewport.width}x${viewport.height} ${key} top`).toBeGreaterThanOrEqual(0);
                expect(rects[key].right, `${viewport.width}x${viewport.height} ${key} right`).toBeLessThanOrEqual(rects.w);
                expect(rects[key].bottom, `${viewport.width}x${viewport.height} ${key} bottom`).toBeLessThanOrEqual(rects.h);
            }

            expect(overlaps(rects.hud, rects.level), `${viewport.width}x${viewport.height} hud/level`).toBe(false);
            expect(overlaps(rects.hud, rects.light), `${viewport.width}x${viewport.height} hud/light`).toBe(false);
            expect(overlaps(rects.hud, rects.turn), `${viewport.width}x${viewport.height} hud/turn`).toBe(false);
            expect(overlaps(rects.level, rects.light), `${viewport.width}x${viewport.height} level/light`).toBe(false);
            expect(overlaps(rects.level, rects.turn), `${viewport.width}x${viewport.height} level/turn`).toBe(false);
            expect(overlaps(rects.light, rects.turn), `${viewport.width}x${viewport.height} light/turn`).toBe(false);
            expect(overlaps(rects.light, rects.fullscreen), `${viewport.width}x${viewport.height} light/fullscreen`).toBe(false);
            expect(overlaps(rects.turn, rects.fullscreen), `${viewport.width}x${viewport.height} turn/fullscreen`).toBe(false);
        }
    });

    test('fullscreen button exists, is visible, and meets 44px touch target size', async ({ page }) => {
        const btn = page.locator('#fullscreen-btn');
        await expect(btn).toBeVisible();
        const html = await btn.innerHTML();
        expect(html).toContain('fa-expand');

        const box = await page.evaluate(() => {
            const element = document.querySelector('#fullscreen-btn');
            if (!element) return null;
            const { width, height } = element.getBoundingClientRect();
            return { width, height };
        });

        expect(box).not.toBeNull();
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
    });

    test('haptic patterns and visual feedback fire for newt pickup and car hit', async ({ page }) => {
        const result = await page.evaluate(() => {
            const calls = [];
            Object.defineProperty(navigator, 'vibrate', {
                configurable: true,
                value: pattern => {
                    calls.push(pattern);
                    return true;
                }
            });

            window.ui.hapticNewtPickup(false);
            window.ui.triggerNewtPickupEffect();
            const pickupClass = document.getElementById('game-container').classList.contains('pickup-pulse');

            window.ui.hapticNewtPickup(true);
            window.ui.hapticCarHit();
            window.ui.triggerCarHitEffect();
            const hitVignette = document.getElementById('vignette').classList.contains('car-hit');
            const hitShake = document.getElementById('game-container').classList.contains('impact-shake');

            return { calls, pickupClass, hitVignette, hitShake };
        });

        expect(result.calls).toEqual([
            [35, 45, 55],
            [35, 35, 50, 35, 70],
            [180, 50, 120, 40, 220]
        ]);
        expect(result.pickupClass).toBe(true);
        expect(result.hitVignette).toBe(true);
        expect(result.hitShake).toBe(true);
    });
});

for (const orientation of [
    { name: 'landscape', viewport: { width: 844, height: 390 }, moveStart: { x: 200, y: 180 }, lookStart: { x: 600, y: 160 } },
    { name: 'portrait', viewport: { width: 390, height: 844 }, moveStart: { x: 110, y: 610 }, lookStart: { x: 280, y: 500 } }
]) {
    test.describe(`Rebuilt two-thumb controls (${orientation.name})`, () => {
        test.use({ viewport: orientation.viewport, isMobile: true, hasTouch: true });

        for (const first of ['move', 'look']) {
            test(`moves with floating thumbstick and turns simultaneously when touching ${first} first`, async ({ page }) => {
                await page.evaluate(async () => {
                    const THREE = await import('three');
                    const { Player } = await import('/js/player.js');
                    document.querySelector('#start-screen').classList.add('hidden');
                    document.querySelector('#mobile-controls').classList.remove('hidden');
                    window.player = new Player(new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.25, 600), new THREE.Scene(), { minX: -50, maxX: 50, minZ: -50, maxZ: 50 }, true);
                });

                const session = await page.context().newCDPSession(page);
                const send = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
                const move = { id: 1, x: orientation.moveStart.x, y: orientation.moveStart.y };
                const look = { id: 2, x: orientation.lookStart.x, y: orientation.lookStart.y };
                const pair = first === 'move' ? [move, look] : [look, move];

                await send('touchStart', [pair[0]]);
                await send('touchStart', pair);

                await expect.poll(() => page.evaluate(() => document.getElementById('joystick-container').classList.contains('active'))).toBe(true);

                move.y -= 24;
                await send('touchMove', pair);
                const partial = await page.evaluate(() => window.player.joystickInput.y);
                expect(partial).toBeGreaterThan(0.1);
                expect(partial).toBeLessThan(0.75);

                move.y -= 60;
                look.x += 90;
                await send('touchMove', pair);
                await expect.poll(() => page.evaluate(() => window.player.joystickInput.y)).toBeGreaterThan(0.8);
                await expect.poll(() => page.evaluate(() => window.player.camera.rotation.y)).toBeLessThan(-0.2);

                await send('touchCancel', []);
                await expect.poll(() => page.evaluate(() => window.player.joystickInput)).toEqual({ x: 0, y: 0 });
                await expect.poll(() => page.evaluate(() => document.getElementById('joystick-container').classList.contains('active'))).toBe(false);
            });
        }

        test('applies flick inertia and 180° quick turn smoothly', async ({ page }) => {
            const result = await page.evaluate(async ({ lookStart }) => {
                const THREE = await import('three');
                const { Player } = await import('/js/player.js');
                document.querySelector('#start-screen').classList.add('hidden');
                document.querySelector('#mobile-controls').classList.remove('hidden');
                const player = new Player(
                    new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.25, 600),
                    new THREE.Scene(),
                    { minX: -50, maxX: 50, minZ: -50, maxZ: 50 },
                    true
                );

                const surface = document.getElementById('touch-surface');
                const makeEvent = (type, id, x, y) => {
                    const touch = { identifier: id, clientX: x, clientY: y };
                    const evt = new Event(type, { bubbles: true, cancelable: true });
                    evt.changedTouches = [touch];
                    evt.touches = type === 'touchend' ? [] : [touch];
                    return evt;
                };

                surface.dispatchEvent(makeEvent('touchstart', 7, lookStart.x, lookStart.y));
                surface.dispatchEvent(makeEvent('touchmove', 7, lookStart.x + 120, lookStart.y));
                surface.dispatchEvent(makeEvent('touchend', 7, lookStart.x + 120, lookStart.y));
                const inertiaAfterFlick = player.lookInertiaYaw;

                player.camera.rotation.set(0, 0, 0);
                player.triggerQuickTurn();
                for (let i = 0; i < 20; i++) player.update(0.016);
                const yawAfterTurn = Math.abs(player.camera.rotation.y);

                return { inertiaAfterFlick, yawAfterTurn };
            }, { lookStart: orientation.lookStart });

            expect(result.inertiaAfterFlick).toBeLessThan(0);
            expect(result.yawAfterTurn).toBeGreaterThan(2.9);
            expect(result.yawAfterTurn).toBeLessThanOrEqual(Math.PI + 0.05);
        });
    });
}

test.describe('Portrait sticks', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test.beforeEach(async ({ page }) => {
        await page.evaluate(async () => {
            const THREE = await import('three');
            const { Player } = await import('/js/player.js');
            const { UIManager } = await import('/js/ui.js');
            window.ui = new UIManager();
            ui.hideStartScreen();
            ui.showGameScreen();
            window.player = new Player(new THREE.PerspectiveCamera(), new THREE.Scene(),
                { minX: -50, maxX: 50, minZ: -50, maxZ: 50 }, true);
        });
    });

    test('sticks and actions leave the center clear on phones and tablets', async ({ page }) => {
        for (const [width, height] of [[320, 568], [390, 844], [430, 932], [768, 1024]]) {
            await page.setViewportSize({ width, height });
            const boxes = [];
            for (const id of ['joystick-container', 'look-container', 'flashlight-toggle-btn', 'quick-turn-btn', 'pause-btn']) {
                const box = await page.locator('#' + id).boundingBox();
                expect(box.width).toBeGreaterThanOrEqual(44);
                expect(box.height).toBeGreaterThanOrEqual(44);
                expect(box.x).toBeGreaterThanOrEqual(0);
                expect(box.x + box.width).toBeLessThanOrEqual(width);
                expect(box.y + box.height).toBeLessThanOrEqual(height);
                expect(box.y > height * 0.6 || box.y + box.height < height * 0.2).toBe(true);
                for (const other of boxes) {
                    expect(box.x >= other.x + other.width || box.x + box.width <= other.x ||
                        box.y >= other.y + other.height || box.y + box.height <= other.y).toBe(true);
                }
                boxes.push(box);
            }
            await expect(page.locator('#fullscreen-btn')).toBeHidden();
        }
        await page.evaluate(() => {
            ui.updateLevel(4);
            ui.updateScore(18, 2);
        });
        await expect(page.locator('#level-progress')).toHaveText('2 / 11');
        await expect(page.locator('#score')).toHaveText('18');
    });

    test('holding both sticks walks and pans until each thumb lifts', async ({ page }) => {
        const session = await page.context().newCDPSession(page);
        const send = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
        const center = async (selector, id) => {
            const box = await page.locator(selector).boundingBox();
            return { id, x: box.x + box.width / 2, y: box.y + box.height / 2 };
        };
        const move = await center('#joystick-knob', 1);
        const look = await center('#look-knob', 2);
        await send('touchStart', [move, look]);
        const tick = () => page.evaluate(() => {
            player.update(0.05);
            const { position, rotation } = player.camera;
            return { z: position.z, yaw: rotation.y, pitch: rotation.x };
        });
        expect(await tick()).toEqual({ z: 0, yaw: 0, pitch: 0 });
        move.y -= 50;
        look.x += 48;
        look.y -= 28;
        await send('touchMove', [move, look]);
        const first = await tick();
        const second = await tick();
        expect(second.z).toBeLessThan(first.z);
        expect(second.yaw).toBeLessThan(first.yaw);
        expect(second.pitch).toBeGreaterThan(first.pitch);
        await send('touchEnd', [look]);
        const released = await tick();
        expect(released.z).toBeLessThan(second.z);
        expect(released.yaw).toBeCloseTo(second.yaw);
        expect(released.pitch).toBeCloseTo(second.pitch);
        await page.evaluate(() => {
            window.toggles = 0;
            ui.onFlashlightToggle(() => window.toggles++);
        });
        const light = await center('#flashlight-toggle-btn', 3);
        await send('touchStart', [move, light]);
        await send('touchEnd', [light]);
        expect(await page.evaluate(() => window.toggles)).toBe(1);
        expect(await page.evaluate(() => player.joystickInput.y)).toBeCloseTo(1);
        await send('touchCancel', []);
        expect(await page.evaluate(() => player.joystickInput)).toEqual({ x: 0, y: 0 });
        await expect(page.locator('.thumbstick.engaged')).toHaveCount(0);
    });
});
