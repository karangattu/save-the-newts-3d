import { test, expect } from '@playwright/test';

const BASE_URL = 'http://localhost:3000';

test.use({ launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });

test.describe('Roadside predator territories', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto(BASE_URL, { waitUntil: 'networkidle' });
        await page.waitForFunction(() => !!window.__game, null, { timeout: 60000 });
    });

    test('bear guards the left side and mountain lion guards the right side', async ({ page }) => {
        const results = await page.evaluate(() => {
            const game = window.__game;
            const originalGetPosition = game.player.getPosition;
            const originalRandom = Math.random;
            try {
                Math.random = () => 0;
                return [130, 210, 300].map(d => {
                    const checkAt = (lateral) => {
                        game.player.getPosition = () => game.roadCurve.offset(d, lateral, 1.7);
                        return game.checkDangerZones();
                    };
                    return { road: checkAt(0), bear: checkAt(-13), mountainLion: checkAt(19) };
                });
            } finally {
                game.player.getPosition = originalGetPosition;
                Math.random = originalRandom;
            }
        });

        for (const result of results) {
            expect(result.road).toEqual({ inDanger: false });
            expect(result.bear).toEqual({ inDanger: true, type: 'predator', predator: 'bear' });
            expect(result.mountainLion).toEqual({ inDanger: true, type: 'predator', predator: 'mountain lion' });
        }
    });
});
