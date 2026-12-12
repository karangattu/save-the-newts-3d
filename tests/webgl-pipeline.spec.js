import { test, expect } from '@playwright/test';

test.use({ launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });

test('active game scene generates IBL environment and sky dome across all 3 levels without errors', async ({ page }) => {
    test.slow(); // Build and render all three levels with software WebGL.
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => {
        if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('http://localhost:3000', { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.__game);

    const levelStates = await page.evaluate(() => {
        const game = window.__game;
        game.isVisibilityPaused = true;

        const inspectLevel = (levelNum) => {
            game.renderer.render(game.scene, game.camera);
            const hasSkyDome = game.levelManager.levelObjects.some(obj => obj.userData && obj.userData.isSkyDome);
            return {
                levelNum,
                hasEnvironment: !!game.scene.environment,
                environmentIntensity: game.scene.environmentIntensity,
                hasSkyDome
            };
        };

        const results = [inspectLevel(1)];
        for (const levelNum of [2, 3]) {
            game.levelManager.loadLevel(levelNum);
            results.push(inspectLevel(levelNum));
        }
        return results;
    });

    expect(errors).toEqual([]);
    for (const state of levelStates) {
        expect(state.hasEnvironment).toBe(true);
        expect(state.environmentIntensity).toBeGreaterThan(0.3);
        expect(state.hasSkyDome).toBe(true);
    }
});
