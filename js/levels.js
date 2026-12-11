// levels.js - Level management and scene generation for 3 levels
// All 3 levels share the same Alma Bridge Road curve (Lexington Reservoir area)
// Level 1: Clear night  |  Level 2: Just after sunset  |  Level 3: Rain & wind storm
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export class LevelManager {
    constructor(scene, camera, renderer, isMobile = false, options = {}) {
        this.scene = scene;
        this.camera = camera;
        this.renderer = renderer;
        this.isMobile = isMobile;

        // highDetail is independent from isMobile: the Android APK keeps touch
        // controls but uses desktop-grade scene detail and shadows.
        this.highDetail = options.highDetail ?? !isMobile;
        this.textureScale = options.textureScale ?? (this.highDetail ? 2 : 1);
        this.currentLevel = 1;

        this.levelObjects = [];
        this.roadCurve = null;
        this.dangerZones = null;
        this.roadBounds = null;

        // Quality scaling (1 = low, 2 = medium, 3 = high)
        this.qualityLevel = this.highDetail ? 3 : 1;
        this.rainUpdateInterval = 3;
        this.rainActiveFraction = 1;
        this.rainFrameCounter = 0;
        this.setQualityLevel(this.qualityLevel);

        // Rain system
        this.rain = null;
        this.rainGeometry = null;
        this.rainVelocities = null;

        // Wind for level 3
        this.windStrength = 0;
        this.weatherTime = 0;
        this.weatherTransition = null;
        this.targetFogDensity = 0;
        this.targetWindStrength = 0;
        this.windDirection = new THREE.Vector3(1, 0, 0.3);
        this.windTime = 0;

        this.splashParticles = [];
        this.puddlePositions = [];

        // Western Toads & Moths
        this.westernToads = [];
        this.moths = [];

        // Textures created for the active level (disposed on clear)
        this._levelTextures = [];
        this._envRenderTarget = null;
        this._pmremGenerator = null;
        this._waterNormalMap = null;
        this._rockPBR = null;
        this._signTextures = {};

        // Scratch objects to avoid per-frame allocations
        this._scratchMatrix = new THREE.Matrix4();
        this._scratchQuat = new THREE.Quaternion();
        this._scratchEuler = new THREE.Euler();
        this._scratchPos = new THREE.Vector3();
        this._scratchScale = new THREE.Vector3();
    }

    setQualityLevel(level) {
        this.qualityLevel = Math.max(1, Math.min(3, level | 0));

        if (this.qualityLevel === 1) {
            this.rainUpdateInterval = 5;
            this.rainActiveFraction = 0.45;
        } else if (this.qualityLevel === 2) {
            this.rainUpdateInterval = 4;
            this.rainActiveFraction = 0.7;
        } else {
            this.rainUpdateInterval = 3;
            this.rainActiveFraction = 1;
        }

        this.applyRainQuality();
    }

    getScaledCount(count) {
        const scale = this.qualityLevel <= 1 ? 0.5 : (this.qualityLevel === 2 ? 0.7 : 1);
        return Math.max(1, Math.round(count * scale));
    }

    applyRainQuality() {
        if (!this.rainGeometry) return;
        const count = this.rainGeometry.attributes.position.count;
        const activeVertices = Math.floor((count * this.rainActiveFraction) / 2) * 2;
        this.rainGeometry.setDrawRange(0, activeVertices);
    }
    
    loadLevel(levelNum) {
        const previousBackground = this.scene.background && this.scene.background.isColor
            ? this.scene.background.clone()
            : null;
        const previousFogColor = this.scene.fog ? this.scene.fog.color.clone() : null;
        const previousFogDensity = this.scene.fog && this.scene.fog.isFogExp2
            ? this.scene.fog.density
            : 0;

        this.currentLevel = levelNum;
        document.body.dataset.level = String(levelNum);
        this.clearLevel();
        
        if (levelNum === 1) {
            this.createLevel1();
        } else if (levelNum === 2) {
            this.createLevel2();
        } else if (levelNum === 3) {
            this.createLevel3();
        }

        this.targetFogDensity = this.scene.fog && this.scene.fog.isFogExp2
            ? this.scene.fog.density
            : 0;
        this.targetWindStrength = this.windStrength;

        if (previousBackground && previousFogColor && this.scene.fog && this.scene.fog.isFogExp2) {
            const targetBackground = this.scene.background.clone();
            const targetFogColor = this.scene.fog.color.clone();
            this.scene.background.copy(previousBackground);
            this.scene.fog.color.copy(previousFogColor);
            this.scene.fog.density = previousFogDensity;
            this.windStrength = 0;

            let rainOpacity = 0;
            if (this.rain && this.rain.material) {
                rainOpacity = this.rain.material.opacity;
                this.rain.material.opacity = 0;
            }

            this.weatherTransition = {
                elapsed: 0,
                duration: 4,
                fromBackground: previousBackground,
                toBackground: targetBackground,
                fromFogColor: previousFogColor,
                toFogColor: targetFogColor,
                fromFogDensity: previousFogDensity,
                toFogDensity: this.targetFogDensity,
                rainOpacity
            };
        } else {
            this.weatherTransition = null;
        }
        
        return {
            roadCurve: this.roadCurve,
            dangerZones: this.dangerZones,
            roadBounds: this.roadBounds
        };
    }
    
    clearLevel() {
        this.levelObjects.forEach(obj => {
            if (typeof obj.traverse === 'function') {
                obj.traverse(child => {
                    if (child.geometry) child.geometry.dispose();
                    if (child.material) {
                        if (Array.isArray(child.material)) {
                            child.material.forEach(m => m.dispose());
                        } else {
                            child.material.dispose();
                        }
                    }
                });
            } else {
                if (obj.geometry) obj.geometry.dispose();
                if (obj.material) {
                    if (Array.isArray(obj.material)) {
                        obj.material.forEach(m => m.dispose());
                    } else {
                        obj.material.dispose();
                    }
                }
            }
            this.scene.remove(obj);
        });
        this.levelObjects = [];

        this._levelTextures.forEach(tex => tex.dispose());
        this._levelTextures = [];
        this._signTextures = {};
        this._waterNormalMap = null;
        this._rockPBR = null;

        if (this._envRenderTarget) {
            this._envRenderTarget.dispose();
            this._envRenderTarget = null;
        }
        if (this.scene) {
            this.scene.environment = null;
        }
        
        if (this.rain) {
            this.scene.remove(this.rain);
            this.rain = null;
        }
        
        this.splashParticles.forEach(splash => this.scene.remove(splash));
        this.splashParticles = [];
        this.westernToads = [];
        this.moths = [];
        this.mothBodies = null;
        this.mothLeftWings = null;
        this.mothRightWings = null;
        this.windStrength = 0;
    }

    updateWeather(deltaTime) {
        this.weatherTime += deltaTime;

        if (this.weatherTransition) {
            const transition = this.weatherTransition;
            transition.elapsed += deltaTime;
            const linear = Math.min(transition.elapsed / transition.duration, 1);
            const blend = linear * linear * (3 - 2 * linear);

            this.scene.background.lerpColors(transition.fromBackground, transition.toBackground, blend);
            this.scene.fog.color.lerpColors(transition.fromFogColor, transition.toFogColor, blend);
            this.scene.fog.density = THREE.MathUtils.lerp(
                transition.fromFogDensity,
                transition.toFogDensity,
                blend
            );
            this.windStrength = this.targetWindStrength * blend;
            if (this.rain && this.rain.material) {
                this.rain.material.opacity = transition.rainOpacity * blend;
            }

            if (linear >= 1) this.weatherTransition = null;
            return;
        }

        if (this.scene.fog && this.scene.fog.isFogExp2 && this.targetFogDensity > 0) {
            const variation = this.currentLevel === 3
                ? Math.sin(this.weatherTime * 0.22) * 0.04
                : Math.sin(this.weatherTime * 0.08) * 0.015;
            this.scene.fog.density = this.targetFogDensity * (1 + variation);
        }

        if (this._waterNormalMap) {
            this._waterNormalMap.offset.x = (this.weatherTime * 0.03) % 1;
            this._waterNormalMap.offset.y = (this.weatherTime * 0.02) % 1;
        }
    }
    
    // ==================== ALMA BRIDGE ROAD CURVE (same for all 3 levels) ====================
    createAlmaBridgeRoadCurve() {
        const roadLength = 300;
        // S-curves matching Alma Bridge Rd near Lexington Reservoir from the map
        const curvePoints = [
            new THREE.Vector3(-15, 0, -roadLength / 2),
            new THREE.Vector3(-8,  0, -roadLength / 2 + 30),
            new THREE.Vector3(2,   0, -roadLength / 2 + 60),
            new THREE.Vector3(10,  0, -roadLength / 2 + 90),
            new THREE.Vector3(6,   0, -roadLength / 2 + 120),
            new THREE.Vector3(-2,  0, -roadLength / 2 + 150),
            new THREE.Vector3(-8,  0, -roadLength / 2 + 180),
            new THREE.Vector3(-4,  0, -roadLength / 2 + 210),
            new THREE.Vector3(5,   0, -roadLength / 2 + 240),
            new THREE.Vector3(12,  0, -roadLength / 2 + 270),
            new THREE.Vector3(8,   0, roadLength / 2),
        ];
        this.roadCurve = new THREE.CatmullRomCurve3(curvePoints);
        this.roadCurve.tension = 0.4;
        return this.roadCurve;
    }
    
    createRibbonGeometry(curve, width, segments = 200) {
        const vertices = [];
        const indices = [];
        const uvs = [];
        
        for (let i = 0; i <= segments; i++) {
            const t = i / segments;
            const point = curve.getPoint(t);
            const tangent = curve.getTangent(t);
            const normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
            
            const leftPoint = point.clone().add(normal.clone().multiplyScalar(-width / 2));
            const rightPoint = point.clone().add(normal.clone().multiplyScalar(width / 2));
            
            vertices.push(leftPoint.x, leftPoint.y, leftPoint.z);
            vertices.push(rightPoint.x, rightPoint.y, rightPoint.z);
            uvs.push(0, t);
            uvs.push(1, t);
            
            if (i < segments) {
                const base = i * 2;
                indices.push(base, base + 1, base + 2);
                indices.push(base + 1, base + 3, base + 2);
            }
        }
        
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        return geometry;
    }

    getMaxAnisotropy() {
        return Math.min(16, this.renderer?.capabilities?.getMaxAnisotropy?.() || 1);
    }

    configureTexture(texture, repeatX = 1, repeatY = 1, isColor = true) {
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(repeatX, repeatY);
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.anisotropy = this.getMaxAnisotropy();
        texture.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        texture.needsUpdate = true;
        this._levelTextures.push(texture);
        return texture;
    }

    createNormalMapFromHeight(heightField, width, height, strength = 2.0, repeatX = 1, repeatY = 1) {
        const data = new Uint8Array(width * height * 4);
        for (let y = 0; y < height; y++) {
            const ym = (y - 1 + height) % height;
            const yp = (y + 1) % height;
            const row = y * width;
            const rowM = ym * width;
            const rowP = yp * width;
            for (let x = 0; x < width; x++) {
                const xm = (x - 1 + width) % width;
                const xp = (x + 1) % width;
                const dx = (heightField[row + xp] - heightField[row + xm]) * strength;
                const dy = (heightField[rowP + x] - heightField[rowM + x]) * strength;
                const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
                const idx = (row + x) * 4;
                data[idx] = ((-dx * invLen) * 0.5 + 0.5) * 255;
                data[idx + 1] = ((-dy * invLen) * 0.5 + 0.5) * 255;
                data[idx + 2] = (invLen * 0.5 + 0.5) * 255;
                data[idx + 3] = 255;
            }
        }
        const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
        return this.configureTexture(tex, repeatX, repeatY, false);
    }

    createRoughnessMapFromData(values, width, height, repeatX = 1, repeatY = 1) {
        const data = new Uint8Array(width * height * 4);
        for (let i = 0; i < width * height; i++) {
            const v = Math.max(0, Math.min(255, values[i] | 0));
            const idx = i * 4;
            data[idx] = v;
            data[idx + 1] = v;
            data[idx + 2] = v;
            data[idx + 3] = 255;
        }
        const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
        return this.configureTexture(tex, repeatX, repeatY, false);
    }

    // ==================== PROCEDURAL TEXTURES ====================
    createAsphaltPBR(wetness = 0, diffuseOnly = false) {
        const scale = this.textureScale || 1;
        const w = 512 * scale;
        const h = 1024 * scale;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        const img = ctx.createImageData(w, h);
        const pixels = img.data;
        const heightField = diffuseOnly ? null : new Float32Array(w * h);
        const roughField = diffuseOnly ? null : new Uint8Array(w * h);

        const base = wetness > 0 ? 18 : 26;
        for (let y = 0; y < h; y++) {
            const uRow = y * w;
            const wy = (y / h) * Math.PI * 2;
            for (let x = 0; x < w; x++) {
                const u = x / w;
                let n = Math.imul(x + 17, 374761393) ^ Math.imul(y + 31, 668265263);
                n = Math.imul(n ^ (n >>> 13), 1274126177);
                const fine = ((n ^ (n >>> 16)) & 255) / 255;

                const cx = x >> 2;
                const cy = y >> 2;
                let cn = Math.imul(cx + 5, 1103515245) ^ Math.imul(cy + 11, 12345);
                cn = Math.imul(cn ^ (cn >>> 13), 1597334677);
                const coarse = ((cn ^ (cn >>> 16)) & 255) / 255;

                const tireBand = (
                    (u > 0.145 && u < 0.24) ||
                    (u > 0.26 && u < 0.355) ||
                    (u > 0.645 && u < 0.74) ||
                    (u > 0.76 && u < 0.855)
                ) ? 1 : 0;

                const speckle = (fine - 0.5) * 26 + (coarse - 0.5) * 14;
                const trackShade = tireBand ? -5 : 0;
                const dampWave = wetness > 0
                    ? Math.max(0, Math.sin(u * 12 + Math.sin(wy * 2) * 1.4) * Math.cos(wy * 3 + u * 5))
                    : 0;
                const g = Math.max(6, Math.min(255, base + speckle + trackShade - dampWave * 5));

                const idx = (uRow + x) * 4;
                pixels[idx] = g | 0;
                pixels[idx + 1] = g | 0;
                pixels[idx + 2] = Math.min(255, (g + 2 + dampWave * 6) | 0);
                pixels[idx + 3] = 255;

                if (!diffuseOnly) {
                    const i = uRow + x;
                    heightField[i] = fine * 0.65 + coarse * 0.35 - tireBand * 0.15;
                    const baseRough = wetness > 0
                        ? (205 - dampWave * 145 - tireBand * 25 - fine * 20)
                        : (230 - tireBand * 30 - (1 - fine) * 25);
                    roughField[i] = Math.max(25, Math.min(250, baseRough));
                }
            }
        }
        ctx.putImageData(img, 0, 0);

        ctx.save();
        ctx.scale(scale, scale);

        ctx.strokeStyle = 'rgba(0,0,0,0.42)';
        ctx.lineWidth = 2;
        for (let i = 0; i < 6; i++) {
            ctx.beginPath();
            let x = Math.random() * 512;
            ctx.moveTo(x, Math.random() * 1024);
            for (let s = 0; s < 6; s++) {
                x += (Math.random() - 0.5) * 50;
                ctx.lineTo(x, Math.random() * 1024);
            }
            ctx.stroke();
        }

        const edgeU = (0.5 / 12) * 512;
        const lineW = Math.max(3, (0.15 / 12) * 512);
        ctx.fillStyle = wetness > 0 ? 'rgba(220,220,215,0.92)' : 'rgba(240,240,235,0.96)';
        ctx.fillRect(edgeU - lineW / 2, 0, lineW, 1024);
        ctx.fillRect(512 - edgeU - lineW / 2, 0, lineW, 1024);

        const dashW = Math.max(4, (0.15 / 12) * 512);
        ctx.fillStyle = wetness > 0 ? 'rgba(210,170,30,0.88)' : 'rgba(255,208,0,0.96)';
        ctx.fillRect(256 - dashW / 2, 0, dashW, 512);

        ctx.fillStyle = wetness > 0 ? 'rgba(80,95,110,0.16)' : 'rgba(110,110,105,0.12)';
        ctx.fillRect(172, 0, 36, 1024);
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fillRect(84, 240, 16, 380);
        ctx.fillRect(410, 700, 14, 250);
        ctx.strokeStyle = 'rgba(210,210,200,0.18)';
        ctx.lineWidth = 1.5;
        for (let i = 0; i < 4; i++) {
            const y = 110 + i * 210;
            ctx.beginPath();
            ctx.moveTo(50, y);
            ctx.lineTo(130, y + 8);
            ctx.lineTo(200, y - 4);
            ctx.stroke();
        }
        ctx.restore();

        const map = this.configureTexture(new THREE.CanvasTexture(canvas), 1, 20, true);
        if (diffuseOnly) return { map };

        const normalMap = this.createNormalMapFromHeight(heightField, w, h, 2.2, 1, 20);
        const roughnessMap = this.createRoughnessMapFromData(roughField, w, h, 1, 20);
        return { map, normalMap, roughnessMap };
    }

    createAsphaltTexture(wetness = 0) {
        return this.createAsphaltPBR(wetness, true).map;
    }

    createGrassPBR(diffuseOnly = false) {
        const scale = this.textureScale || 1;
        const size = 512 * scale;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const img = ctx.createImageData(size, size);
        const pixels = img.data;
        const heightField = diffuseOnly ? null : new Float32Array(size * size);
        const roughField = diffuseOnly ? null : new Uint8Array(size * size);

        for (let y = 0; y < size; y++) {
            const row = y * size;
            for (let x = 0; x < size; x++) {
                let n = Math.imul(x + 29, 374761393) ^ Math.imul(y + 47, 668265263);
                n = Math.imul(n ^ (n >>> 13), 1274126177);
                const fine = ((n ^ (n >>> 16)) & 255) / 255;

                const cx = x >> 3;
                const cy = y >> 3;
                let cn = Math.imul(cx + 13, 1103515245) ^ Math.imul(cy + 7, 12345);
                cn = Math.imul(cn ^ (cn >>> 13), 1597334677);
                const clump = ((cn ^ (cn >>> 16)) & 255) / 255;

                const idx = (row + x) * 4;
                pixels[idx] = (8 + fine * 10 + clump * 6) | 0;
                pixels[idx + 1] = (16 + fine * 16 + clump * 14) | 0;
                pixels[idx + 2] = (7 + fine * 8 + clump * 5) | 0;
                pixels[idx + 3] = 255;

                if (!diffuseOnly) {
                    const i = row + x;
                    heightField[i] = fine * 0.55 + clump * 0.45;
                    roughField[i] = (205 + (1 - clump) * 40) | 0;
                }
            }
        }
        ctx.putImageData(img, 0, 0);

        ctx.save();
        ctx.scale(scale, scale);

        const clumpCount = 1200 * scale;
        for (let i = 0; i < clumpCount; i++) {
            const g = 14 + Math.random() * 24;
            ctx.fillStyle = `rgba(${(g * 0.5) | 0},${g | 0},${(g * 0.42) | 0},${0.22 + Math.random() * 0.42})`;
            const r = 2 + Math.random() * 8;
            ctx.beginPath();
            ctx.arc(Math.random() * 512, Math.random() * 512, r, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.strokeStyle = 'rgba(42,74,34,0.65)';
        ctx.lineWidth = 1.1;
        const bladeCount = 1800 * scale;
        for (let i = 0; i < bladeCount; i++) {
            const x = Math.random() * 512;
            const y = Math.random() * 512;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + (Math.random() - 0.5) * 4.5, y - 3 - Math.random() * 6);
            ctx.stroke();
        }
        ctx.restore();

        const map = this.configureTexture(new THREE.CanvasTexture(canvas), 8, 30, true);
        if (diffuseOnly) return { map };

        const normalMap = this.createNormalMapFromHeight(heightField, size, size, 2.4, 8, 30);
        const roughnessMap = this.createRoughnessMapFromData(roughField, size, size, 8, 30);
        return { map, normalMap, roughnessMap };
    }

    createGrassTexture() {
        return this.createGrassPBR(true).map;
    }

    createRockPBR(diffuseOnly = false) {
        if (!diffuseOnly && this._rockPBR) return this._rockPBR;
        const scale = this.textureScale || 1;
        const size = 512 * scale;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const img = ctx.createImageData(size, size);
        const pixels = img.data;
        const heightField = diffuseOnly ? null : new Float32Array(size * size);
        const roughField = diffuseOnly ? null : new Uint8Array(size * size);

        for (let y = 0; y < size; y++) {
            const row = y * size;
            const ny = (y / size) * Math.PI * 2;
            const strata = Math.sin(ny * 7) * 0.5 + Math.sin(ny * 17 + 1.2) * 0.3;
            for (let x = 0; x < size; x++) {
                const nx = (x / size) * Math.PI * 2;
                let n = Math.imul(x + 41, 374761393) ^ Math.imul(y + 19, 668265263);
                n = Math.imul(n ^ (n >>> 13), 1274126177);
                const fine = ((n ^ (n >>> 16)) & 255) / 255;

                const ledge = Math.sin(ny * 5 + Math.sin(nx * 2) * 0.6) * 0.45 + strata * 0.55;
                const shade = Math.max(22, Math.min(115, 58 + ledge * 22 + (fine - 0.5) * 26));
                const idx = (row + x) * 4;
                pixels[idx] = shade | 0;
                pixels[idx + 1] = (shade * 0.94) | 0;
                pixels[idx + 2] = (shade * 0.88) | 0;
                pixels[idx + 3] = 255;

                if (!diffuseOnly) {
                    const i = row + x;
                    heightField[i] = 0.5 + ledge * 0.35 + (fine - 0.5) * 0.25;
                    roughField[i] = Math.max(160, Math.min(252, (220 - ledge * 20 + fine * 20) | 0));
                }
            }
        }
        ctx.putImageData(img, 0, 0);

        ctx.save();
        ctx.scale(scale, scale);
        ctx.strokeStyle = 'rgba(20,18,16,0.55)';
        ctx.lineWidth = 2;
        for (let i = 0; i < 14; i++) {
            ctx.beginPath();
            let fx = Math.random() * 512;
            let fy = Math.random() * 512;
            ctx.moveTo(fx, fy);
            for (let s = 0; s < 4; s++) {
                fx += 15 + Math.random() * 35;
                fy += (Math.random() - 0.5) * 28;
                ctx.lineTo(fx, fy);
            }
            ctx.stroke();
        }
        ctx.restore();

        const map = this.configureTexture(new THREE.CanvasTexture(canvas), 12, 2, true);
        if (diffuseOnly) return { map };

        const normalMap = this.createNormalMapFromHeight(heightField, size, size, 3.0, 12, 2);
        const roughnessMap = this.createRoughnessMapFromData(roughField, size, size, 12, 2);
        this._rockPBR = { map, normalMap, roughnessMap };
        return this._rockPBR;
    }

    createRockTexture() {
        return this.createRockPBR(true).map;
    }

    createBarkPBR() {
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const img = ctx.createImageData(size, size);
        const pixels = img.data;
        const heightField = new Float32Array(size * size);

        for (let y = 0; y < size; y++) {
            const row = y * size;
            for (let x = 0; x < size; x++) {
                const u = (x / size) * Math.PI * 2;
                const v = (y / size) * Math.PI * 2;
                const ridge = Math.sin(u * 14 + Math.sin(v * 3) * 0.8) * 0.5 + 0.5;
                let n = Math.imul(x + 7, 374761393) ^ Math.imul(y + 13, 668265263);
                n = Math.imul(n ^ (n >>> 13), 1274126177);
                const grain = ((n ^ (n >>> 16)) & 255) / 255;
                const val = 18 + ridge * 24 + grain * 10;
                const idx = (row + x) * 4;
                pixels[idx] = (val * 1.15) | 0;
                pixels[idx + 1] = (val * 0.82) | 0;
                pixels[idx + 2] = (val * 0.62) | 0;
                pixels[idx + 3] = 255;
                heightField[row + x] = ridge * 0.75 + grain * 0.25;
            }
        }
        ctx.putImageData(img, 0, 0);

        const map = this.configureTexture(new THREE.CanvasTexture(canvas), 2, 4, true);
        const normalMap = this.createNormalMapFromHeight(heightField, size, size, 2.8, 2, 4);
        return { map, normalMap };
    }

    createFoliagePBR() {
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#d4dcd4';
        ctx.fillRect(0, 0, size, size);

        for (let i = 0; i < 3600; i++) {
            const x = Math.random() * size;
            const y = Math.random() * size;
            const shade = 165 + ((Math.random() * 85) | 0);
            ctx.strokeStyle = `rgb(${(shade * 0.88) | 0},${shade},${(shade * 0.86) | 0})`;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + (Math.random() - 0.5) * 9, y + 5 + Math.random() * 9);
            ctx.stroke();
        }

        const map = this.configureTexture(new THREE.CanvasTexture(canvas), 2, 2, true);
        return { map };
    }

    createWaterNormalMap() {
        if (this._waterNormalMap) return this._waterNormalMap;
        const size = 256;
        const heightField = new Float32Array(size * size);
        for (let y = 0; y < size; y++) {
            const v = (y / size) * Math.PI * 2;
            for (let x = 0; x < size; x++) {
                const u = (x / size) * Math.PI * 2;
                const w1 = Math.sin(u * 4 + v * 2);
                const w2 = Math.cos(u * 7 - v * 5) * 0.55;
                const w3 = Math.sin(u * 11 + v * 9) * 0.25;
                heightField[y * size + x] = (w1 + w2 + w3) * 0.35 + 0.5;
            }
        }
        this._waterNormalMap = this.createNormalMapFromHeight(heightField, size, size, 1.8, 6, 12);
        return this._waterNormalMap;
    }

    createPuddleAlphaMap() {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const c = size / 2;
        const grad = ctx.createRadialGradient(c, c, size * 0.12, c, c, c * 0.95);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.65, '#dcdcdc');
        grad.addColorStop(0.88, '#555555');
        grad.addColorStop(1, '#000000');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
        return this.configureTexture(new THREE.CanvasTexture(canvas), 1, 1, false);
    }

    createStarTexture() {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const c = size / 2;
        const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
        grad.addColorStop(0, 'rgba(255,255,255,1)');
        grad.addColorStop(0.25, 'rgba(240,248,255,0.85)');
        grad.addColorStop(0.6, 'rgba(180,210,255,0.2)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        this._levelTextures.push(tex);
        return tex;
    }

    // ==================== ROAD SIGNS ====================
    getStopSignTexture() {
        if (this._signTextures.stop) return this._signTextures.stop;
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const c = size / 2;

        ctx.fillStyle = '#c41212';
        ctx.fillRect(0, 0, size, size);

        const drawOctagon = (radius, strokeStyle, lineWidth) => {
            ctx.beginPath();
            for (let i = 0; i < 8; i++) {
                const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
                const px = c + Math.cos(a) * radius;
                const py = c + Math.sin(a) * radius;
                if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.strokeStyle = strokeStyle;
            ctx.lineWidth = lineWidth;
            ctx.stroke();
        };

        drawOctagon(size * 0.45, '#f4f4f0', 18);

        ctx.fillStyle = '#f8f8f5';
        ctx.font = '900 132px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('STOP', c, c + 6);

        ctx.fillStyle = 'rgba(220,220,220,0.65)';
        ctx.beginPath();
        ctx.arc(c, size * 0.16, 6, 0, Math.PI * 2);
        ctx.arc(c, size * 0.84, 6, 0, Math.PI * 2);
        ctx.fill();

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = this.getMaxAnisotropy();
        this._levelTextures.push(tex);
        this._signTextures.stop = tex;
        return tex;
    }

    getNewtCrossingSignTexture() {
        if (this._signTextures.newtCrossing) return this._signTextures.newtCrossing;
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const c = size / 2;

        ctx.fillStyle = '#f4b800';
        ctx.fillRect(0, 0, size, size);

        ctx.strokeStyle = '#141414';
        ctx.lineWidth = 22;
        ctx.strokeRect(24, 24, size - 48, size - 48);

        ctx.save();
        ctx.translate(c, c);
        ctx.rotate(Math.PI / 4);

        ctx.fillStyle = '#141414';
        ctx.beginPath();
        ctx.ellipse(-8, 10, 88, 28, -0.05, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.ellipse(92, 2, 34, 24, -0.1, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(-88, 8);
        ctx.quadraticCurveTo(-155, -24, -185, 18);
        ctx.quadraticCurveTo(-145, 36, -82, 26);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#141414';
        ctx.lineWidth = 14;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const legs = [
            [42, 24, 62, 58, 76, 62],
            [42, -6, 56, -38, 70, -42],
            [-45, 24, -62, 60, -48, 66],
            [-45, -4, -60, -36, -46, -42]
        ];
        for (const [x0, y0, x1, y1, x2, y2] of legs) {
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
        }
        ctx.restore();

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = this.getMaxAnisotropy();
        this._levelTextures.push(tex);
        this._signTextures.newtCrossing = tex;
        return tex;
    }

    getNewtSubSignTexture() {
        if (this._signTextures.newtSub) return this._signTextures.newtSub;
        const w = 512;
        const h = 160;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = '#f4b800';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#141414';
        ctx.lineWidth = 12;
        ctx.strokeRect(10, 10, w - 20, h - 20);

        ctx.fillStyle = '#141414';
        ctx.font = '800 66px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('NEWT XING', w / 2, h / 2 + 4);

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = this.getMaxAnisotropy();
        this._levelTextures.push(tex);
        this._signTextures.newtSub = tex;
        return tex;
    }

    createStopSign(x, z, facingAngle = 0) {
        const group = new THREE.Group();
        const pole = new THREE.Mesh(
            new THREE.CylinderGeometry(0.04, 0.04, 2.2, this.highDetail ? 12 : 8),
            new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.6, roughness: 0.3 })
        );
        pole.position.y = 1.1;
        group.add(pole);

        const stopTex = this.getStopSignTexture();
        const signGeo = new THREE.CircleGeometry(0.36, 8, Math.PI / 8);
        const signMat = new THREE.MeshStandardMaterial({
            map: stopTex,
            emissive: 0x440000,
            emissiveMap: stopTex,
            emissiveIntensity: 0.25,
            roughness: 0.42,
            metalness: 0.12,
            side: THREE.DoubleSide
        });
        const sign = new THREE.Mesh(signGeo, signMat);
        sign.position.y = 2.0;
        group.add(sign);

        const strip = new THREE.Mesh(
            new THREE.CylinderGeometry(0.045, 0.045, 0.05, this.highDetail ? 12 : 8),
            new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.8, roughness: 0.2 })
        );
        strip.position.y = 0.3;
        group.add(strip);

        group.position.set(x, 0, z);
        group.rotation.y = facingAngle;
        this.scene.add(group);
        this.levelObjects.push(group);
    }

    createNewtCrossingSign(x, z, facingAngle = 0) {
        const group = new THREE.Group();
        const pole = new THREE.Mesh(
            new THREE.CylinderGeometry(0.04, 0.04, 2.2, this.highDetail ? 12 : 8),
            new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.6, roughness: 0.3 })
        );
        pole.position.y = 1.1;
        group.add(pole);

        const crossingTex = this.getNewtCrossingSignTexture();
        const sign = new THREE.Mesh(
            new THREE.PlaneGeometry(0.6, 0.6),
            new THREE.MeshStandardMaterial({
                map: crossingTex,
                emissive: 0x554400,
                emissiveMap: crossingTex,
                emissiveIntensity: 0.28,
                roughness: 0.35,
                metalness: 0.1,
                side: THREE.DoubleSide
            })
        );
        sign.position.y = 2.0;
        sign.rotation.z = Math.PI / 4;
        group.add(sign);

        const subTex = this.getNewtSubSignTexture();
        const subSign = new THREE.Mesh(
            new THREE.PlaneGeometry(0.5, 0.16),
            new THREE.MeshStandardMaterial({
                map: subTex,
                emissive: 0x332200,
                emissiveMap: subTex,
                emissiveIntensity: 0.22,
                roughness: 0.38,
                metalness: 0.1,
                side: THREE.DoubleSide
            })
        );
        subSign.position.y = 1.55;
        group.add(subSign);

        const strip = new THREE.Mesh(
            new THREE.CylinderGeometry(0.045, 0.045, 0.05, this.highDetail ? 12 : 8),
            new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.8, roughness: 0.2 })
        );
        strip.position.y = 0.3;
        group.add(strip);

        group.position.set(x, 0, z);
        group.rotation.y = facingAngle;
        this.scene.add(group);
        this.levelObjects.push(group);
    }

    placeRoadSigns() {
        if (!this.roadCurve) return;
        const roadWidth = 12;

        // Track sign groups so they can be merged into a handful of draw calls
        const signStart = this.levelObjects.length;

        // Newt crossing signs along road
        for (let i = 0; i < 6; i++) {
            const t = 0.1 + (i * 0.15);
            if (t > 0.95) break;
            const point = this.roadCurve.getPoint(t);
            const tangent = this.roadCurve.getTangent(t);
            const normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
            const facingAngle = Math.atan2(tangent.x, tangent.z);
            const side = i % 2 === 0 ? -1 : 1;
            const signPos = point.clone().add(normal.clone().multiplyScalar(side * (roadWidth / 2 + 1.5)));
            this.createNewtCrossingSign(signPos.x, signPos.z, facingAngle + (side > 0 ? 0 : Math.PI));
        }

        // Stop signs near road ends
        const sp = this.roadCurve.getPoint(0.03);
        const st = this.roadCurve.getTangent(0.03);
        const sn = new THREE.Vector3(-st.z, 0, st.x).normalize();
        const sa = Math.atan2(st.x, st.z);
        const sp1 = sp.clone().add(sn.clone().multiplyScalar(roadWidth / 2 + 1.5));
        this.createStopSign(sp1.x, sp1.z, sa);

        const ep = this.roadCurve.getPoint(0.97);
        const et = this.roadCurve.getTangent(0.97);
        const en = new THREE.Vector3(-et.z, 0, et.x).normalize();
        const ea = Math.atan2(et.x, et.z);
        const sp2 = ep.clone().add(en.clone().multiplyScalar(-roadWidth / 2 - 1.5));
        this.createStopSign(sp2.x, sp2.z, ea + Math.PI);

        this.mergeStaticObjects(this.levelObjects.splice(signStart));
    }

    // Merge a set of static groups/meshes into one mesh per material, removing
    // ~90 draw calls worth of road signs down to a small handful.
    mergeStaticObjects(objects) {
        const buckets = new Map(); // materialKey -> { material, geometries }
        const originalGeometries = new Set();
        const originalMaterials = new Set();

        objects.forEach(obj => {
            obj.updateMatrixWorld(true);
            obj.traverse(child => {
                if (!child.isMesh) return;
                const mat = child.material;
                const key = [
                    mat.color.getHex(), mat.emissive ? mat.emissive.getHex() : 0,
                    mat.emissiveIntensity || 0, mat.roughness, mat.metalness,
                    mat.side, !!mat.transparent, mat.opacity,
                    mat.map ? mat.map.uuid : '',
                    mat.emissiveMap ? mat.emissiveMap.uuid : '',
                    mat.normalMap ? mat.normalMap.uuid : '',
                    mat.bumpMap ? mat.bumpMap.uuid : '',
                    mat.roughnessMap ? mat.roughnessMap.uuid : ''
                ].join('|');

                originalGeometries.add(child.geometry);
                originalMaterials.add(mat);
                let geo = child.geometry.clone().applyMatrix4(child.matrixWorld);
                if (geo.index) geo = geo.toNonIndexed();
                if (!buckets.has(key)) buckets.set(key, { material: mat, geometries: [] });
                buckets.get(key).geometries.push(geo);
            });
            this.scene.remove(obj);
        });

        originalGeometries.forEach(g => g.dispose());

        const usedMaterials = new Set();
        buckets.forEach(({ material, geometries }) => {
            const merged = mergeGeometries(geometries, false);
            geometries.forEach(g => g.dispose());
            if (!merged) return;
            usedMaterials.add(material);
            const mesh = new THREE.Mesh(merged, material);
            this.scene.add(mesh);
            this.levelObjects.push(mesh);
        });

        // Dispose duplicate material instances not used by merged meshes
        originalMaterials.forEach(m => {
            if (!usedMaterials.has(m)) m.dispose();
        });
    }
    
    // ==================== SHARED ROAD CREATION ====================
    createRoad(wetness = 0) {
        const roadWidth = 12;
        this.createAlmaBridgeRoadCurve();
        this.precomputeRoadData();

        const roadGeometry = this.createRibbonGeometry(this.roadCurve, roadWidth, this.highDetail ? 400 : 250);
        const asphaltPBR = this.createAsphaltPBR(wetness);
        const usePhysical = this.highDetail || wetness > 0;
        const roadOptions = {
            map: asphaltPBR.map,
            normalMap: asphaltPBR.normalMap,
            normalScale: new THREE.Vector2(0.7, 0.7),
            roughnessMap: asphaltPBR.roughnessMap,
            roughness: wetness > 0 ? 0.25 : 0.72,
            metalness: wetness > 0 ? 0.28 : 0.06,
            side: THREE.DoubleSide
        };
        if (usePhysical) {
            roadOptions.clearcoat = wetness > 0 ? 0.9 : 0.1;
            roadOptions.clearcoatRoughness = wetness > 0 ? 0.14 : 0.55;
            roadOptions.reflectivity = wetness > 0 ? 0.8 : 0.5;
        }
        const roadMaterial = usePhysical
            ? new THREE.MeshPhysicalMaterial(roadOptions)
            : new THREE.MeshStandardMaterial(roadOptions);

        const road = new THREE.Mesh(roadGeometry, roadMaterial);
        road.position.y = 0.01;
        road.receiveShadow = this.highDetail;
        this.scene.add(road);
        this.levelObjects.push(road);

        this.createRoadReflectors(roadWidth);
        this.createDelineatorPosts(roadWidth);
        this.createRoadsideDecals();

        const roadLength = 300;
        this.roadBounds = {
            minX: -40,
            maxX: 35,
            minZ: -roadLength / 2 + 10,
            maxZ: roadLength / 2 - 10
        };
        this.dangerZones = { bear: -12, mountainLion: 14 };
    }

    // A few shared, low-poly roadside props provide scale and navigation cues.
    // Instancing keeps this to two draw calls and they are reused every level.
    createRoadsideDecals() {
        const count = this.getScaledCount(10);
        const geo = new THREE.BoxGeometry(0.08, 0.7, 0.35);
        const mat = new THREE.MeshStandardMaterial({
            color: 0xd85b27,
            emissive: 0x481508,
            emissiveIntensity: 0.45,
            roughness: 0.75
        });
        const mesh = new THREE.InstancedMesh(geo, mat, count);
        const matrix = new THREE.Matrix4();
        const pos = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        const scale = new THREE.Vector3(1, 1, 1);
        for (let i = 0; i < count; i++) {
            const data = this.getRoadDataAtT(0.05 + (i / count) * 0.9);
            pos.copy(data.point).addScaledVector(data.normal, 7.2 + (i % 2) * 0.6);
            pos.y = 0.35;
            quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(data.tangent.x, data.tangent.z));
            matrix.compose(pos, quat, scale);
            mesh.setMatrixAt(i, matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
        this.scene.add(mesh);
        this.levelObjects.push(mesh);
    }

    // Raised pavement markers ("Botts' dots") along both edge lines — they catch
    // the flashlight/headlights and make the night road readable. One instanced
    // mesh for the whole road => a single draw call.
    createRoadReflectors(roadWidth) {
        const spacing = 0.025; // ~7.5m along the curve
        const count = Math.floor(1 / spacing) * 2;
        const geo = new THREE.BoxGeometry(0.1, 0.025, 0.1);
        const mat = new THREE.MeshStandardMaterial({
            color: 0xbbbbbb,
            roughness: 0.15,
            metalness: 0.9,
            emissive: 0x2a2a22,
            emissiveIntensity: 0.6
        });
        const mesh = new THREE.InstancedMesh(geo, mat, count);
        mesh.receiveShadow = false;

        const matrix = this._scratchMatrix;
        const quat = this._scratchQuat.identity();
        const scale = this._scratchScale.set(1, 1, 1);
        const pos = this._scratchPos;

        let idx = 0;
        for (let side = -1; side <= 1 && idx < count; side += 2) {
            for (let i = 0; i < count / 2 && idx < count; i++) {
                const t = i * spacing;
                if (t > 1) break;
                const data = this.getRoadDataAtT(t);
                pos.copy(data.point).addScaledVector(data.normal, side * (roadWidth / 2 - 0.9));
                pos.y = 0.02;
                matrix.compose(pos, quat, scale);
                mesh.setMatrixAt(idx++, matrix);
            }
        }
        mesh.count = idx;
        mesh.instanceMatrix.needsUpdate = true;
        this.scene.add(mesh);
        this.levelObjects.push(mesh);
    }

    // White delineator posts with amber reflectors along the road edge — a
    // classic mountain-road cue, and a strong depth cue at night.
    createDelineatorPosts(roadWidth) {
        const spacing = 0.04; // ~12m
        const count = Math.floor(1 / spacing);

        const postGeo = new THREE.BoxGeometry(0.09, 1.0, 0.09);
        postGeo.translate(0, 0.5, 0);
        const postMat = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.6, metalness: 0.2 });
        const posts = new THREE.InstancedMesh(postGeo, postMat, count);

        const capGeo = new THREE.BoxGeometry(0.11, 0.14, 0.04);
        capGeo.translate(0, 0.88, 0);
        const capMat = new THREE.MeshStandardMaterial({
            color: 0xcc8833,
            emissive: 0xcc7722,
            emissiveIntensity: 0.55,
            roughness: 0.2,
            metalness: 0.6
        });
        const caps = new THREE.InstancedMesh(capGeo, capMat, count);

        const matrix = this._scratchMatrix;
        const quat = this._scratchQuat;
        const euler = this._scratchEuler;
        const scale = this._scratchScale.set(1, 1, 1);
        const pos = this._scratchPos;

        let idx = 0;
        for (let i = 0; i < count; i++) {
            const t = 0.02 + i * spacing;
            if (t > 0.98) break;
            const data = this.getRoadDataAtT(t);
            pos.copy(data.point).addScaledVector(data.normal, roadWidth / 2 + 1.2);
            pos.y = 0;
            euler.set(0, Math.atan2(data.tangent.x, data.tangent.z), 0);
            quat.setFromEuler(euler);
            matrix.compose(pos, quat, scale);
            posts.setMatrixAt(idx, matrix);
            caps.setMatrixAt(idx, matrix);
            idx++;
        }
        posts.count = idx;
        caps.count = idx;
        posts.instanceMatrix.needsUpdate = true;
        caps.instanceMatrix.needsUpdate = true;
        this.scene.add(posts, caps);
        this.levelObjects.push(posts, caps);
    }

    // O(1) lookup by curve parameter using the precomputed road table.
    getRoadDataAtT(t) {
        const data = this.precomputedRoadData;
        if (!data || data.length === 0) {
            return this.getRoadDataAtZ(0);
        }
        const idx = Math.max(0, Math.min(data.length - 1, Math.round(t * (data.length - 1))));
        return data[idx];
    }
    
    // ==================== SHARED ENVIRONMENT ====================
    createGrass(color = 0x0a1a0a) {
        const grassGeo = new THREE.PlaneGeometry(80, 300);
        const grassPBR = this.createGrassPBR();
        const grassMat = new THREE.MeshStandardMaterial({
            map: grassPBR.map,
            normalMap: grassPBR.normalMap,
            normalScale: new THREE.Vector2(0.6, 0.6),
            roughnessMap: grassPBR.roughnessMap,
            color: color,
            roughness: 0.98
        });

        const leftGrass = new THREE.Mesh(grassGeo, grassMat);
        leftGrass.rotation.x = -Math.PI / 2;
        leftGrass.position.set(-45, -0.01, 0);
        leftGrass.receiveShadow = this.highDetail;
        this.scene.add(leftGrass);
        this.levelObjects.push(leftGrass);

        const rightGrass = new THREE.Mesh(grassGeo, grassMat);
        rightGrass.rotation.x = -Math.PI / 2;
        rightGrass.position.set(45, -0.01, 0);
        rightGrass.receiveShadow = this.highDetail;
        this.scene.add(rightGrass);
        this.levelObjects.push(rightGrass);
    }

    createEnvironmentLayers() {
        const rockCount = this.getScaledCount(22);
        const rockGeo = new THREE.DodecahedronGeometry(1, this.highDetail ? 2 : 0);
        const rockPBR = this.createRockPBR();
        const rockMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: rockPBR.map,
            normalMap: rockPBR.normalMap,
            normalScale: new THREE.Vector2(0.8, 0.8),
            roughness: 0.92,
            metalness: 0.04
        });
        const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
        rocks.castShadow = this.highDetail;
        rocks.receiveShadow = this.highDetail;

        const matrix = this._scratchMatrix;
        const quat = this._scratchQuat;
        const euler = this._scratchEuler;
        const pos = this._scratchPos;
        const scale = this._scratchScale;
        const color = new THREE.Color();

        for (let i = 0; i < rockCount; i++) {
            const data = this.getRoadDataAtT((i + 0.5) / rockCount);
            pos.copy(data.point).addScaledVector(data.normal, 10 + Math.random() * 8);
            pos.y = 0.25 + Math.random() * 0.35;
            euler.set(Math.random() * 0.35, Math.random() * Math.PI, Math.random() * 0.25);
            quat.setFromEuler(euler);
            scale.set(0.7 + Math.random() * 1.4, 0.45 + Math.random() * 0.8, 0.8 + Math.random() * 1.8);
            matrix.compose(pos, quat, scale);
            rocks.setMatrixAt(i, matrix);
            const shade = 0.045 + Math.random() * 0.035;
            color.setRGB(shade, shade * 0.95, shade * 0.9);
            rocks.setColorAt(i, color);
        }
        rocks.instanceMatrix.needsUpdate = true;
        if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;

        const ridgeCount = this.getScaledCount(12);
        const ridgeGeo = new THREE.ConeGeometry(1, 1, this.highDetail ? 8 : 6);
        const ridgeMat = new THREE.MeshStandardMaterial({
            color: this.currentLevel === 2 ? 0x100912 : 0x05080c,
            roughness: 1,
            flatShading: true
        });
        const ridges = new THREE.InstancedMesh(ridgeGeo, ridgeMat, ridgeCount);
        for (let i = 0; i < ridgeCount; i++) {
            const data = this.getRoadDataAtT((i + 0.5) / ridgeCount);
            pos.copy(data.point).addScaledVector(data.normal, 50 + Math.random() * 35);
            const height = 14 + Math.random() * 18;
            pos.y = -10 + height * 0.5;
            quat.identity();
            scale.set(8 + Math.random() * 10, height, 8 + Math.random() * 9);
            matrix.compose(pos, quat, scale);
            ridges.setMatrixAt(i, matrix);
        }
        ridges.instanceMatrix.needsUpdate = true;

        // A second, very distant tree-line silhouette makes the road feel less
        // like a corridor. Flat cones are enough at this distance.
        const silhouetteCount = this.getScaledCount(18);
        const silhouetteGeo = new THREE.ConeGeometry(1, 1, this.highDetail ? 7 : 5);
        const silhouetteMat = new THREE.MeshBasicMaterial({
            color: this.currentLevel === 2 ? 0x1b1020 : 0x080d16,
            fog: true
        });
        const silhouettes = new THREE.InstancedMesh(silhouetteGeo, silhouetteMat, silhouetteCount);
        for (let i = 0; i < silhouetteCount; i++) {
            const data = this.getRoadDataAtT((i + 0.5) / silhouetteCount);
            pos.copy(data.point).addScaledVector(data.normal, 72 + (i % 3) * 8);
            const height = 10 + (i % 5) * 2.5;
            pos.y = height * 0.5 - 3;
            scale.set(7 + (i % 4), height, 7 + (i % 3));
            matrix.compose(pos, quat.identity(), scale);
            silhouettes.setMatrixAt(i, matrix);
        }
        silhouettes.instanceMatrix.needsUpdate = true;

        this.scene.add(rocks, ridges, silhouettes);
        this.levelObjects.push(rocks, ridges, silhouettes);
    }

    createTrees(count, side) {
        count = this.getScaledCount(count);
        const trunkGeo = new THREE.CylinderGeometry(0.28, 0.52, 1, this.highDetail ? 12 : 6);
        const barkPBR = this.highDetail ? this.createBarkPBR() : null;
        const trunkMat = new THREE.MeshStandardMaterial({
            color: barkPBR ? 0x6b5848 : 0x1a1510,
            map: barkPBR ? barkPBR.map : null,
            normalMap: barkPBR ? barkPBR.normalMap : null,
            normalScale: new THREE.Vector2(0.9, 0.9),
            roughness: 0.96
        });
        const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
        trunkMesh.castShadow = this.highDetail;
        trunkMesh.receiveShadow = this.highDetail;

        const foliageGeo = new THREE.ConeGeometry(1, 1, this.highDetail ? 14 : 8);
        const foliagePBR = this.highDetail ? this.createFoliagePBR() : null;
        const foliageMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: foliagePBR ? foliagePBR.map : null,
            roughness: 0.94
        });
        const foliageMesh = new THREE.InstancedMesh(foliageGeo, foliageMat, count);
        foliageMesh.castShadow = this.highDetail;
        foliageMesh.receiveShadow = this.highDetail;
        const foliageMidMesh = this.highDetail ? new THREE.InstancedMesh(foliageGeo, foliageMat, count) : null;
        if (foliageMidMesh) {
            foliageMidMesh.castShadow = true;
            foliageMidMesh.receiveShadow = true;
        }
        const foliageTopMesh = new THREE.InstancedMesh(foliageGeo, foliageMat, count);
        foliageTopMesh.castShadow = this.highDetail;
        foliageTopMesh.receiveShadow = this.highDetail;

        const matrix = new THREE.Matrix4();
        const position = new THREE.Vector3();
        const quaternion = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        const color = new THREE.Color();

        for (let i = 0; i < count; i++) {
            const x = side * (20 + Math.random() * 35);
            const z = (Math.random() - 0.5) * 280;
            const height = 5 + Math.random() * 10;
            const trunkH = height * 0.4;
            const radius = 2 + Math.random() * 3;

            position.set(x, trunkH / 2, z);
            quaternion.identity();
            scale.set(1, trunkH, 1);
            matrix.compose(position, quaternion, scale);
            trunkMesh.setMatrixAt(i, matrix);

            position.set(x, trunkH + height * 0.25, z);
            scale.set(radius, height * 0.5, radius);
            matrix.compose(position, quaternion, scale);
            foliageMesh.setMatrixAt(i, matrix);

            if (foliageMidMesh) {
                position.set(x, trunkH + height * 0.46, z);
                scale.set(radius * 0.8, height * 0.45, radius * 0.8);
                matrix.compose(position, quaternion, scale);
                foliageMidMesh.setMatrixAt(i, matrix);
            }

            position.set(x, trunkH + height * 0.66, z);
            scale.set(radius * 0.58, height * 0.42, radius * 0.58);
            matrix.compose(position, quaternion, scale);
            foliageTopMesh.setMatrixAt(i, matrix);

            const g = 0.55 + Math.random() * 0.7;
            color.setRGB(0.04 * g, 0.10 * g, 0.045 * g);
            foliageMesh.setColorAt(i, color);
            if (foliageMidMesh) {
                color.multiplyScalar(1.08);
                foliageMidMesh.setColorAt(i, color);
            }
            color.multiplyScalar(1.12);
            foliageTopMesh.setColorAt(i, color);
        }
        trunkMesh.instanceMatrix.needsUpdate = true;
        foliageMesh.instanceMatrix.needsUpdate = true;
        foliageTopMesh.instanceMatrix.needsUpdate = true;
        if (foliageMesh.instanceColor) foliageMesh.instanceColor.needsUpdate = true;
        if (foliageTopMesh.instanceColor) foliageTopMesh.instanceColor.needsUpdate = true;
        if (foliageMidMesh) {
            foliageMidMesh.instanceMatrix.needsUpdate = true;
            if (foliageMidMesh.instanceColor) foliageMidMesh.instanceColor.needsUpdate = true;
            this.scene.add(trunkMesh, foliageMesh, foliageMidMesh, foliageTopMesh);
            this.levelObjects.push(trunkMesh, foliageMesh, foliageMidMesh, foliageTopMesh);
        } else {
            this.scene.add(trunkMesh, foliageMesh, foliageTopMesh);
            this.levelObjects.push(trunkMesh, foliageMesh, foliageTopMesh);
        }
    }

    // All ferns rendered as ONE instanced mesh (was ~200 separate meshes).
    createUnderbrush(count = 60) {
        count = this.getScaledCount(count);
        const frondsPerFern = 4;
        const total = count * frondsPerFern;

        const frondGeo = new THREE.ConeGeometry(0.3, 1.2, this.highDetail ? 6 : 4);
        frondGeo.translate(0, 0.5, 0); // pivot at frond base
        const frondMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
        const mesh = new THREE.InstancedMesh(frondGeo, frondMat, total);
        mesh.castShadow = this.highDetail;

        const matrix = new THREE.Matrix4();
        const position = new THREE.Vector3();
        const quaternion = new THREE.Quaternion();
        const euler = new THREE.Euler();
        const scale = new THREE.Vector3();
        const color = new THREE.Color();

        let idx = 0;
        for (let i = 0; i < count; i++) {
            const x = -(15 + Math.random() * 30);
            const z = (Math.random() - 0.5) * 260;
            const fernScale = 0.5 + Math.random() * 0.3;
            const g = 0.8 + Math.random() * 0.5;

            for (let f = 0; f < frondsPerFern; f++) {
                position.set(x, 0, z);
                euler.set(-0.35 - Math.random() * 0.35, (f / frondsPerFern) * Math.PI * 2 + Math.random() * 0.4, 0, 'YXZ');
                quaternion.setFromEuler(euler);
                scale.setScalar(fernScale);
                matrix.compose(position, quaternion, scale);
                mesh.setMatrixAt(idx, matrix);
                color.setRGB(0.10 * g, 0.23 * g, 0.10 * g);
                mesh.setColorAt(idx, color);
                idx++;
            }
        }
        mesh.count = idx;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        this.scene.add(mesh);
        this.levelObjects.push(mesh);
    }

    // Moths rendered as 3 instanced meshes total (bodies + 2 wings) instead of
    // ~45 individual meshes; wings still flap by updating instance matrices.
    createMoths(count = 15) {
        count = this.getScaledCount(count);

        const bodyGeo = new THREE.CapsuleGeometry(0.02, 0.04, 4, 6);
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x8a7a6a, roughness: 0.8 });
        this.mothBodies = new THREE.InstancedMesh(bodyGeo, bodyMat, count);

        const wingGeo = new THREE.PlaneGeometry(0.06, 0.04);
        const wingMat = new THREE.MeshStandardMaterial({ color: 0x9a8a7a, transparent: true, opacity: 0.7, side: THREE.DoubleSide });
        this.mothLeftWings = new THREE.InstancedMesh(wingGeo, wingMat, count);
        this.mothRightWings = new THREE.InstancedMesh(wingGeo, wingMat.clone(), count);

        // Moths flutter constantly; skip frustum culling on the small instanced sets
        this.mothBodies.frustumCulled = false;
        this.mothLeftWings.frustumCulled = false;
        this.mothRightWings.frustumCulled = false;

        this.scene.add(this.mothBodies, this.mothLeftWings, this.mothRightWings);
        this.levelObjects.push(this.mothBodies, this.mothLeftWings, this.mothRightWings);

        for (let i = 0; i < count; i++) {
            const x = (Math.random() - 0.5) * 20;
            const y = 1.5 + Math.random() * 2;
            const z = (Math.random() - 0.5) * 260;
            this.moths.push({
                index: i,
                basePos: new THREE.Vector3(x, y, z),
                phase: Math.random() * Math.PI * 2,
                speed: 2 + Math.random() * 3,
                radius: 0.3 + Math.random() * 0.5
            });
        }
        this.updateMoths(0);
    }

    createWesternToads(count = 8) {
        count = this.getScaledCount(count);
        for (let i = 0; i < count; i++) {
            const toadGroup = new THREE.Group();

            const bodyMat = new THREE.MeshStandardMaterial({ color: 0x4a5d32, roughness: 0.75, metalness: 0.05 });
            const body = new THREE.Mesh(
                new THREE.SphereGeometry(0.1, this.highDetail ? 16 : 8, this.highDetail ? 12 : 8),
                bodyMat
            );
            body.scale.set(1.2, 0.8, 1.4);
            body.position.y = 0.07;
            body.castShadow = this.highDetail;
            toadGroup.add(body);

            const head = new THREE.Mesh(
                new THREE.SphereGeometry(0.07, this.highDetail ? 16 : 8, this.highDetail ? 12 : 8),
                bodyMat
            );
            head.scale.set(1.0, 0.7, 0.9);
            head.position.set(0, 0.08, 0.1);
            head.castShadow = this.highDetail;
            toadGroup.add(head);

            const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.2 });
            [-0.04, 0.04].forEach(xOff => {
                const eye = new THREE.Mesh(new THREE.SphereGeometry(0.02, this.highDetail ? 12 : 6, this.highDetail ? 10 : 6), eyeMat);
                eye.position.set(xOff, 0.12, 0.14);
                toadGroup.add(eye);
            });

            // Yellow/cream stripe along the back characteristic of Western Toads
            const stripeMat = new THREE.MeshStandardMaterial({ color: 0xc8bc7d, roughness: 0.7 });
            const stripe = new THREE.Mesh(
                new THREE.BoxGeometry(0.015, 0.02, 0.22),
                stripeMat
            );
            stripe.position.set(0, 0.12, -0.01);
            toadGroup.add(stripe);

            const side = Math.random() > 0.5 ? -1 : 1;
            const startX = side * (7 + Math.random() * 3);
            const startZ = (Math.random() - 0.5) * 240;
            const direction = Math.random() * Math.PI * 2;

            toadGroup.position.set(startX, 0, startZ);
            toadGroup.rotation.y = direction;
            this.scene.add(toadGroup);
            this.levelObjects.push(toadGroup);

            this.westernToads.push({
                group: toadGroup,
                speed: 0.3 + Math.random() * 0.4,
                hopFreq: 2 + Math.random() * 2,
                direction: direction,
                phase: Math.random() * Math.PI * 2,
                minZ: -120,
                maxZ: 120
            });
        }
    }

    createSkyGradientTexture(levelNum) {
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const grad = ctx.createLinearGradient(0, 0, 0, size);
        if (levelNum === 2) {
            grad.addColorStop(0, '#070410');
            grad.addColorStop(0.42, '#1d1233');
            grad.addColorStop(0.55, '#592344');
            grad.addColorStop(0.68, '#9e3a2c');
            grad.addColorStop(0.85, '#190b18');
            grad.addColorStop(1, '#09050c');
        } else if (levelNum === 3) {
            grad.addColorStop(0, '#03040a');
            grad.addColorStop(0.48, '#0b1220');
            grad.addColorStop(0.65, '#152034');
            grad.addColorStop(1, '#05070c');
        } else {
            grad.addColorStop(0, '#040510');
            grad.addColorStop(0.45, '#0b1026');
            grad.addColorStop(0.65, '#141d3c');
            grad.addColorStop(1, '#060812');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        if (levelNum === 1) {
            const mx = size * 0.65;
            const my = size * 0.24;
            const moonGlow = ctx.createRadialGradient(mx, my, 4, mx, my, 70);
            moonGlow.addColorStop(0, 'rgba(235,244,255,0.95)');
            moonGlow.addColorStop(0.18, 'rgba(180,205,255,0.45)');
            moonGlow.addColorStop(1, 'rgba(20,30,60,0)');
            ctx.fillStyle = moonGlow;
            ctx.fillRect(mx - 70, my - 70, 140, 140);
        } else if (levelNum === 3) {
            for (let i = 0; i < 40; i++) {
                const cx = Math.random() * size;
                const cy = size * (0.2 + Math.random() * 0.35);
                const r = 30 + Math.random() * 60;
                const cGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
                cGrad.addColorStop(0, 'rgba(24,36,56,0.4)');
                cGrad.addColorStop(1, 'rgba(8,12,20,0)');
                ctx.fillStyle = cGrad;
                ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
            }
        }

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        this._levelTextures.push(tex);
        return tex;
    }

    createNightSkyDome(levelNum) {
        const skyTex = this.createSkyGradientTexture(levelNum);
        const dome = new THREE.Mesh(
            new THREE.SphereGeometry(280, 32, 20),
            new THREE.MeshBasicMaterial({
                map: skyTex,
                side: THREE.BackSide,
                depthWrite: false,
                fog: false
            })
        );
        dome.userData.isSkyDome = true;
        this.scene.add(dome);
        this.levelObjects.push(dome);
        return dome;
    }

    createEnvironmentMap(levelNum) {
        if (!this.renderer || typeof this.renderer.getContext !== 'function' || !this.renderer.getContext()) {
            return null;
        }
        if (this._envRenderTarget) {
            this._envRenderTarget.dispose();
            this._envRenderTarget = null;
        }
        if (!this._pmremGenerator) {
            this._pmremGenerator = new THREE.PMREMGenerator(this.renderer);
        }

        const w = 128;
        const h = 64;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        if (levelNum === 2) {
            grad.addColorStop(0, '#100a24');
            grad.addColorStop(0.45, '#592344');
            grad.addColorStop(0.55, '#c25438');
            grad.addColorStop(0.65, '#1a0e18');
            grad.addColorStop(1, '#080808');
        } else if (levelNum === 3) {
            grad.addColorStop(0, '#0c1626');
            grad.addColorStop(0.5, '#20324d');
            grad.addColorStop(0.6, '#0d141f');
            grad.addColorStop(1, '#05070a');
        } else {
            grad.addColorStop(0, '#0c1430');
            grad.addColorStop(0.48, '#22335c');
            grad.addColorStop(0.58, '#0b101d');
            grad.addColorStop(1, '#05070a');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        const discX = levelNum === 2 ? w * 0.25 : w * 0.65;
        const discY = levelNum === 2 ? h * 0.48 : h * 0.25;
        const discR = levelNum === 2 ? 24 : 16;
        const discGrad = ctx.createRadialGradient(discX, discY, 1, discX, discY, discR);
        discGrad.addColorStop(0, levelNum === 2 ? '#ffae7a' : (levelNum === 3 ? '#90a8cc' : '#e4eeff'));
        discGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = discGrad;
        ctx.fillRect(discX - discR, discY - discR, discR * 2, discR * 2);

        const eqTex = new THREE.CanvasTexture(canvas);
        eqTex.mapping = THREE.EquirectangularReflectionMapping;
        eqTex.colorSpace = THREE.SRGBColorSpace;

        this._envRenderTarget = this._pmremGenerator.fromEquirectangular(eqTex);
        eqTex.dispose();

        this.scene.environment = this._envRenderTarget.texture;
        this.scene.environmentIntensity = levelNum === 2 ? 0.65 : (levelNum === 3 ? 0.5 : 0.45);
        return this._envRenderTarget.texture;
    }

    // ==================== LEVEL 1: CLEAR NIGHT ====================
    createLevel1() {
        this.scene.background = new THREE.Color(0x070714);
        this.scene.fog = new THREE.FogExp2(0x070714, this.highDetail ? 0.008 : 0.012);

        this.createEnvironmentMap(1);
        this.createNightSkyDome(1);
        this.createRoad(0);
        this.createGrass(0x0a1a0a);
        this.createEnvironmentLayers();
        this.createTrees(100, -1);
        this.createUnderbrush(50);
        this.createWesternToads(6);
        this.createMoths(15);
        this.placeRoadSigns();
        this.createStars();
        this.createMoonlight(0.3);

        const ambient = new THREE.AmbientLight(0x1a1a2e, 0.45);
        this.scene.add(ambient);
        this.levelObjects.push(ambient);

        const hemi = new THREE.HemisphereLight(0x25304d, 0x0c100c, 0.4);
        this.scene.add(hemi);
        this.levelObjects.push(hemi);
    }

    createStars(count = 800, opacity = 0.85, size = 1.15) {
        const starCount = this.getScaledCount(count);
        const starGeo = new THREE.BufferGeometry();
        const positions = new Float32Array(starCount * 3);
        const colors = new Float32Array(starCount * 3);
        const palette = [
            [0.85, 0.92, 1.0],
            [1.0, 1.0, 1.0],
            [1.0, 0.93, 0.78]
        ];
        for (let i = 0; i < starCount; i++) {
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.random() * Math.PI * 0.4;
            const r = 200 + Math.random() * 65;
            positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
            positions[i * 3 + 1] = r * Math.cos(phi);
            positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
            const tint = palette[i % palette.length];
            const b = 0.65 + Math.random() * 0.35;
            colors[i * 3] = tint[0] * b;
            colors[i * 3 + 1] = tint[1] * b;
            colors[i * 3 + 2] = tint[2] * b;
        }
        starGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        starGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
            map: this.createStarTexture(),
            vertexColors: true,
            size,
            transparent: true,
            opacity,
            alphaTest: 0.01,
            depthWrite: false,
            blending: THREE.AdditiveBlending
        }));
        this.scene.add(stars);
        this.levelObjects.push(stars);
    }
    
    // ==================== LEVEL 2: JUST AFTER SUNSET ====================
    createLevel2() {
        this.scene.background = new THREE.Color(0x0d0714);
        this.scene.fog = new THREE.FogExp2(0x160b1b, this.highDetail ? 0.012 : 0.017);

        this.createEnvironmentMap(2);
        this.createNightSkyDome(2);
        this.createRoad(0);
        this.createGrass(0x0d1a0d);
        this.createEnvironmentLayers();
        this.createTrees(120, -1);
        this.createUnderbrush(60);
        this.createWesternToads(10);
        this.createMoths(25);
        this.placeRoadSigns();
        this.createDuskSky();
        this.createMoonlight(0.15);

        const ambient = new THREE.AmbientLight(0x1a1020, 0.35);
        this.scene.add(ambient);
        this.levelObjects.push(ambient);

        const hemi = new THREE.HemisphereLight(0x33203a, 0x0d0f0c, 0.35);
        this.scene.add(hemi);
        this.levelObjects.push(hemi);

        const horizonLight = new THREE.DirectionalLight(0xff6633, 0.35);
        horizonLight.position.set(-50, 5, 0);
        this.scene.add(horizonLight);
        this.levelObjects.push(horizonLight);
    }

    createDuskSky() {
        const canvas = document.createElement('canvas');
        canvas.width = 4;
        canvas.height = 512;
        const ctx = canvas.getContext('2d');
        const grad = ctx.createLinearGradient(0, 512, 0, 0);
        grad.addColorStop(0, '#3a1622');
        grad.addColorStop(0.25, '#66284a');
        grad.addColorStop(0.55, '#2a1a3e');
        grad.addColorStop(1, '#0a0612');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 4, 512);
        const skyTex = new THREE.CanvasTexture(canvas);
        skyTex.colorSpace = THREE.SRGBColorSpace;
        this._levelTextures.push(skyTex);

        const horizon = new THREE.Mesh(
            new THREE.PlaneGeometry(400, 60),
            new THREE.MeshBasicMaterial({ map: skyTex, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false, fog: false })
        );
        horizon.position.set(-120, 15, 0);
        horizon.rotation.y = Math.PI / 2;
        this.scene.add(horizon);
        this.levelObjects.push(horizon);

        this.createStars(300, 0.45, 0.9);
    }
    
    // ==================== LEVEL 3: RAIN & WIND STORM ====================
    createLevel3() {
        this.scene.background = new THREE.Color(0x040409);
        this.scene.fog = new THREE.FogExp2(0x080b12, this.highDetail ? 0.025 : 0.035);

        this.createEnvironmentMap(3);
        this.createNightSkyDome(3);
        this.createRoad(1);
        this.createGrass(0x0d260d);
        this.createEnvironmentLayers();
        this.createTrees(180, -1);
        this.createUnderbrush(40);
        this.placeRoadSigns();
        this.createPuddles();
        this.createRain();
        this.createMoonlight(0.12);

        const ambient = new THREE.AmbientLight(0x111122, 0.3);
        this.scene.add(ambient);
        this.levelObjects.push(ambient);

        const hemi = new THREE.HemisphereLight(0x1d2740, 0x0a0d0a, 0.3);
        this.scene.add(hemi);
        this.levelObjects.push(hemi);
        this.windStrength = 1.0;
    }
    
    createPuddles() {
        const puddleCount = this.getScaledCount(32);
        const geo = new THREE.CircleGeometry(1, 32);
        geo.rotateX(-Math.PI / 2);
        const mat = new THREE.MeshPhysicalMaterial({
            color: 0x151b2a,
            normalMap: this.createWaterNormalMap(),
            normalScale: new THREE.Vector2(0.35, 0.35),
            alphaMap: this.createPuddleAlphaMap(),
            roughness: 0.06,
            metalness: 0.35,
            clearcoat: 1,
            clearcoatRoughness: 0.06,
            reflectivity: 0.92,
            transparent: true,
            opacity: 0.78
        });
        const mesh = new THREE.InstancedMesh(geo, mat, puddleCount);

        const matrix = new THREE.Matrix4();
        const pos = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        const scale = new THREE.Vector3();

        for (let i = 0; i < puddleCount; i++) {
            pos.set((Math.random() - 0.5) * 12, 0.02, (Math.random() - 0.5) * 280);
            scale.set((0.5 + Math.random()) * (0.5 + Math.random() * 1), 1, (0.5 + Math.random()) * (0.6 + Math.random() * 0.4));
            matrix.compose(pos, quat, scale);
            mesh.setMatrixAt(i, matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
        this.scene.add(mesh);
        this.levelObjects.push(mesh);
    }

    createRain() {
        const rainCount = this.getScaledCount(8000);
        this.rainGeometry = new THREE.BufferGeometry();
        const positions = new Float32Array(rainCount * 6);
        this.rainVelocities = new Float32Array(rainCount);
        for (let i = 0; i < rainCount; i++) {
            const offset = i * 6;
            const x = (Math.random() - 0.5) * 120;
            const y = Math.random() * 50;
            const z = (Math.random() - 0.5) * 120;
            positions[offset] = x;
            positions[offset + 1] = y;
            positions[offset + 2] = z;
            positions[offset + 3] = x - 0.12;
            positions[offset + 4] = y + 0.75;
            positions[offset + 5] = z;
            this.rainVelocities[i] = 0.5 + Math.random() * 0.5;
        }
        this.rainGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        this.rain = new THREE.LineSegments(this.rainGeometry, new THREE.LineBasicMaterial({
            color: 0x94a9bd, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending,
            depthWrite: false
        }));
        this.rain.frustumCulled = false;
        this.scene.add(this.rain);
        this.applyRainQuality();
    }

    createMoonlight(intensity = 0.12) {
        const moonlight = new THREE.DirectionalLight(0x6677bb, intensity);
        moonlight.position.set(20, 50, 10);
        // No shadow casting here: at night the flashlight is the only shadow source
        // that is perceptible, and skipping this pass removes a full scene render.
        moonlight.castShadow = false;
        this.scene.add(moonlight);
        this.levelObjects.push(moonlight);
    }
    
    // ==================== UPDATE METHODS ====================
    updateRain(deltaTime, cameraPosition) {
        if (!this.rain || !this.rainGeometry || this.currentLevel !== 3) return;

        const positions = this.rainGeometry.attributes.position.array;
        const count = this.rainVelocities.length;

        this.windTime += deltaTime;
        const windGust = Math.sin(this.windTime * 0.5) * 0.5 + 0.5;
        const windX = (2 + windGust * 4) * this.windStrength;
        const windZ = Math.sin(this.windTime * 0.3) * 1.5 * this.windStrength;

        // Sliced updates: each frame advances 1/interval of the particles by
        // interval * dt, keeping perceived speed identical while spreading cost.
        const interval = this.rainUpdateInterval || 1;
        this.rainFrameCounter = (this.rainFrameCounter + 1) % interval;
        const sliceSize = Math.ceil(count / interval);
        const start = this.rainFrameCounter * sliceSize;
        const end = Math.min(start + sliceSize, count);
        const dt = deltaTime * interval;

        for (let i = start; i < end; i++) {
            const offset = i * 6;
            const fall = this.rainVelocities[i] * dt * 35;
            positions[offset] += windX * dt;
            positions[offset + 1] -= fall;
            positions[offset + 2] += windZ * dt;
            positions[offset + 3] += windX * dt;
            positions[offset + 4] -= fall;
            positions[offset + 5] += windZ * dt;
            if (positions[offset + 1] < 0) {
                const x = cameraPosition.x + (Math.random() - 0.5) * 120;
                const y = 40 + Math.random() * 10;
                const z = cameraPosition.z + (Math.random() - 0.5) * 120;
                positions[offset] = x;
                positions[offset + 1] = y;
                positions[offset + 2] = z;
                positions[offset + 3] = x - 0.12 - windX * 0.02;
                positions[offset + 4] = y + 0.75;
                positions[offset + 5] = z - windZ * 0.02;
            }
        }
        this.rainGeometry.attributes.position.needsUpdate = true;
    }
    
    createSplashParticle(x, z) {
        if (this.currentLevel !== 3) return;
        const maxSplashes = this.highDetail ? 60 : 30;
        if (this.splashParticles.length >= maxSplashes) {
            const old = this.splashParticles.shift();
            old.position.set(x, 0.05, z);
            old.scale.set(0.1, 0.1, 0.1);
            old.material.opacity = 0.8;
            old.userData.life = 0;
            this.splashParticles.push(old);
            return;
        }
        const splash = new THREE.Mesh(
            new THREE.RingGeometry(0.02, 0.08, 8),
            new THREE.MeshBasicMaterial({ color: 0x6688aa, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
        );
        splash.rotation.x = -Math.PI / 2;
        splash.position.set(x, 0.05, z);
        splash.userData.life = 0;
        splash.userData.maxLife = 0.4;
        this.scene.add(splash);
        this.splashParticles.push(splash);
    }
    
    updateSplashes(deltaTime, cameraPosition) {
        if (this.currentLevel !== 3) {
            this.splashParticles.forEach(s => this.scene.remove(s));
            this.splashParticles = [];
            return;
        }
        if (Math.random() < (this.highDetail ? 0.3 : 0.15)) {
            const x = cameraPosition.x + (Math.random() - 0.5) * 20;
            const z = cameraPosition.z + (Math.random() - 0.5) * 20;
            if (Math.abs(x) < 8) this.createSplashParticle(x, z);
        }
        for (let i = this.splashParticles.length - 1; i >= 0; i--) {
            const splash = this.splashParticles[i];
            splash.userData.life += deltaTime;
            const progress = splash.userData.life / splash.userData.maxLife;
            const scale = 0.1 + progress * 0.4;
            splash.scale.set(scale, scale, scale);
            splash.material.opacity = 0.8 * (1 - progress);
            if (splash.userData.life >= splash.userData.maxLife) {
                this.scene.remove(splash);
                this.splashParticles.splice(i, 1);
            }
        }
    }

    updateMoths(deltaTime) {
        if (!this.mothBodies) return;

        const matrix = this._scratchMatrix;
        const quat = this._scratchQuat;
        const euler = this._scratchEuler;
        const pos = this._scratchPos;
        const scale = this._scratchScale.set(1, 1, 1);

        for (let i = 0; i < this.moths.length; i++) {
            const moth = this.moths[i];
            moth.phase += deltaTime * moth.speed;

            const mx = moth.basePos.x + Math.sin(moth.phase) * moth.radius;
            const my = moth.basePos.y + Math.sin(moth.phase * 1.7) * 0.15;
            const mz = moth.basePos.z + Math.cos(moth.phase * 0.8) * moth.radius;

            // Body
            pos.set(mx, my, mz);
            quat.identity();
            matrix.compose(pos, quat, scale);
            this.mothBodies.setMatrixAt(moth.index, matrix);

            const wingAngle = Math.sin(moth.phase * 15) * 0.5;

            // Left wing
            pos.set(mx + 0.03, my, mz);
            euler.set(0, 0.3 + wingAngle, 0);
            quat.setFromEuler(euler);
            matrix.compose(pos, quat, scale);
            this.mothLeftWings.setMatrixAt(moth.index, matrix);

            // Right wing
            pos.set(mx - 0.03, my, mz);
            euler.set(0, -0.3 - wingAngle, 0);
            quat.setFromEuler(euler);
            matrix.compose(pos, quat, scale);
            this.mothRightWings.setMatrixAt(moth.index, matrix);
        }

        this.mothBodies.instanceMatrix.needsUpdate = true;
        this.mothLeftWings.instanceMatrix.needsUpdate = true;
        this.mothRightWings.instanceMatrix.needsUpdate = true;
    }

    updateWesternToads(deltaTime) {
        if (!this.westernToads || this.westernToads.length === 0) return;

        for (let i = 0; i < this.westernToads.length; i++) {
            const toad = this.westernToads[i];
            toad.phase += deltaTime * toad.hopFreq;

            // Move forward based on direction
            const dx = Math.sin(toad.direction) * toad.speed * deltaTime;
            const dz = Math.cos(toad.direction) * toad.speed * deltaTime;

            toad.group.position.x += dx;
            toad.group.position.z += dz;

            // Hop arc height animation
            const hopHeight = Math.max(0, Math.sin(toad.phase)) * 0.12;
            toad.group.position.y = hopHeight;

            // Wrap Z or steer away if wandering too far off-road margins
            if (toad.group.position.z < toad.minZ) toad.group.position.z = toad.maxZ;
            if (toad.group.position.z > toad.maxZ) toad.group.position.z = toad.minZ;

            // Turn around slightly when reaching bounds on sides
            if (Math.abs(toad.group.position.x) > 16 || Math.abs(toad.group.position.x) < 5) {
                toad.direction += Math.PI * 0.8;
                toad.group.rotation.y = toad.direction;
            }
        }
    }
    
    precomputeRoadData() {
        this.precomputedRoadData = [];
        if (!this.roadCurve) return;

        const steps = 300;
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const point = this.roadCurve.getPoint(t);
            const tangent = this.roadCurve.getTangent(t);
            const normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
            this.precomputedRoadData.push({
                point,
                tangent,
                normal,
                t
            });
        }
    }
    
    getRoadDataAtZ(z) {
        if (!this.roadCurve || !this.precomputedRoadData || this.precomputedRoadData.length === 0) {
            if (!this._fallbackRoadData) {
                this._fallbackRoadData = {
                    point: new THREE.Vector3(0, 0, z),
                    tangent: new THREE.Vector3(0, 0, 1),
                    normal: new THREE.Vector3(1, 0, 0),
                    t: 0
                };
            }
            this._fallbackRoadData.point.set(0, 0, z);
            return this._fallbackRoadData;
        }

        // Binary search — the precomputed table is monotonic in z
        const data = this.precomputedRoadData;
        let lo = 0;
        let hi = data.length - 1;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (data[mid].point.z <= z) {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        return Math.abs(data[lo].point.z - z) <= Math.abs(data[hi].point.z - z)
            ? data[lo]
            : data[hi];
    }
    
    getCurrentLevel() { return this.currentLevel; }
    getWindStrength() { return this.currentLevel === 3 ? this.windStrength : 0; }
}
