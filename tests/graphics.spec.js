const { test, expect } = require('./component-test');
const fs = require('fs/promises');
const path = require('path');

test.use({ launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });

test.describe('Graphics and flashlight enhancements', () => {
    test('crossing signs show the printed face ahead of the post on both approaches', async ({ page }) => {
        const results = await page.evaluate(async () => {
            const THREE = await import('three');
            const { LevelManager } = await import('/js/levels.js');
            const { NEWT_CROSSINGS } = await import('/js/limekiln.js');
            const { buildRoadside } = await import('/js/roadside.js');
            const level = new LevelManager(new THREE.Scene());
            const road = level.createAlmaBridgeRoadCurve();
            buildRoadside(level);
            const symbol = level.getNewtCrossingSignTexture();
            // Raycast the finished batches from eye level. A post piercing the
            // print will be hit first, and mirrored lettering faces away.
            return NEWT_CROSSINGS.flatMap(([d, side]) => [-1, 1].map(direction => {
                function firstHit(height) {
                    const origin = road.offset(d - direction * 3, side * 4, 1.7);
                    const aim = road.offset(d, side * 4.8, height).sub(origin).normalize();
                    const [hit] = new THREE.Raycaster(origin, aim).intersectObjects(level.levelObjects);
                    return hit.face.normal.dot(aim) < 0 ? hit.object.material.map : null;
                }
                return { symbol: firstHit(2.12) === symbol, label: !!firstHit(1.32) };
            }));
        });
        expect(results).toHaveLength(4);
        for (const result of results) {
            expect(result).toEqual({ symbol: true, label: true });
        }
    });

    test('renderer uses ACES tone mapping and sRGB output', async () => {
        const mainJsPath = path.resolve(__dirname, '../js/main.js');
        const mainJsSource = await fs.readFile(mainJsPath, 'utf8');

        expect(mainJsSource).toContain('THREE.ACESFilmicToneMapping');
        expect(mainJsSource).toContain('THREE.SRGBColorSpace');
    });

    test('runtime assets are vendored for offline and APK builds', async () => {
        const mainHtmlPath = path.resolve(__dirname, '../index.html');
        const mainHtmlSource = await fs.readFile(mainHtmlPath, 'utf8');

        expect(mainHtmlSource).not.toContain('cdn.jsdelivr.net');
        expect(mainHtmlSource).not.toContain('cdnjs.cloudflare.com');
        expect(mainHtmlSource).not.toContain('fonts.googleapis.com');
        expect(mainHtmlSource).not.toContain('fonts.gstatic.com');
        expect(mainHtmlSource).toContain('vendor/three/three.module.min.js');
        expect(mainHtmlSource).toContain('vendor/fontawesome/css/solid.min.css');
        expect(mainHtmlSource).toContain('vendor/fontawesome/css/regular.min.css');
        expect(mainHtmlSource).toContain('vendor/fonts/mona-sans.css');
    });

    test('flashlight creates spotlight and outer glow', async ({ page }) => {
        const flashlightConfig = await page.evaluate(async () => {
            const THREE = await import('three');
            const { Flashlight } = await import('/js/flashlight.js');

            const scene = new THREE.Scene();
            const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);

            const fl = new Flashlight(camera, scene, false);

            return {
                hasSpotlight: !!fl.spotlight,
                spotlightIntensity: fl.spotlight.intensity,
                spotlightColor: '#' + fl.spotlight.color.getHexString(),
                penumbra: fl.spotlight.penumbra,
                hasOuterGlow: !!fl.outerGlow,
                outerGlowAngle: fl.outerGlow.angle,
                hasVolumetricCone: !!fl.volumetricCone,
                hasFillLight: !!fl.fillLight,
                battery: fl.getBattery()
            };
        });

        expect(flashlightConfig.hasSpotlight).toBeTruthy();
        expect(flashlightConfig.hasOuterGlow).toBeTruthy();
        expect(flashlightConfig.hasVolumetricCone).toBeTruthy();
        expect(flashlightConfig.hasFillLight).toBeTruthy();
        expect(flashlightConfig.penumbra).toBeGreaterThanOrEqual(0.5);
        expect(flashlightConfig.battery).toBe(100);
        expect(flashlightConfig.outerGlowAngle).toBeGreaterThan(flashlightConfig.penumbra);
    });

    test('flashlight volumetric cone is skipped on mobile', async ({ page }) => {
        const mobileConfig = await page.evaluate(async () => {
            const THREE = await import('three');
            const { Flashlight } = await import('/js/flashlight.js');

            const scene = new THREE.Scene();
            const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);

            const fl = new Flashlight(camera, scene, true);

            return {
                hasVolumetricCone: !!fl.volumetricCone,
                hasOuterGlow: !!fl.outerGlow,
                maxIntensity: fl.maxIntensity
            };
        });

        expect(mobileConfig.hasVolumetricCone).toBeFalsy();
        expect(mobileConfig.hasOuterGlow).toBeTruthy();
        expect(mobileConfig.maxIntensity).toBe(14);
    });

    test('high detail mobile enables shadows, cone, and full flashlight range', async ({ page }) => {
        const config = await page.evaluate(async () => {
            const THREE = await import('three');
            const { Flashlight } = await import('/js/flashlight.js');

            const scene = new THREE.Scene();
            const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);

            const fl = new Flashlight(camera, scene, true, true);

            return {
                highDetail: fl.highDetail,
                maxIntensity: fl.maxIntensity,
                hasVolumetricCone: !!fl.volumetricCone,
                castsShadow: fl.spotlight.castShadow,
                shadowSize: fl.spotlight.shadow.mapSize.width
            };
        });

        expect(config.highDetail).toBe(true);
        expect(config.maxIntensity).toBe(60);
        expect(config.hasVolumetricCone).toBe(true);
        expect(config.castsShadow).toBe(true);
        expect(config.shadowSize).toBe(2048);
    });

    test('flashlight intensity lerps smoothly and flicker activates on low battery', async ({ page }) => {
        const flickerResult = await page.evaluate(async () => {
            const THREE = await import('three');
            const { Flashlight } = await import('/js/flashlight.js');

            const scene = new THREE.Scene();
            const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);
            camera.position.set(0, 1.7, 0);

            const fl = new Flashlight(camera, scene, false);

            fl.update(0.016, 0);
            const normalIntensity = fl.currentIntensity;

            fl.battery = 10;
            const intensities = [];
            for (let i = 0; i < 60; i++) {
                fl.update(0.016, i * 0.016);
                intensities.push(fl.currentIntensity);
            }

            const hasVariation = new Set(intensities.map(v => Math.round(v * 100))).size > 1;

            return {
                normalIntensityPositive: normalIntensity > 0,
                lowBatteryHasVariation: hasVariation,
                finalColor: '#' + fl.spotlight.color.getHexString()
            };
        });

        expect(flickerResult.normalIntensityPositive).toBeTruthy();
        expect(flickerResult.lowBatteryHasVariation).toBeTruthy();
    });

    test('rescue pulse temporarily boosts intensity', async ({ page }) => {
        const pulseResult = await page.evaluate(async () => {
            const THREE = await import('three');
            const { Flashlight } = await import('/js/flashlight.js');

            const scene = new THREE.Scene();
            const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);

            const fl = new Flashlight(camera, scene, false);
            fl.update(0.016, 0);
            const baseIntensity = fl.targetIntensity;

            fl.pulseOnRescue();
            fl.update(0.016, 0.016);
            const pulseIntensity = fl.targetIntensity;

            return {
                baseIntensity,
                pulseIntensity,
                pulseBoosted: pulseIntensity > baseIntensity
            };
        });

        expect(pulseResult.pulseBoosted).toBeTruthy();
    });

    test('newts have species-specific high-quality graphics and eye glow behaviors', async ({ page }) => {
        const config = await page.evaluate(async () => {
            const THREE = await import('three');
            const { NewtManager } = await import('/js/newts.js');

            const scene = new THREE.Scene();
            const flashlight = { isPointIlluminated: () => true };
            const manager = new NewtManager(scene, flashlight, null, false);
            
            const californiaNewt = manager.createNewtMesh();
            const redBelliedNewt = manager.createNewtMesh();
            redBelliedNewt.userData.isBonus = true;

            manager.resetNewtAppearance(californiaNewt);
            manager.resetNewtAppearance(redBelliedNewt);

            const caliEyes = californiaNewt.userData.eyes;
            const rbEyes = redBelliedNewt.userData.eyes;

            const hasCaliPupil = caliEyes && caliEyes.left.children.length === 1;
            const hasRbPupil = rbEyes && rbEyes.left.children.length === 1;

            // Trigger illumination updates
            const mockCaliNewtObj = {
                mesh: californiaNewt,
                walkCycle: 0,
                isIlluminated: false,
                illuminationTime: 0,
                isPaused: true,
                pauseTimer: 0,
                pauseDuration: 999,
                nextPauseIn: 999
            };
            const mockRbNewtObj = {
                mesh: redBelliedNewt,
                walkCycle: 0,
                isIlluminated: false,
                illuminationTime: 0,
                isPaused: true,
                pauseTimer: 0,
                pauseDuration: 999,
                nextPauseIn: 999
            };

            manager.newts = [mockCaliNewtObj, mockRbNewtObj];
            // Pass true to force illumination check
            manager.update(0.016, 0.016, new THREE.Vector3(0, 0, 0));

            const caliEyelids = californiaNewt.userData.eyelids;
            const rbEyelids = redBelliedNewt.userData.eyelids;

            return {
                caliBodyColor: '#' + californiaNewt.userData.bodyMaterial.color.getHexString(),
                caliBellyColor: '#' + californiaNewt.userData.bellyMaterial.color.getHexString(),
                caliEyeColor: '#' + caliEyes.left.material.color.getHexString(),
                hasCaliBump: !!californiaNewt.userData.bodyMaterial.bumpMap,
                hasCaliPupil,
                caliEyelidColor: '#' + caliEyelids.left.material.color.getHexString(),
                caliEyelidZ: caliEyelids.left.position.z,

                rbBodyColor: '#' + redBelliedNewt.userData.bodyMaterial.color.getHexString(),
                rbBellyColor: '#' + redBelliedNewt.userData.bellyMaterial.color.getHexString(),
                rbEyeColor: '#' + rbEyes.left.material.color.getHexString(),
                hasRbBump: !!redBelliedNewt.userData.bodyMaterial.bumpMap,
                hasRbPupil,
                rbEyelidColor: '#' + rbEyelids.left.material.color.getHexString(),
                rbEyelidZ: rbEyelids.left.position.z,

                caliEmissiveHex: '#' + caliEyes.left.material.emissive.getHexString(),
                rbEmissiveHex: '#' + rbEyes.left.material.emissive.getHexString()
            };
        });

        expect(config.caliBodyColor.toLowerCase()).toBe('#643216');
        expect(config.caliBellyColor.toLowerCase()).toBe('#ffaa00');
        expect(config.caliEyeColor.toLowerCase()).toBe('#ddaa20');
        expect(config.hasCaliBump).toBeTruthy();
        expect(config.hasCaliPupil).toBeTruthy();
        expect(config.caliEyelidColor.toLowerCase()).toBe('#ffaa00');
        expect(config.caliEyelidZ).toBeCloseTo(0.165, 3);

        expect(config.rbBodyColor.toLowerCase()).toBe('#16181a');
        expect(config.rbBellyColor.toLowerCase()).toBe('#ff3300');
        expect(config.rbEyeColor.toLowerCase()).toBe('#0f0c0b');
        expect(config.hasRbBump).toBeTruthy();
        expect(config.hasRbPupil).toBeTruthy();
        expect(config.rbEyelidColor.toLowerCase()).toBe('#16181a');
        expect(config.rbEyelidZ).toBeCloseTo(0.135, 3);

        // California eyes should be glowing/emissive
        expect(config.caliEmissiveHex.toLowerCase()).toBe('#ffcc00');
        expect(config.rbEmissiveHex.toLowerCase()).toBe('#000000');
    });

    test('high resolution textures with anisotropic filtering and mipmaps are generated', async ({ page }) => {
        const texturesInfo = await page.evaluate(async () => {
            const THREE = await import('three');
            const { LevelManager } = await import('/js/levels.js');
            const { CarManager } = await import('/js/cars.js');
            const { NewtManager } = await import('/js/newts.js');

            const scene = new THREE.Scene();
            const camera = new THREE.PerspectiveCamera(75, 1, 0.25, 600);
            const renderer = new THREE.WebGLRenderer();

            const levelMgr = new LevelManager(scene, camera, renderer, false, {
                highDetail: true,
                textureScale: 2
            });
            const asphalt = levelMgr.createAsphaltTexture();
            const grass = levelMgr.createGrassTexture();
            const rock = levelMgr.createRockTexture();

            const carMgr = new CarManager(scene, null, {});
            const glow = carMgr.createGlowTexture();

            const newtMgr = new NewtManager(scene, { isPointIlluminated: () => true }, null, false);
            const newtMesh = newtMgr.createNewtMesh();
            const bumpMap = newtMesh.userData.bodyMaterial.bumpMap;

            return {
                asphaltWidth: asphalt.image.width,
                asphaltHeight: asphalt.image.height,
                asphaltMipmaps: asphalt.generateMipmaps,
                asphaltAnisotropy: asphalt.anisotropy,

                grassWidth: grass.image.width,
                grassHeight: grass.image.height,
                grassMipmaps: grass.generateMipmaps,

                rockWidth: rock.image.width,
                rockHeight: rock.image.height,
                rockMipmaps: rock.generateMipmaps,

                glowWidth: glow.image.width,
                glowHeight: glow.image.height,

                bumpWidth: bumpMap ? bumpMap.image.width : 0,
                bumpHeight: bumpMap ? bumpMap.image.height : 0
            };
        });

        expect(texturesInfo.asphaltWidth).toBe(1024);
        expect(texturesInfo.asphaltHeight).toBe(2048);
        expect(texturesInfo.asphaltMipmaps).toBe(true);
        expect(texturesInfo.asphaltAnisotropy).toBeGreaterThanOrEqual(1);

        expect(texturesInfo.grassWidth).toBe(1024);
        expect(texturesInfo.grassHeight).toBe(1024);
        expect(texturesInfo.grassMipmaps).toBe(true);

        expect(texturesInfo.rockWidth).toBe(1024);
        expect(texturesInfo.rockHeight).toBe(1024);
        expect(texturesInfo.rockMipmaps).toBe(true);

        expect(texturesInfo.glowWidth).toBe(256);
        expect(texturesInfo.glowHeight).toBe(256);

        expect(texturesInfo.bumpWidth).toBe(512);
        expect(texturesInfo.bumpHeight).toBe(512);
    });

    test('high quality flashlight shadow resolution, lens beam, and cone alpha', async ({ page }) => {
        const shadowInfo = await page.evaluate(async () => {
            const THREE = await import('three');
            const { Flashlight } = await import('/js/flashlight.js');

            const scene = new THREE.Scene();
            const camera = new THREE.PerspectiveCamera(75, 1, 0.25, 600);
            const fl = new Flashlight(camera, scene, false);
            fl.setQualityLevel(3);

            return {
                shadowWidth: fl.spotlight.shadow.mapSize.width,
                shadowHeight: fl.spotlight.shadow.mapSize.height,
                shadowRadius: fl.spotlight.shadow.radius,
                shadowBias: fl.spotlight.shadow.bias,
                shadowNormalBias: fl.spotlight.shadow.normalBias,
                shadowNear: fl.spotlight.shadow.camera.near,
                hasBeamMap: !!fl.spotlight.map,
                beamWidth: fl.spotlight.map ? fl.spotlight.map.image.width : 0,
                hasConeAlphaMap: !!(fl.coneMaterial && fl.coneMaterial.alphaMap)
            };
        });

        expect(shadowInfo.shadowWidth).toBe(2048);
        expect(shadowInfo.shadowHeight).toBe(2048);
        expect(shadowInfo.shadowRadius).toBeGreaterThanOrEqual(1);
        expect(shadowInfo.shadowBias).toBeLessThan(0);
        expect(shadowInfo.shadowNormalBias).toBeGreaterThan(0);
        expect(shadowInfo.shadowNear).toBe(0.5);
        expect(shadowInfo.hasBeamMap).toBe(true);
        expect(shadowInfo.beamWidth).toBe(256);
        expect(shadowInfo.hasConeAlphaMap).toBe(true);
    });

    test('terrain PBR materials include normal and roughness maps with anisotropy', async ({ page }) => {
        const pbrInfo = await page.evaluate(async () => {
            const THREE = await import('three');
            const { LevelManager } = await import('/js/levels.js');

            const scene = new THREE.Scene();
            const camera = new THREE.PerspectiveCamera(75, 1, 0.25, 600);
            const renderer = new THREE.WebGLRenderer();

            const levelMgr = new LevelManager(scene, camera, renderer, false, {
                highDetail: true,
                textureScale: 2
            });
            const asphalt = levelMgr.createAsphaltPBR(1);
            const grass = levelMgr.createGrassPBR();
            const rock = levelMgr.createRockPBR();
            const stopTex = levelMgr.getStopSignTexture();
            const crossingTex = levelMgr.getNewtCrossingSignTexture();

            return {
                asphaltNormal: !!asphalt.normalMap,
                asphaltRoughness: !!asphalt.roughnessMap,
                asphaltMipmaps: asphalt.normalMap.generateMipmaps,
                asphaltAnisotropy: asphalt.map.anisotropy,
                grassNormal: !!grass.normalMap,
                grassRoughness: !!grass.roughnessMap,
                rockNormal: !!rock.normalMap,
                rockRoughness: !!rock.roughnessMap,
                stopSignSize: stopTex.image.width,
                crossingSignSize: crossingTex.image.width
            };
        });

        expect(pbrInfo.asphaltNormal).toBe(true);
        expect(pbrInfo.asphaltRoughness).toBe(true);
        expect(pbrInfo.asphaltMipmaps).toBe(true);
        expect(pbrInfo.asphaltAnisotropy).toBeGreaterThanOrEqual(1);
        expect(pbrInfo.grassNormal).toBe(true);
        expect(pbrInfo.grassRoughness).toBe(true);
        expect(pbrInfo.rockNormal).toBe(true);
        expect(pbrInfo.rockRoughness).toBe(true);
        expect(pbrInfo.stopSignSize).toBeGreaterThanOrEqual(256);
        expect(pbrInfo.crossingSignSize).toBeGreaterThanOrEqual(256);
    });

    test('newts and cars use MeshPhysicalMaterial clearcoat and high-res textures on high detail', async ({ page }) => {
        const info = await page.evaluate(async () => {
            const THREE = await import('three');
            const { NewtManager } = await import('/js/newts.js');
            const { CarManager } = await import('/js/cars.js');

            const scene = new THREE.Scene();
            const newtMgr = new NewtManager(scene, { isPointIlluminated: () => true }, null, false);
            const newtMesh = newtMgr.createNewtMesh();

            const carMgr = new CarManager(scene, null, { isLowEnd: false });
            const bodyMat = carMgr.createBodyMaterial(false, 0x3e6ae1);
            const coneTex = carMgr.createConeTexture();

            return {
                newtClearcoat: newtMesh.userData.bodyMaterial.clearcoat,
                newtHasRoughnessMap: !!newtMesh.userData.bodyMaterial.roughnessMap,
                newtRoughnessWidth: newtMesh.userData.bodyMaterial.roughnessMap.image.width,
                carClearcoat: bodyMat.clearcoat,
                carIsPhysical: bodyMat.isMeshPhysicalMaterial,
                coneWidth: coneTex.image.width,
                plateHasMap: !!carMgr.sharedMaterials.licensePlate.map
            };
        });

        expect(info.newtClearcoat).toBeGreaterThan(0.4);
        expect(info.newtHasRoughnessMap).toBe(true);
        expect(info.newtRoughnessWidth).toBe(512);
        expect(info.carIsPhysical).toBe(true);
        expect(info.carClearcoat).toBeGreaterThan(0.7);
        expect(info.coneWidth).toBe(256);
        expect(info.plateHasMap).toBe(true);
    });

    test('Mona Sans font is loaded locally and applied to body and buttons', async ({ page }) => {
        const fontDetails = await page.evaluate(() => {
            const fontLink = document.querySelector('link[href*="mona-sans.css"]');
            const bodyFont = window.getComputedStyle(document.body).fontFamily;
            const buttonFont = window.getComputedStyle(document.querySelector('#start-button')).fontFamily;

            return {
                hasFontLink: !!fontLink,
                bodyFont,
                buttonFont
            };
        });

        expect(fontDetails.hasFontLink).toBe(true);
        expect(fontDetails.bodyFont.toLowerCase()).toContain('mona sans');
        expect(fontDetails.buttonFont.toLowerCase()).toContain('mona sans');
    });
});
