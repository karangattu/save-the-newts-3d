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

test.describe('Android browser gameplay', () => {
    test.use({
        viewport: { width: 844, height: 390 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36'
    });

    test('warms up hidden traffic and keeps the mobile rendering budget', async ({ page }) => {
        test.slow();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto('http://localhost:3000');
        const result = await page.evaluate(async () => {
            const game = window.__game;
            game.isVisibilityPaused = true;
            const { renderer, carManager, newtManager } = game;
            const hidden = [...carManager.carPool.values()].flatMap(pool => pool.available).concat(newtManager.newtPool);
            const positions = hidden.map(mesh => mesh.position.clone());
            await game.compileSceneShaders();
            const restored = hidden.every((mesh, index) => !mesh.visible && positions[index].equals(mesh.position));
            game.state = 'playing';
            for (let i = 0; i < 150; i++) game.updateAdaptiveQuality(16, 5000 + i * 16);
            const resolution = [renderer.domElement.width, renderer.domElement.height];
            const shadowSize = game.flashlight.spotlight.shadow.mapSize.width;
            for (let i = 0; i < 40; i++) game.updateAdaptiveQuality(60, 8000 + i * 60);
            return { restored, scissor: renderer.getScissorTest(), resolution, shadowSize, scale: game.resolutionScale };
        });

        expect(errors).toEqual([]);
        expect(result.restored).toBe(true);
        expect(result.scissor).toBe(false);
        expect(result.resolution).toEqual([1266, 585]);
        expect(result.shadowSize).toBe(1024);
        expect(result.scale).toBeLessThan(1);
    });
});
