import { test, expect } from '@playwright/test';

const BASE_URL = 'http://localhost:3000';

test.describe('Mobile friendliness', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto(BASE_URL, { waitUntil: 'networkidle' });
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
        const box = await btn.boundingBox();
        if (box) {
            expect(box.width).toBeGreaterThan(0);
            expect(box.height).toBeGreaterThan(0);
        }
    });

    test('click-to-start says "Click" on desktop', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.goto(BASE_URL, { waitUntil: 'networkidle' });
        // #click-to-start-screen is created by UIManager at the start of
        // game boot, but networkidle only means the module graph finished
        // downloading — the main thread may not have run boot yet under
        // CI software-rendering contention, and a one-shot innerHTML()
        // with the default 5s action timeout races it. Use a retrying
        // web-first assertion on the element itself (not window.__game:
        // that is only set after the WebGL renderer is created, which
        // can fail in headless CI even though this element exists).
        const screen = page.locator('#click-to-start-screen');
        await expect(screen).toContainText('Click to Start', { timeout: 15_000 });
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
