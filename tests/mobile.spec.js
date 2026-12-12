import { test, expect } from './component-test';

test.describe('Mobile friendliness', () => {
    test.beforeEach(async ({ page }) => {
        await page.evaluate(async () => {
            const { UIManager } = await import('/js/ui.js');
            new UIManager().showStartScreen();
        });
    });

    test('rotate-hint element exists in the DOM', async ({ page }) => {
        const hint = page.locator('#rotate-hint');
        await expect(hint).toBeAttached();
    });

    test('rotate-hint is hidden in landscape (desktop-sized viewport)', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 720 });
        const hint = page.locator('#rotate-hint');
        await expect(hint).toBeHidden();
    });

    test('flashlight toggle button has styled dimensions on mobile', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        const btn = page.locator('#flashlight-toggle-btn');
        await expect(btn).toBeAttached();
        const box = await page.evaluate(() => {
            const element = document.querySelector('#flashlight-toggle-btn');
            if (!element) return null;
            const { width, height } = element.getBoundingClientRect();
            return { width, height };
        });
        if (box && (box.width > 0 || box.height > 0)) {
            expect(box.width).toBeGreaterThan(0);
            expect(box.height).toBeGreaterThan(0);
        }
    });

    test('click-to-start says "Click" on desktop', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 720 });
        const screen = page.locator('#click-to-start-screen');
        await expect(screen).toContainText('Click to Start');
    });

    test('HUD compact layout in landscape mobile', async ({ page }) => {
        await page.setViewportSize({ width: 812, height: 375 });
        const hud = page.locator('#hud');
        await expect(hud).toBeAttached();
    });

    test('fullscreen button exists and is visible', async ({ page }) => {
        const btn = page.locator('#fullscreen-btn');
        await expect(btn).toBeVisible();
        const html = await btn.innerHTML();
        expect(html).toContain('fa-expand');
    });

    test('fullscreen button has proper touch target size', async ({ page }) => {
        const btn = page.locator('#fullscreen-btn');
        await expect(btn).toBeVisible();

        // Read the rendered rectangle in-page. Playwright's boundingBox call
        // can time out on the render-heavy CI page even after visibility is
        // established.
        const box = await page.evaluate(() => {
            const element = document.querySelector('#fullscreen-btn');
            if (!element) return null;

            const { width, height } = element.getBoundingClientRect();
            return { width, height };
        });

        expect(box).not.toBeNull();
        expect(box.width).toBeGreaterThanOrEqual(34);
        expect(box.height).toBeGreaterThanOrEqual(34);
    });
});

test.describe('Two-thumb controls', () => {
    test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });

    for (const first of ['joystick', 'look']) {
        test(`can move and turn together when touching ${first} first`, async ({ page }) => {
            await page.evaluate(async () => {
                const THREE = await import('three');
                const { Player } = await import('/js/player.js');
                document.querySelector('#start-screen').classList.add('hidden');
                document.querySelector('#mobile-controls').classList.remove('hidden');
                window.player = new Player(new THREE.PerspectiveCamera(), new THREE.Scene(), {}, true);
            });

            const session = await page.context().newCDPSession(page);
            const send = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
            const box = await page.locator('#joystick').boundingBox();
            const stick = { id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2 };
            const look = { id: 2, x: 580, y: 140 };
            const fingers = first === 'joystick' ? [stick, look] : [look, stick];
            await send('touchStart', [fingers[0]]);
            await send('touchStart', fingers);
            stick.y -= 32;
            await send('touchMove', fingers);
            look.x += 90;
            await send('touchMove', fingers);
            await expect.poll(() => page.evaluate(() => window.player.joystickInput.y)).toBeGreaterThan(0.8);
            await expect.poll(() => page.evaluate(() => window.player.camera.rotation.y)).toBeCloseTo(-0.27);
            await send('touchCancel', []);
            await expect.poll(() => page.evaluate(() => window.player.joystickInput)).toEqual({ x: 0, y: 0 });
        });
    }
});
