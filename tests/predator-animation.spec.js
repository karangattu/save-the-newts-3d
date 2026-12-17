import { test, expect } from './component-test';

test.describe('Predator attack visibility', () => {
    test('both animals spawn in the player view regardless of look direction', async ({ page }) => {
        const results = await page.evaluate(async () => {
            const THREE = await import('three');
            const { PredatorManager } = await import('/js/predators.js');
            const scene = new THREE.Scene();
            const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.25, 600);
            camera.rotation.order = 'YXZ';
            const manager = new PredatorManager(scene, camera);
            await manager.modelsReady;
            const types = ['mountain lion', 'bear'];

            const results = types.map((type, index) => {
                camera.position.set(0, 1.7, 0);
                camera.rotation.set(0, index * Math.PI / 2, 0);
                const playerPosition = camera.position.clone();
                const predator = manager.spawnPredator(type, playerPosition);
                scene.updateMatrixWorld(true);

                const height = predator.userData.rig
                    ? predator.userData.rig.box.max.y
                    : (type === 'bear' ? 1.8 : 1.15);
                const center = predator.position.clone().add(new THREE.Vector3(0, height * 0.5, 0));
                const projected = center.project(camera);
                const forward = camera.getWorldDirection(new THREE.Vector3());
                const inFront = predator.position.clone().sub(playerPosition).dot(forward) > 0;

                manager.removePredator();
                return {
                    type,
                    inFront,
                    projected: projected.toArray(),
                    templateLoaded: !!manager.modelTemplates[type]
                };
            });
            manager.reset();
            return results;
        });

        for (const result of results) {
            expect(result.templateLoaded, `${result.type} model loads`).toBe(true);
            expect(result.inFront, `${result.type} spawns ahead of the player`).toBe(true);
            expect(Math.abs(result.projected[0]), `${result.type} stays in horizontal view`).toBeLessThan(0.9);
            expect(Math.abs(result.projected[1]), `${result.type} stays in vertical view`).toBeLessThan(0.9);
            expect(result.projected[2]).toBeGreaterThan(-1);
            expect(result.projected[2]).toBeLessThan(1);
        }
    });

    for (const type of ['mountain lion', 'bear']) {
        test(`${type} remains framed and stops before the near clip`, async ({ page }) => {
            const result = await page.evaluate(async (predatorType) => {
                const THREE = await import('three');
                const { PredatorManager } = await import('/js/predators.js');
                const scene = new THREE.Scene();
                const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.25, 600);
                camera.rotation.order = 'YXZ';
                const flashlightLights = [
                    new THREE.PointLight(0xffffff, 60),
                    new THREE.PointLight(0xffffff, 5)
                ];
                const manager = new PredatorManager(scene, camera, () => 0, flashlightLights);
                await manager.modelsReady;
                camera.position.set(0, 1.7, 0);
                camera.rotation.set(-0.08, 0.8, 0);
                const target = camera.position.clone();
                const targetGround = target.clone().setY(0);
                const initialCameraRotation = camera.quaternion.clone();
                const predator = manager.spawnPredator(predatorType, target);
                const rig = predator.userData.rig;
                const height = rig
                    ? rig.box.max.y
                    : (predatorType === 'bear' ? 1.8 : 1.15);
                let hindSymmetry = null;
                if (rig) {
                    predator.updateMatrixWorld(true);
                    const blPos = new THREE.Vector3();
                    const brPos = new THREE.Vector3();
                    rig.bones.get('BLl').getWorldPosition(blPos);
                    rig.bones.get('BRl').getWorldPosition(brPos);
                    predator.worldToLocal(blPos);
                    predator.worldToLocal(brPos);
                    hindSymmetry = {
                        blX: blPos.x,
                        brX: brPos.x,
                        blZ: blPos.z,
                        brZ: brPos.z
                    };
                }
                const hasTailTip = !!rig?.bones?.has('tailTip');
                const hasJaw = !!rig?.bones?.has('jaw');
                const pawCount = rig?.paws?.length ?? 0;
                const tmpPaw = new THREE.Vector3();
                let minPawY = Infinity;
                const samples = [];
                let completed = false;
                const duration = 900;
                const frameStepMs = 30;
                const maxFrames = 200;
                let now = 0;
                let nextFrameId = 1;
                const scheduledFrames = new Map();
                const originalNow = performance.now;
                const hasOwnNow = Object.prototype.hasOwnProperty.call(performance, 'now');
                const originalRAF = window.requestAnimationFrame;
                const originalCancelRAF = window.cancelAnimationFrame;

                const recordSample = (checkPaws = false) => {
                    scene.updateMatrixWorld(true);
                    const center = predator.position.clone();
                    center.y += height * 0.55;
                    const projected = center.project(camera);
                    if (checkPaws && rig?.paws?.length) {
                        for (const index of rig.paws) {
                            rig.mesh.getVertexPosition(index, tmpPaw).applyMatrix4(rig.mesh.matrixWorld);
                            if (tmpPaw.y < minPawY) minPawY = tmpPaw.y;
                        }
                    }
                    samples.push({
                        projected: projected.toArray(),
                        distance: predator.position.distanceTo(targetGround),
                        height: predator.position.y,
                        torsoYaw: rig ? rig.bones.get('chest').rotation.y : 0,
                        beamIntensity: flashlightLights[0].intensity
                    });
                };

                performance.now = () => now;
                window.requestAnimationFrame = (callback) => {
                    const id = nextFrameId++;
                    scheduledFrames.set(id, callback);
                    return id;
                };
                window.cancelAnimationFrame = (id) => {
                    scheduledFrames.delete(id);
                };

                try {
                    manager.animateAttack(target, duration, () => {
                        completed = true;
                    });
                    recordSample(true);

                    for (let frame = 0; frame < maxFrames && !completed; frame++) {
                        now += frameStepMs;
                        const callbacks = [...scheduledFrames.values()];
                        scheduledFrames.clear();
                        if (callbacks.length === 0) break;
                        for (const callback of callbacks) {
                            callback(now);
                        }
                        recordSample(true);
                    }

                    const finalSample = samples[samples.length - 1];
                    const yaws = samples.map((s) => s.torsoYaw);
                    const minBeamIntensity = Math.min(...samples.map((s) => s.beamIntensity));
                    manager.removePredator();
                    const restoredBeamIntensities = flashlightLights.map((light) => light.intensity);
                    return {
                        completed,
                        hasTailTip,
                        hasJaw,
                        pawCount,
                        minPawY,
                        minBeamIntensity,
                        restoredBeamIntensities,
                        hindSymmetry,
                        sampleCount: samples.length,
                        maxHeight: Math.max(...samples.map((s) => s.height)),
                        torsoYawRange: Math.max(...yaws) - Math.min(...yaws),
                        allInView: samples.every(({ projected }) => (
                            Math.abs(projected[0]) < 1
                            && Math.abs(projected[1]) < 1
                            && projected[2] > -1
                            && projected[2] < 1
                        )),
                        finalDistance: finalSample.distance,
                        finalHeight: finalSample.height,
                        cameraTurn: camera.quaternion.angleTo(initialCameraRotation)
                    };
                } finally {
                    manager.reset();
                    if (hasOwnNow) {
                        performance.now = originalNow;
                    } else {
                        delete performance.now;
                    }
                    window.requestAnimationFrame = originalRAF;
                    window.cancelAnimationFrame = originalCancelRAF;
                }
            }, type);

            expect(result.completed).toBe(true);
            expect(result.hasTailTip).toBe(true);
            expect(result.hasJaw).toBe(true);
            expect(result.pawCount).toBeGreaterThan(0);
            expect(result.pawCount).toBeLessThanOrEqual(96);
            expect(result.minPawY).toBeGreaterThanOrEqual(-0.02);
            expect(result.minBeamIntensity).toBeLessThan(10);
            expect(result.restoredBeamIntensities).toEqual([60, 5]);
            expect(result.sampleCount).toBeGreaterThan(10);
            expect(result.allInView).toBe(true);
            expect(result.finalDistance).toBeGreaterThan(1.2);
            expect(result.finalHeight).toBeLessThan(0.5);
            expect(result.cameraTurn).toBeGreaterThan(0.2);

            if (type === 'mountain lion') {
                expect(result.maxHeight).toBeGreaterThan(0.5);
                expect(Math.abs(result.hindSymmetry.blX + result.hindSymmetry.brX)).toBeLessThan(0.02);
                expect(Math.abs(result.hindSymmetry.blZ - result.hindSymmetry.brZ)).toBeLessThan(0.02);
            } else {
                expect(result.maxHeight).toBeLessThan(0.25);
                expect(result.torsoYawRange).toBeGreaterThan(0.35);
            }
        });
    }
});
