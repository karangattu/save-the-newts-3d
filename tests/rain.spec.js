const { test, expect } = require('./component-test');

test('storm rain decodes locally, loops once and respects pause during loading', async ({ page }) => {
    const result = await page.evaluate(async () => {
        const { AudioManager } = await import('/js/audio.js');
        const audio = new AudioManager();
        audio.init();
        for (const level of [1, 2]) {
            audio.startAmbient(level);
            audio.stopAmbient();
        }
        const dry = audio.rainBuffer === null;
        audio.startAmbient(3);
        audio.stopAmbient();
        const buffer = await audio.rainBuffer;
        const paused = audio.ambientNodes.length === 0 && !audio.thunderInterval;
        const loops = [];
        for (const level of [3, 4]) {
            audio.startAmbient(level);
            await audio.rainBuffer;
            loops.push(audio.ambientNodes.filter(node => node.loop && node.buffer === buffer).length);
            audio.stopAmbient();
        }
        await audio.audioContext.close();
        return { dry, paused, duration: buffer?.duration, loops };
    });
    expect(result.dry).toBe(true);
    expect(result.paused).toBe(true);
    expect(result.duration).toBeGreaterThan(25);
    expect(result.loops).toEqual([1, 1]);
});
