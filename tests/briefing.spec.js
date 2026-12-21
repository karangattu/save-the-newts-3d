import { test, expect } from '@playwright/test';

test.use({
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
    viewport: { width: 812, height: 375 }, isMobile: true, hasTouch: true
});

test('posters, fades and the touch guide suspend play without refilling endless battery', async ({ page }) => {
    test.slow();
    await page.goto('http://localhost:3000/?quality=low');
    await page.clock.install({ time: 0 });
    await page.clock.pauseAt(60_000);
    await page.evaluate(() => {
        const game = window.__game;
        game.ui.hideStartScreen();
        game.ui.showGameScreen();
        game.finalizeGameStart();
    });
    const sample = () => page.evaluate(() => {
        const game = window.__game;
        game.update(0.1);
        return [game.state, game.flashlight.battery, game.elapsedTime, game.carManager.spawnTimer];
    });
    const frozen = ['briefing', 100, 0, 0];
    expect(await sample()).toEqual(frozen);
    await page.clock.runFor(3800);
    await expect(page.locator('#level-start-message')).toBeAttached();
    expect(await sample()).toEqual(frozen);
    await page.clock.runFor(5000);
    await expect(page.locator('#level-start-message')).not.toBeAttached();
    expect(await sample()).toEqual(frozen);
    await page.locator('#onboarding-dismiss').dispatchEvent('click');
    await page.clock.runFor(200);
    expect(await sample()).toEqual(frozen);
    await page.clock.runFor(100);
    const [state, battery, time] = await sample();
    expect(state).toBe('playing');
    expect(battery).toBeLessThan(100);
    expect(time).toBeCloseTo(0.1);
    await page.evaluate(async () => {
        const game = window.__game;
        game.currentLevel = 3;
        game.flashlight.battery = 37;
        await game.loadNextLevel();
    });
    await expect(page.locator('.level-goal')).toHaveText('Rescue 11 newts');
    await page.clock.runFor(3900);
    expect(await sample()).toEqual(['briefing', 37, time, 0]);
    await page.clock.runFor(150);
    const resumed = await sample();
    expect(resumed[1]).toBeLessThan(37);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.clock.runFor(50);
    await expect(page.locator('#rotate-hint')).toHaveCount(0);
    const portrait = await page.evaluate(() => {
        const game = window.__game;
        game.update(0.1);
        return {
            state: game.state,
            battery: game.flashlight.battery,
            elapsedTime: game.elapsedTime,
            fov: game.camera.fov
        };
    });
    expect(portrait.state).toBe('playing');
    expect(portrait.battery).toBeLessThan(resumed[1]);
    expect(portrait.elapsedTime).toBeGreaterThan(resumed[2]);
    expect(portrait.fov).toBeGreaterThan(75);

    const pause = await page.locator('#pause-btn').boundingBox();
    const stick = await page.locator('#joystick-knob').boundingBox();
    const session = await page.context().newCDPSession(page);
    const move = { id: 1, x: stick.x + stick.width / 2, y: stick.y - 10 };
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [move] });
    expect(await page.evaluate(() => window.__game.player.joystickInput.y)).toBeGreaterThan(0);
    await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [move, { id: 2, x: pause.x + 22, y: pause.y + 22 }]
    });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('#fullscreen-btn')).toBeVisible();
    expect((await sample()).slice(0, 3)).toEqual(['paused', portrait.battery, portrait.elapsedTime]);
    await page.locator('#resume-button').dispatchEvent('click');
    expect((await sample())[0]).toBe('playing');
    expect(await page.evaluate(() => window.__game.player.joystickInput)).toEqual({ x: 0, y: 0 });
});
