import * as THREE from 'three';
import { bankHeight } from './limekiln.js';

function add(level, object) {
    level.scene.add(object);
    level.levelObjects.push(object);
    return object;
}

// Stable tree placement and canopy shapes across weather changes and restarts.
function randomSequence(seed) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}

function paint(level, size, draw) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    draw(canvas.getContext('2d'), size);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    level._levelTextures.push(texture);
    return texture;
}

export function createSky(level, weather) {
    const sky = new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false,
        uniforms: {
            horizon: { value: new THREE.Color([0, 0x314960, 0x954331, 0x27384a][weather]) },
            zenith: { value: new THREE.Color([0, 0x030918, 0x170e29, 0x050a11][weather]) },
            storm: { value: weather === 3 ? 1 : 0 },
            moon: { value: weather === 1 ? 1 : 0 }
        },
        vertexShader: `
            varying vec3 direction;
            void main() {
                direction = position;
                gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
            }`,
        fragmentShader: `
            varying vec3 direction;
            uniform vec3 horizon, zenith;
            uniform float storm, moon;
            float hash(vec2 p) {
                vec3 q = fract(vec3(p.xyx) * .1031);
                q += dot(q, q.yzx + 33.33);
                return fract((q.x + q.y) * q.z);
            }
            float noise(vec2 p) {
                vec2 i = floor(p), f = fract(p);
                f = f*f*(3.-2.*f);
                return mix(mix(hash(i), hash(i+vec2(1,0)), f.x),
                           mix(hash(i+vec2(0,1)), hash(i+1.), f.x), f.y);
            }
            void main() {
                vec3 d = normalize(direction);
                float h = max(0., d.y);
                vec2 p = d.xz / (h + .16) * vec2(1.8, 3.5);
                float cloud = .51*noise(p) + .26*noise(p*2.1) + .14*noise(p*4.2)
                            + .065*noise(p*8.5) + .035*noise(p*17.);
                float r = distance(d, normalize(vec3(-.23, .32, -1.)));
                vec3 sky = mix(zenith, horizon, exp(-h*5.2));
                vec3 silver = vec3(.68,.85,1.);
                sky += moon * silver * (.075*exp(-r*9.) + .48*exp(-r*38.)
                       + (1.-smoothstep(.025,.027,r)) * (2.5+noise(d.xy*145.)));
                float veil = smoothstep(.27,.82,cloud);
                sky = mix(sky, zenith + horizon*.10, veil * (.63+.36*storm));
                sky += horizon * .06 * cloud + (hash(gl_FragCoord.xy)-.5)*.002;
                gl_FragColor = vec4(sky,1.);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`
    });
    const dome = add(level, new THREE.Mesh(new THREE.SphereGeometry(300, 32, 20), sky));
    dome.userData.isSkyDome = true;
    dome.frustumCulled = false;
    dome.renderOrder = 1;
}

function terrain(level, random) {
    const road = level.roadCurve;
    const ground = new THREE.BufferGeometry();
    const xyz = [], uv = [], indices = [], colors = [];
    const bands = [-24, -18, -14, -11, -9, -7, -6.5, -5, -4, -3.6, 3.6, 4, 5, 5.7, 7, 9, 11, 14, 17, 21, 26, 32, 40, 55, 80];
    const steps = level.highDetail ? 420 : 230;
    for (let i = 0; i <= steps; i++) {
        const d = road.lengthMeters * i / steps;
        const { point, normal } = road.frame(d);
        for (let j = 0; j < bands.length; j++) {
            const l = bands[j];
            const rough = Math.max(0, Math.abs(l) - 12);
            const y = bankHeight(d, l) + rough * (random() - 0.5) * 0.023;
            xyz.push(point.x + normal.x * l, y - 0.015, point.z + normal.z * l);
            uv.push(l / 4.5, d / 4.5);
            const verge = Math.abs(l) < 5.7;
            const shade = (verge ? 0.85 : 0.46) * (0.74 + 0.26 * Math.sin(0.51 * d + l) + random() * 0.35);
            colors.push(shade, shade * (verge ? 1 : 0.94), shade * (verge ? 1 : 0.82));
            if (i && j) {
                const b = i * bands.length + j;
                const a = b - bands.length;
                indices.push(a - 1, a, b - 1, b - 1, a, b);
            }
        }
    }
    ground.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    ground.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    ground.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    ground.setIndex(indices);
    ground.computeVertexNormals();
    const bank = add(level, new THREE.Mesh(ground, new THREE.MeshStandardMaterial({
        ...level.createGrassPBR(), vertexColors: true, roughness: 1
    })));
    bank.receiveShadow = level.highDetail;

    const water = add(level, new THREE.Mesh(new THREE.PlaneGeometry(260, 290),
        new THREE.MeshStandardMaterial({
            normalMap: level.createWaterNormalMap(), normalScale: new THREE.Vector2(0.85, 0.46),
            color: 0x172d34, metalness: 0.48, roughness: 0.19, envMapIntensity: 2.2
        })));
    water.name = 'Lexington Reservoir';
    water.rotation.x = -Math.PI / 2;
    water.position.set(-48, -3.2, 40);
}

