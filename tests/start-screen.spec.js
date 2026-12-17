import { test, expect } from './component-test';

test.describe('Start screen poster and guide', () => {
    test.beforeEach(async ({ page }) => {
        await page.evaluate(async () => {
            const { UIManager } = await import('/js/ui.js');
            new UIManager().showStartScreen();
        });
    });

    test('selects landscape and portrait posters cleanly by orientation', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 720 });
        await expect.poll(() => page.evaluate(() => {
            const img = document.querySelector('.start-poster img');
            return img && img.complete && img.naturalWidth > 0 ? img.currentSrc : '';
        })).toContain('assets/poster-landscape.webp');

        await page.setViewportSize({ width: 390, height: 844 });
        await expect.poll(() => page.evaluate(() => {
            const img = document.querySelector('.start-poster img');
            return img && img.complete && img.naturalWidth > 0 ? img.currentSrc : '';
        })).toContain('assets/poster-portrait.webp');
    });

    test('keeps the focal middle of the poster unobstructed in landscape and portrait', async ({ page }) => {
        for (const viewport of [
            { width: 1280, height: 720 },
            { width: 390, height: 844 }
        ]) {
            await page.setViewportSize(viewport);
            const layout = await page.evaluate(() => {
                const hero = document.querySelector('.start-hero').getBoundingClientRect();
                const dock = document.querySelector('.start-dock').getBoundingClientRect();
                return {
                    heroBottom: hero.bottom,
                    dockTop: dock.top,
                    gap: dock.top - hero.bottom,
                    midY: window.innerHeight / 2
                };
            });

            expect(layout.gap).toBeGreaterThan(viewport.height * 0.35);
            expect(layout.heroBottom).toBeLessThan(layout.midY);
            expect(layout.dockTop).toBeGreaterThan(layout.midY);
        }
    });

    test('hides rotate-hint while portrait start screen is visible and shows it once hidden', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const startScreen = page.locator('#start-screen');
        const rotateHint = page.locator('#rotate-hint');

        await expect(startScreen).toBeVisible();
        await expect(rotateHint).toBeHidden();

        await page.evaluate(() => {
            document.getElementById('start-screen').classList.add('hidden');
        });
        await expect(rotateHint).toBeVisible();
    });

    test('How to Play modal opens with mission, controls, and hazards and closes cleanly', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 720 });
        const dialog = page.locator('#how-to-play-dialog');

        await expect(dialog).toBeHidden();
        await page.locator('#how-to-play-btn').click();
        await expect(dialog).toBeVisible();
        expect(await dialog.evaluate(el => el.open)).toBe(true);

        await expect(dialog).toContainText('Mission');
        await expect(dialog).toContainText('Controls');
        await expect(dialog).toContainText('Hazards');
        await expect(dialog).toContainText('+8%');

        await page.locator('.dialog-close-btn').click();
        await expect(dialog).toBeHidden();
        expect(await dialog.evaluate(el => el.open)).toBe(false);

        await page.locator('#how-to-play-btn').click();
        await expect(dialog).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
    });
});
