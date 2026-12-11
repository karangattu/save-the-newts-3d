import { test, expect } from '@playwright/test';

const BASE_URL = 'http://localhost:3000';

test.use({ launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });

test.describe('Roadside predator territories', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto(BASE_URL, { waitUntil: 'networkidle' });
        await page.waitForFunction(() => !!window.__game, null, { timeout: 15000 });
    });

    test('bear guards the left side and mountain lion guards the right side', async ({ page }) => {
        const results = await page.evaluate(async () => {
            const THREE = await import('three');
            const game = window.__game;
            const originalGetPosition = game.player.getPosition;
            const originalGetRoadDataAtZ = game.levelManager.getRoadDataAtZ;
            const originalRandom = Math.random;

            try {
                game.levelManager.getRoadDataAtZ = (z) => ({
                    point: new THREE.Vector3(0, 0, z),
                    normal: new THREE.Vector3(1, 0, 0)
                });
                Math.random = () => 0;

                const checkAt = (x) => {
                    game.player.getPosition = () => new THREE.Vector3(x, 1.7, 0);
                    return game.checkDangerZones();
                };

                return {
                    road: checkAt(0),
                    bear: checkAt(-20),
                    mountainLion: checkAt(20)
                };
            } finally {
                game.player.getPosition = originalGetPosition;
                game.levelManager.getRoadDataAtZ = originalGetRoadDataAtZ;
                Math.random = originalRandom;
            }
        });

        expect(results.road).toEqual({ inDanger: false });
        expect(results.bear).toEqual({ inDanger: true, type: 'predator', predator: 'bear' });
        expect(results.mountainLion).toEqual({ inDanger: true, type: 'predator', predator: 'mountain lion' });
    });
});
