// levels.js - Level management and scene generation for 3 levels
// All 3 levels share the same Alma Bridge Road curve (Lexington Reservoir area)
// Level 1: Clear night  |  Level 2: Just after sunset  |  Level 3: Rain & wind storm
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { LimekilnRoad, ROAD_WIDTH } from './limekiln.js';
import { buildCanyon, createSky } from './canyon.js';
import { buildRoadside } from './roadside.js';

// Load with the page so the first frame and restarts use the same local scans.
function loadScan(name) {
    if (typeof Image === 'undefined') return null;
    const image = new Image();
    image.src = new URL('../assets/terrain/' + name + '.webp', import.meta.url).href;
    return image;
}

const asphalt = loadScan('asphalt_02');
const forestFloor = loadScan('forest_floor');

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
        this.mist = null;
        this.waterUniforms = null;
        this.levelObjects.forEach(obj => {
            if (typeof obj.traverse === 'function') {
                obj.traverse(child => {
                    if (child.isInstancedMesh) child.dispose();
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
        if (this.waterUniforms) {
            this.waterUniforms.time.value = this.weatherTime;
            this.waterUniforms.fogDensity.value = this.scene.fog.density;
        }
        if (this.mist) this.mist.position.x = Math.sin(this.weatherTime * 0.13) * 2.8;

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
        this.roadCurve = new LimekilnRoad();
        return this.roadCurve;
    }

    createRibbonGeometry(curve, width, segments = 200) {
        const vertices = [];
        const indices = [];
        const uvs = [];
        
        for (let i = 0; i <= segments; i++) {
            const t = i / segments;
            const point = curve.getPointAt(t);
            const tangent = curve.getTangentAt(t);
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
        const hasAsphalt = !!asphalt?.naturalWidth;
        if (hasAsphalt) {
            for (let row = 0; row < 4; row++) {
                for (let col = 0; col < 2; col++) {
                    ctx.drawImage(asphalt, col * w / 2, row * w / 2, w / 2, w / 2);
                }
            }
        }
        const img = ctx.getImageData(0, 0, w, h);
        const pixels = img.data;
        const heightField = diffuseOnly ? null : new Float32Array(w * h);
        const roughField = diffuseOnly ? null : new Uint8Array(w * h);
        for (let y = 0; y < h; y++) {
            const v = y / h * 2 * Math.PI;
            for (let x = 0; x < w; x++) {
                const i = y * w + x;
                const u = Math.abs(x / w - 0.5) * ROAD_WIDTH;
                const grain = Math.random() - 0.5;
                const stone = (hasAsphalt ? pixels[i * 4] : 90) + grain * 26;
                const track = Math.exp(-14 * (Math.abs(u - ROAD_WIDTH / 4) - 0.82) ** 2);
                const damp = Math.max(0, Math.sin(4 * u + Math.sin(v * 3)) * Math.cos(v * 2 + u));
                const g = stone * (0.92 - 0.09 * track - 0.18 * wetness - 0.12 * damp);
                const wear = THREE.MathUtils.clamp((stone - 42) / 70 + grain * 0.3, 0, 1);
                const yellow = Math.abs(u - 0.117) < 0.053;
                const white = Math.abs(u - 3.48) < 0.048;
                const paint = yellow ? wear : (white ? wear * 0.58 : 0);
                pixels[i * 4] = g + paint * (224 - g);
                pixels[i * 4 + 1] = g + paint * ((yellow ? 161 : 220) - g);
                pixels[i * 4 + 2] = g + paint * ((yellow ? 24 : 206) - g);
                pixels[i * 4 + 3] = 255;
                if (!diffuseOnly) {
                    // DataTexture rows run in the opposite direction to CanvasTexture.
                    const j = (h - 1 - y) * w + x;
                    heightField[j] = stone / 255 + paint * 0.04;
                    roughField[j] = 230 - track * 36 - damp * 84 - wetness * 60 + grain * 28;
                }
            }
        }
        ctx.putImageData(img, 0, 0);
        const map = this.configureTexture(new THREE.CanvasTexture(canvas), 1, 28, true);
        if (diffuseOnly) return { map };

        const normalMap = this.createNormalMapFromHeight(heightField, w, h, 1.65, 1, 28);
        const roughnessMap = this.createRoughnessMapFromData(roughField, w, h, 1, 28);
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
        const hasFloor = !!forestFloor?.naturalWidth;
        if (hasFloor) ctx.drawImage(forestFloor, 0, 0, size, size);
        const img = ctx.getImageData(0, 0, size, size);
        const height = new Float32Array(size * size);
        const rough = new Uint8Array(size * size);
        for (let i = 0; i < height.length; i++) {
            const grain = (Math.random() - 0.5) * 35;
            const g = (hasFloor ? img.data[i * 4 + 1] : 110) + grain;
            img.data[i * 4] = g * 1.08;
            img.data[i * 4 + 1] = g * 0.95;
            img.data[i * 4 + 2] = g * 0.73;
            img.data[i * 4 + 3] = 255;
            const j = (size - 1 - Math.floor(i / size)) * size + i % size;
            height[j] = g / 255;
            rough[j] = 245 - g * 0.3;
        }
        ctx.putImageData(img, 0, 0);
        const map = this.configureTexture(new THREE.CanvasTexture(canvas));
        if (diffuseOnly) return { map };
        return {
            map, normalMap: this.createNormalMapFromHeight(height, size, size, 1.7),
            roughnessMap: this.createRoughnessMapFromData(rough, size, size)
        };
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

        const map = this.configureTexture(new THREE.CanvasTexture(canvas), 2, 2, true);
        if (diffuseOnly) return { map };

        const normalMap = this.createNormalMapFromHeight(heightField, size, size, 3.0, 2, 2);
        const roughnessMap = this.createRoughnessMapFromData(roughField, size, size, 2, 2);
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

    createWaterNormalMap() {
        if (this._waterNormalMap) return this._waterNormalMap;
        const size = 256;
        const heightField = new Float32Array(size * size);
        for (let y = 0; y < size; y++) {
            const v = (y / size) * Math.PI * 2;
            for (let x = 0; x < size; x++) {
                const u = (x / size) * Math.PI * 2;
                // Vary the phase across each tile so the lake does not form a grid.
                const w1 = Math.sin(u * 5 + v * 2 + 2 * Math.sin(u + v * 3) + Math.cos(v * 6));
                const w2 = Math.cos(u * 7 - v * 5 + 2 * Math.sin(u * 4 - v)) * 0.55;
                const w3 = Math.sin(u * 13 + v * 11 + Math.cos(u * 3 + v * 7)) * 0.25;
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
            mesh.castShadow = this.highDetail;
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
        const roadWidth = ROAD_WIDTH;
        this.createAlmaBridgeRoadCurve();

        const roadGeometry = this.createRibbonGeometry(this.roadCurve, roadWidth, this.highDetail ? 500 : 320);
        const asphaltPBR = this.createAsphaltPBR(wetness);
        const usePhysical = this.highDetail || wetness > 0;
        const roadOptions = {
            map: asphaltPBR.map,
            envMap: this.scene.environment,
            envMapIntensity: wetness ? 0.08 : 0.06,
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

        this.roadBounds = this.roadCurve;
        this.dangerZones = { bear: -12, mountainLion: 14 };
        buildCanyon(this);
        buildRoadside(this);
    }

    createMoths(count = 15) {
        count = this.getScaledCount(count);

        const bodyGeo = new THREE.CapsuleGeometry(0.012, 0.044, 3, 6).rotateX(Math.PI / 2);
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x90775c, roughness: 0.8 });
        this.mothBodies = new THREE.InstancedMesh(bodyGeo, bodyMat, count);

        // The two lobes meet at the thorax, so the wing root stays attached
        // through the full stroke. Mirror the geometry for the opposite wing.
        const wing = new THREE.BufferGeometry();
        wing.setAttribute('position', new THREE.Float32BufferAttribute([
            0, 0, .019, .055, .009, .041, .061, .008, .024, .045, .004, -.006,
            .042, .002, -.025, .024, 0, -.035, 0, 0, -.018, .024, .009, .004
        ], 3));
        wing.setIndex([0,1,7, 1,2,7, 2,3,7, 3,4,7, 4,5,7, 5,6,7, 6,0,7]);
        wing.computeVertexNormals();
        const wingMat = new THREE.MeshStandardMaterial({ color: 0xe0c79c, roughness: 0.85, side: THREE.DoubleSide });
        this.mothLeftWings = new THREE.InstancedMesh(wing, wingMat, count);
        this.mothRightWings = new THREE.InstancedMesh(wing.clone().scale(-1, 1, 1), wingMat, count);

        // Moths flutter constantly; skip frustum culling on the small instanced sets
        this.mothBodies.frustumCulled = false;
        this.mothLeftWings.frustumCulled = false;
        this.mothRightWings.frustumCulled = false;

        this.scene.add(this.mothBodies, this.mothLeftWings, this.mothRightWings);
        this.levelObjects.push(this.mothBodies, this.mothLeftWings, this.mothRightWings);

        for (let i = 0; i < count; i++) {
            const road = this.roadCurve;
            this.moths.push({
                index: i,
                basePos: road.offset(THREE.MathUtils.randFloat(road.start, road.end), Math.random() * 10 - 5, 1.5 + Math.random() * 2),
                phase: Math.random() * Math.PI * 2,
                speed: 2 + Math.random() * 3,
                radius: 0.3 + Math.random() * 0.5
            });
        }
        this.updateMoths(0);
    }

    createWesternToads(count = 8) {
        count = this.getScaledCount(count);
        // Share one vertex-coloured model across the colony. This keeps the
        // folded limbs and eye detail to a single draw per visible animal.
        const parts = [];
        const detail = this.highDetail ? 12 : 8;
        function oval(color, x, y, z, rx, ry, rz, tilt = 0, segments = 6) {
            const geo = new THREE.SphereGeometry(1, segments, Math.max(4, segments - 2));
            geo.scale(rx, ry, rz).rotateZ(tilt).translate(x, y, z);
            const rgb = new THREE.Color(color);
            const tint = new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3);
            for (let k = 0; k < tint.count; k++) tint.setXYZ(k, rgb.r, rgb.g, rgb.b);
            geo.setAttribute('color', tint);
            parts.push(geo);
        }
        oval(0x665e39, 0, .075, -.02, .102, .076, .126, 0, detail);
        oval(0x80734a, 0, .087, .09, .095, .056, .077, 0, detail);
        oval(0xd4b77e, 0, .055, .102, .081, .032, .067, 0, detail);
        const stripe = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0,.11,-.13), new THREE.Vector3(0,.151,-.03),
            new THREE.Vector3(0,.139,.057), new THREE.Vector3(0,.145,.093)
        ]);
        const band = new THREE.TubeGeometry(stripe, 10, .005, 5);
        const tint = new THREE.BufferAttribute(new Float32Array(band.attributes.position.count * 3), 3);
        for (let k = 0; k < tint.count; k++) tint.setXYZ(k, .69, .57, .26);
        band.setAttribute('color', tint);
        parts.push(band);
        for (const side of [-1, 1]) {
            oval(0x504629, side*.09, .057, -.062, .05, .052, .085, side*.32, detail);
            oval(0x86734b, side*.109, .024, -.06, .038, .025, .079);
            oval(0x78613f, side*.088, .052, .07, .024, .06, .026, side*.57);
            oval(0xae925f, side*.117, .012, .094, .028, .012, .043);
            oval(0x615638, side*.056, .123, .112, .034, .031, .036);
            oval(0xc19248, side*.058, .131, .137, .022, .019, .015, 0, detail);
            oval(0x110e09, side*.058, .132, .149, .017, .006, .006);
            if (this.highDetail) {
                for (let n = 0; n < 6; n++) {
                    oval(0x493e2b, side*(.035 + .011*Math.sin(n*3)), .14 - .004*(n-3)**2,
                        -.102 + n*.028, .012, .009, .014);
                }
            }
        }
        const model = mergeGeometries(parts);
        const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .58 });
        for (let i = 0; i < count; i++) {
            const toadGroup = new THREE.Mesh(model, skin);
            toadGroup.castShadow = this.highDetail;
            const side = Math.random() > 0.5 ? -1 : 1;
            const road = this.roadCurve;
            const home = road ? road.offset(THREE.MathUtils.randFloat(road.start, road.end), side * 4.5) : new THREE.Vector3();
            const direction = Math.random() * Math.PI * 2;
            toadGroup.position.copy(home);
            toadGroup.rotation.y = direction;
            this.scene.add(toadGroup);
            this.levelObjects.push(toadGroup);

            this.westernToads.push({
                group: toadGroup,
                speed: 0.3 + Math.random() * 0.4,
                hopFreq: 2 + Math.random() * 2,
                direction: direction,
                phase: Math.random() * Math.PI * 2,
                home
            });
        }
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
        // Keep the wet road from backlighting crossings outside the flashlight beam.
        this.scene.environmentIntensity = levelNum === 2 ? 0.008 : 0.012;
        return this._envRenderTarget.texture;
    }

    // ==================== LEVEL 1: CLEAR NIGHT ====================
    createLevel1() {
        this.scene.background = new THREE.Color(0x070714);
        this.scene.fog = new THREE.FogExp2(0x19283c, 0.017);

        this.createEnvironmentMap(1);
        createSky(this, 1);
        this.createRoad(0);
        this.createWesternToads(6);
        this.createMoths(15);
        this.createStars();
        this.createMoonlight(0.0015);

        const ambient = new THREE.AmbientLight(0x1a1a2e, 0.01);
        this.scene.add(ambient);
        this.levelObjects.push(ambient);

        const hemi = new THREE.HemisphereLight(0xaccdee, 0x262032, 0.005);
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
            fog: false,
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
        this.scene.fog = new THREE.FogExp2(0x392432, 0.015);

        this.createEnvironmentMap(2);
        createSky(this, 2);
        this.createRoad(0);
        this.createWesternToads(10);
        this.createMoths(25);
        this.createStars(300, 0.35, 0.8);
        this.createMoonlight(0.001);

        const ambient = new THREE.AmbientLight(0x1a1020, 0.012);
        this.scene.add(ambient);
        this.levelObjects.push(ambient);

        const hemi = new THREE.HemisphereLight(0xd8c3dd, 0x301923, 0.006);
        this.scene.add(hemi);
        this.levelObjects.push(hemi);

        const horizonLight = new THREE.DirectionalLight(0xff6633, 0.002);
        horizonLight.position.set(-50, 5, 0);
        this.scene.add(horizonLight);
        this.levelObjects.push(horizonLight);
    }

    // ==================== LEVEL 3: RAIN & WIND STORM ====================
    createLevel3() {
        this.scene.background = new THREE.Color(0x040409);
        this.scene.fog = new THREE.FogExp2(0x142231, 0.029);

        this.createEnvironmentMap(3);
        createSky(this, 3);
        this.createRoad(1);
        this.createPuddles();
        this.createRain();
        this.createMoonlight(0.0006);

        const ambient = new THREE.AmbientLight(0x111122, 0.01);
        this.scene.add(ambient);
        this.levelObjects.push(ambient);

        const hemi = new THREE.HemisphereLight(0x8daacc, 0x191724, 0.005);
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
            const road = this.roadCurve;
            pos.copy(road.offset(THREE.MathUtils.randFloat(road.start, road.end), (Math.random() - 0.5) * 5.6, 0.02));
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
            color: 0x94a9bd, transparent: true, opacity: 0.24, blending: THREE.AdditiveBlending,
            depthWrite: false
        }));
        this.rain.frustumCulled = false;
        this.scene.add(this.rain);
        this.applyRainQuality();
    }

    createMoonlight(intensity) {
        const moonlight = new THREE.DirectionalLight(0x96ccff, intensity);
        moonlight.position.set(-11, 15, -48);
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
            new THREE.MeshBasicMaterial({ color: 0x293a50, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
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
            if (Math.abs(this.roadCurve.lateralAt(x, z)) < ROAD_WIDTH / 2) this.createSplashParticle(x, z);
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

            pos.set(mx, my, mz);
            const heading = Math.atan2(Math.cos(moth.phase), -0.8 * Math.sin(moth.phase * 0.8));
            euler.set(0, heading, 0, 'YXZ');
            quat.setFromEuler(euler);
            matrix.compose(pos, quat, scale);
            this.mothBodies.setMatrixAt(moth.index, matrix);

            euler.z = 0.24 + Math.sin(moth.phase * 15) * 0.82;
            matrix.compose(pos, quat.setFromEuler(euler), scale);
            this.mothLeftWings.setMatrixAt(moth.index, matrix);
            euler.z *= -1;
            matrix.compose(pos, quat.setFromEuler(euler), scale);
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

            if (toad.home && toad.group.position.distanceToSquared(toad.home) > 1) {
                toad.direction = Math.atan2(toad.home.x - toad.group.position.x, toad.home.z - toad.group.position.z);
                toad.group.rotation.y = toad.direction;
            }
        }
    }

    getCurrentLevel() { return this.currentLevel; }
    getWindStrength() { return this.currentLevel === 3 ? this.windStrength : 0; }
}