// Fine leaf silhouettes inside the 3D branching crowns. Crossed, tilted clusters
// retain depth through the canopy without drawing one mesh per leaf.
function leafTexture(level, random) {
    return paint(level, 512, ctx => {
        function sprig(x, y, a, length, depth) {
            const endX = x + Math.cos(a) * length, endY = y + Math.sin(a) * length;
            ctx.lineWidth = 0.65 + depth * 0.93;
            ctx.strokeStyle = '#4b3e29';
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(endX, endY);
            ctx.stroke();
            if (depth > 0) {
                for (let i = -1; i <= 1; i++) {
                    sprig(endX, endY, a + i * 0.66 + random() - 0.5, length * (0.48 + random() * 0.35), depth - 1);
                }
            }
            if (depth > 1) return;
            const light = (1.3 - endY / 590) * (0.56 + random() * 0.68);
            for (let j = 0; j < 24; j++) {
                const t = random() * Math.PI * 2, radius = random() * 23;
                const g = light * (95 + 85 * random());
                ctx.fillStyle = `rgb(${g * 0.78},${g},${g * 0.57})`;
                ctx.beginPath();
                ctx.ellipse(endX + Math.cos(t) * radius, endY + Math.sin(t) * radius, 4 + random() * 5, 2 + random() * 2, t, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        for (let k = 0; k < 10; k++) sprig(256, 260, k * 0.628, 68 + random() * 21, 4);
    });
}

function woodland(level, random) {
    const road = level.roadCurve;
    const up = new THREE.Vector3(0, 1, 0);
    const temp = new THREE.Object3D();
    const trees = level.getScaledCount(184);
    const limbs = level.highDetail ? 5 : 4;
    const cards = level.highDetail ? 3 : 2;
    const scrub = level.getScaledCount(1060);
    const wood = add(level, new THREE.InstancedMesh(new THREE.CylinderGeometry(0.49, 1, 1, 6, 1, true),
        new THREE.MeshStandardMaterial({ ...level.createBarkPBR(), roughness: 0.95 }), trees * (1 + limbs * 2)));
    const leaves = add(level, new THREE.InstancedMesh(new THREE.PlaneGeometry(),
        new THREE.MeshLambertMaterial({
            map: leafTexture(level, random), alphaTest: 0.32, side: THREE.DoubleSide
        }), (trees * limbs + scrub) * cards));
    wood.castShadow = level.highDetail;
    leaves.castShadow = level.highDetail;
    wood.receiveShadow = level.highDetail;
    let branchIndex = 0, leafIndex = 0;
    function branch(a, b, radius) {
        const v = b.clone().sub(a);
        temp.position.lerpVectors(a, b, 0.5);
        temp.scale.set(radius, v.length() + radius * 0.55, radius);
        temp.quaternion.setFromUnitVectors(up, v.normalize());
        temp.updateMatrix();
        wood.setMatrixAt(branchIndex++, temp.matrix);
    }
    function cluster(center, width, height) {
        const angle = random() * Math.PI;
        const color = new THREE.Color().setScalar(0.5 + random() * 0.64);
        for (let k = 0; k < cards; k++) {
            temp.position.copy(center);
            temp.rotation.set((random() - 0.5) * 1.4, angle + k * Math.PI / cards, random() - 0.5, 'YXZ');
            temp.scale.set(width, height, 1);
            temp.updateMatrix();
            leaves.setColorAt(leafIndex, color);
            leaves.setMatrixAt(leafIndex++, temp.matrix);
        }
    }
    for (let i = 0; i < trees; i++) {
        const d = 16 + random() * (road.lengthMeters - 32);
        const inner = i % 5 === 0;
        // Leave sightlines over the reservoir at the pullout and bridge.
        const turnout = d > 130 && d < 150;
        const l = inner && (d < 118 || d > 215)
            ? -7 - random() * 7
            : 7 + random() ** 1.6 * 40 + (turnout ? 5 : 0);
        const base = road.offset(d, l, bankHeight(d, l) - 0.65);
        const h = 5.5 + random() * 10;
        const fork = base.clone().add(new THREE.Vector3(random() - 0.5, h * 0.33, random() - 0.5));
        branch(base, fork, h * 0.043);
        const phase = random() * 6.28;
        for (let j = 0; j < limbs; j++) {
            const a = phase + j * 2.4;
            const spread = (0.12 + random() * 0.3) * h;
            const tip = fork.clone().add(new THREE.Vector3(Math.cos(a) * spread,
                h * (0.62 - spread / h + random() * 0.18), Math.sin(a) * spread));
            const elbow = fork.clone().lerp(tip, 0.54);
            elbow.y -= 0.65 * random();
            branch(fork, elbow, h * 0.021);
            branch(elbow, tip, h * 0.011);
            cluster(tip, h * 0.78, h * 0.67);
        }
    }
    for (let i = 0; i < scrub; i++) {
        const d = random() * road.lengthMeters;
        const l = i % 3 === 0 ? -6 - random() * 9 : 5.8 + random() ** 2 * 17;
        const h = 0.6 + 2.1 * random() ** 2;
        if (l > 0 && d > 131 && d < 150 && l < 9) continue;
        cluster(road.offset(d, l, bankHeight(d, l) + h * 0.26), h * 1.8, h * 1.35);
    }

    leaves.count = leafIndex;
    const rocks = add(level, new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0),
        new THREE.MeshStandardMaterial({ ...level.createRockPBR(), roughness: 1 }), level.getScaledCount(340)));
    rocks.castShadow = level.highDetail;
    for (let i = 0; i < rocks.count; i++) {
        const d = random() * road.lengthMeters, l = 5.7 + random() ** 2 * 12;
        const size = 0.09 + random() ** 3 * Math.min(1.3, (l - 5) * 0.4);
        temp.position.copy(road.offset(d, l, bankHeight(d, l) - size * 0.23));
        temp.rotation.set(random(), random() * 6, random());
        temp.scale.set(size * 1.4, size, size * 1.6);
        temp.updateMatrix();
        rocks.setMatrixAt(i, temp.matrix);
    }
}

// Small tufts follow the bank. Individual tapered blades avoid hard edges
// where a flat grass texture would intersect the slope.
function verge(level, random) {
    const vertices = [], colors = [];
    const blades = level.highDetail ? 14 : 8;
    for (let i = 0; i < blades; i++) {
        const a = random() * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
        const spread = random() * 0.42;
        const h = 0.35 + random() * 0.65;
        vertices.push(x * spread, -0.22, z * spread,
            x * spread + z * 0.085, -0.22, z * spread - x * 0.085,
            x * (spread + 0.42), h, z * (spread + 0.42));
        colors.push(0.04, 0.035, 0.01, 0.04, 0.035, 0.01, 0.55, 0.46, 0.19);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const grass = add(level, new THREE.InstancedMesh(geometry,
        new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
        level.getScaledCount(3100)));
    const temp = new THREE.Object3D();
    const road = level.roadCurve;
    for (let i = 0; i < grass.count; i++) {
        const d = road.start - 20 + random() * (road.end - road.start + 40);
        const side = i % 2 ? 1 : -1;
        const l = side * (5.35 + 4 * random() ** 2);
        const height = (0.18 + 0.45 * random()) * (0.8 + 0.23 * Math.sin(d));
        temp.position.copy(road.offset(d, l, bankHeight(d, l) - 0.045));
        temp.rotation.set(0, random() * Math.PI, 0);
        temp.scale.set(0.44, height, 0.44);
        temp.updateMatrix();
        grass.setMatrixAt(i, temp.matrix);
    }
}

function mist(level, random) {
    const map = paint(level, 256, ctx => {
        for (let i = 0; i < 130; i++) {
            const x = 50 + random() * 156, y = 64 + random() * 128;
            const glow = ctx.createRadialGradient(x, y, 0, x, y, 48);
            glow.addColorStop(0, 'rgba(255,255,255,0.19)');
            glow.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = glow;
            ctx.fillRect(x - 48, y - 48, 96, 96);
        }
    });
    const haze = new THREE.InstancedMesh(new THREE.PlaneGeometry(),
        new THREE.MeshBasicMaterial({ map, color: level.scene.fog.color, fog: false,
            transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false }), 52);
    const temp = new THREE.Object3D();
    for (let i = 0; i < haze.count; i++) {
        const lateral = i % 2 ? -15 : 12;
        temp.position.copy(level.roadCurve.offset(i * 8, lateral, 0.4 + random() * 1.2));
        temp.rotation.y = random() * Math.PI;
        temp.scale.set(24 + random() * 34, 3 + random() * 5, 1);
        temp.updateMatrix();
        haze.setMatrixAt(i, temp.matrix);
    }
    level.mist = add(level, haze);
}

export function buildCanyon(level) {
    const random = randomSequence(17785);
    terrain(level, random);
    woodland(level, random);
    verge(level, random);
    mist(level, random);
}
