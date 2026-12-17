import { test, expect } from '@playwright/test';

test.use({ launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });

test('all three skies keep newts dark until the flashlight reveals them', async ({ page }) => {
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
        game.player.reset();
        const { renderer, camera, scene, flashlight, newtManager } = game;
        renderer.setSize(320, 180, false);
        newtManager.spawnNewt(camera.position, true);
        const newt = newtManager.newts[0].mesh;
        const gl = renderer.getContext();
        const render = (visible) => {
            newt.visible = visible;
            renderer.render(scene, camera);
            const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
            gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
            return pixels;
        };

        // Compare the same frozen crossing with and without its newt. Count
        // pixels with visible contrast against the pavement, ignoring rounding.
        const contrastPixels = (on) => {
            flashlight.setOn(on);
            for (let i = 0; i < 60; i++) flashlight.update(1 / 60, i / 60);
            for (let i = 0; i < newtManager.illuminationCheckInterval; i++) {
                newtManager.update(0, 0, camera.position);
            }
            const road = render(false);
            const crossing = render(true);
            let count = 0;
            for (let i = 0; i < road.length; i += 4) {
                if (Math.abs(road[i] - crossing[i]) > 12 ||
                    Math.abs(road[i + 1] - crossing[i + 1]) > 12 ||
                    Math.abs(road[i + 2] - crossing[i + 2]) > 12) count++;
            }
            return count;
        };

        const inspectLevel = (levelNum) => {
            game.levelManager.updateWeather(5);
            const hasSkyDome = game.levelManager.levelObjects.some(obj => obj.userData && obj.userData.isSkyDome);
            return {
                levelNum,
                hasEnvironment: !!game.scene.environment,
                environmentIntensity: game.scene.environmentIntensity,
                unlit: contrastPixels(false),
                lit: contrastPixels(true),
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
        expect(state.environmentIntensity).toBeGreaterThan(0);
        expect(state.unlit, `Level ${state.levelNum} with flashlight off`).toBeLessThan(10);
        expect(state.lit, `Level ${state.levelNum} with flashlight on`).toBeGreaterThan(40);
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
            await game.prepareLevel();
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

test('desktop prepares traffic and both lighting modes before play', async ({ page }) => {
    test.slow();
    await page.goto('http://localhost:3000');
    const result = await page.evaluate(async () => {
        const game = window.__game;
        game.isVisibilityPaused = true;
        const { renderer, carManager, newtManager, flashlight } = game;
        const samples = [...carManager.carPool.values()].map(pool => pool.available[0]);
        samples.push(newtManager.newtPool[0]);
        const positions = samples.map(mesh => mesh.position.clone());
        const modes = [];
        const render = renderer.render.bind(renderer);
        renderer.render = (...args) => {
            if (samples.every(mesh => mesh.visible)) modes.push(flashlight.spotlight.castShadow);
            return render(...args);
        };
        await game.startGameWithLoading();
        const restored = samples.every((mesh, i) => !mesh.visible && positions[i].equals(mesh.position));
        const quality = flashlight.qualityLevel;
        const programs = renderer.info.programs.length;
        game.qualityLevel = 1;
        game.applyQualitySettings();
        render(game.scene, game.camera);
        return { modes, restored, quality, extraPrograms: renderer.info.programs.length - programs };
    });
    expect(result.modes).toEqual([false, true]);
    expect(result.restored).toBe(true);
    expect(result.quality).toBe(3);
    expect(result.extraPrograms).toBe(0);
});

test('transitioning to level 2 cleans up active splats without shader compile errors', async ({ page }) => {
    test.slow();
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.goto('http://localhost:3000/?quality=low', { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.__game);

    const result = await page.evaluate(async () => {
        const game = window.__game;
        game.isVisibilityPaused = true;
        game.newtManager.createSplatEffect(game.player.getPosition());
        const splatCountBefore = game.newtManager.splatEffects.length;
        const splatMesh = game.newtManager.splatEffects[0]?.mesh;
        const splatInSceneBefore = splatMesh?.parent === game.scene;

        await game.loadNextLevel();

        return {
            splatCountBefore,
            splatInSceneBefore,
            splatCountAfter: game.newtManager.splatEffects.length,
            splatInSceneAfter: splatMesh?.parent === game.scene,
            currentLevel: game.currentLevel,
            state: game.state
        };
    });

    expect(errors).toEqual([]);
    expect(result.splatCountBefore).toBe(1);
    expect(result.splatInSceneBefore).toBe(true);
    expect(result.splatCountAfter).toBe(0);
    expect(result.splatInSceneAfter).toBe(false);
    expect(result.currentLevel).toBe(2);
    expect(result.state).not.toBe('loading');
});
