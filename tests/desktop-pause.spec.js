import { test, expect } from '@playwright/test';

test.use({ launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });

test('losing mouse capture pauses the run until recapture succeeds', async ({ page }) => {
    test.slow();
    await page.goto('http://localhost:3000/?quality=low');
    const paused = await page.evaluate(() => {
        const game = window.__game;
        game.ui.hideStartScreen();
        game.state = 'playing';
        game.levelScore = 2;
        game.elapsedTime = 12;
        game.player.moveForward = true;
        game.camera.position.z = -5;
        const battery = game.flashlight.getBattery();
        document.dispatchEvent(new Event('pointerlockchange'));
        game.update(0.1);
        return {
            state: game.state, elapsed: game.elapsedTime,
            batteryUnchanged: game.flashlight.getBattery() === battery,
            moving: game.player.moveForward
        };
    });
    expect(paused).toEqual({ state: 'paused', elapsed: 12, batteryUnchanged: true, moving: false });

    const resume = page.getByRole('button', { name: 'Resume' });
    await expect(resume).toBeVisible();
    // Model denial and success independently of the runner's window focus.
    await page.evaluate(() => {
        document.body.requestPointerLock = () => Promise.reject(new Error('Denied'));
    });
    await resume.click();
    await expect(page.locator('#pause-screen')).toContainText('Allow mouse control');
    expect(await page.evaluate(() => window.__game.state)).toBe('paused');

    await page.evaluate(() => {
        document.body.requestPointerLock = () => {
            Object.defineProperty(document, 'pointerLockElement', { configurable: true, value: document.body });
            document.dispatchEvent(new Event('pointerlockchange'));
        };
    });
    await resume.click();
    await expect(resume).toBeHidden();
    const resumed = await page.evaluate(() => {
        const game = window.__game;
        const result = { state: game.state, score: game.levelScore, z: game.camera.position.z };
        game.state = 'attacked';
        delete document.pointerLockElement;
        document.dispatchEvent(new Event('pointerlockchange'));
        return { ...result, attack: game.state };
    });
    expect(resumed).toEqual({ state: 'playing', score: 2, z: -5, attack: 'attacked' });
});
