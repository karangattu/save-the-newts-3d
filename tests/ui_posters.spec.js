const { test, expect } = require('./component-test');

test.describe('Level Start Posters', () => {
    test.beforeEach(async ({ page }) => {
        // Freeze time before the UI schedules its entrance and dismissal timers.
        await page.clock.install({ time: 0 });
        await page.clock.pauseAt(60_000);
        await page.evaluate(async () => {
            const { UIManager } = await import('/js/ui.js');
            new UIManager().showLevelStartMessage(1);
        });
    });

    test('should show level 1 poster at game start', async ({ page }) => {
        const poster = page.locator('#level-start-message');
        await expect(poster).toHaveClass(/level-1/);
        await expect(poster.locator('.level-badge')).toHaveText('Level 01');
        await expect(poster.locator('h2')).toHaveText('Clear Night');
    });

    test('poster should fade out after a few seconds', async ({ page }) => {
        const poster = page.locator('#level-start-message');
        await page.clock.runFor(1_000);
        await expect(poster).toHaveClass(/\bshow\b/);

        await page.clock.runFor(3_500);
        await expect(poster).not.toBeAttached();
    });
});

for (const [level, title, goal, art] of [
    [1, 'Clear Night', 3, 'clear-night'],
    [2, 'Twilight Road', 5, 'twilight-road'],
    [3, 'Storm Road', 8, 'storm-road'],
    [4, 'Endless Mode', 11, 'endless']
]) {
    test(`${title} has local artwork and a readable phone layout`, async ({ page }) => {
        await page.setViewportSize({ width: 640, height: 320 });
        await page.evaluate(async level => {
            const { UIManager } = await import('/js/ui.js');
            new UIManager().showLevelStartMessage(level);
        }, level);
        const poster = page.locator('#level-start-message');
        await expect(poster.locator('h2')).toHaveText(title);
        await expect(poster.locator('.level-goal')).toHaveText(`Rescue ${goal} newts`);
        await expect(poster.locator('.level-start-content')).toBeInViewport({ ratio: 1 });
        const background = await poster.evaluate(el => getComputedStyle(el, '::before').backgroundImage);
        expect(background).toContain(`assets/levels/${art}.webp`);
        const response = await page.request.get(`http://localhost:3000/assets/levels/${art}.webp`);
        expect(response.ok()).toBe(true);
    });
}
