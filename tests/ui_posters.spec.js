const { test, expect } = require('@playwright/test');

test.describe('Level Start Posters', () => {
    test('should show level 1 poster at game start', async ({ page }) => {
        test.setTimeout(60_000);
        await page.goto('http://localhost:3000', { waitUntil: 'load' });

        const result = await page.evaluate(async () => {
            const { UIManager } = await import('/js/ui.js');
            const ui = new UIManager();
            ui.showLevelStartMessage(1);
            const poster = document.getElementById('level-start-message');
            return {
                hasPoster: !!poster,
                className: poster ? poster.className : null,
                badge: poster ? poster.querySelector('.level-badge')?.textContent : null,
                title: poster ? poster.querySelector('h2')?.textContent : null,
            };
        });

        expect(result.hasPoster).toBe(true);
        expect(result.className).toMatch(/level-1/);
        expect(result.badge).toBe('Level 01');
        expect(result.title).toBe('Clear Night');
    });

    test('poster should fade out after a few seconds', async ({ page }) => {
        test.setTimeout(60_000);
        await page.goto('http://localhost:3000', { waitUntil: 'load' });

        await page.evaluate(async () => {
            const { UIManager } = await import('/js/ui.js');
            const ui = new UIManager();
            ui.showLevelStartMessage(1);
        });

        const poster = page.locator('#level-start-message');
        await expect(poster).toBeHidden({ timeout: 20_000 });
    });
});
