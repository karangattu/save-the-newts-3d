import * as THREE from 'three';

function buildBoneSpecs(box, type) {
    const H = box.max.y - box.min.y;
    const halfL = (box.max.z - box.min.z) / 2;
    const Hn = (y) => box.min.y + y;
    const Lz = (f) => halfL * f;

    if (type === 'bear') {
        return [
            { name: 'pelvis', from: [0, Hn(0.56 * H), Lz(-0.74)], to: [0, Hn(0.62 * H), Lz(-0.40)], radius: 0.48 * H, parent: null },
            { name: 'spine', from: [0, Hn(0.62 * H), Lz(-0.40)], to: [0, Hn(0.68 * H), Lz(-0.02)], radius: 0.48 * H, parent: 'pelvis' },
            { name: 'chest', from: [0, Hn(0.68 * H), Lz(-0.02)], to: [0, Hn(0.68 * H), Lz(0.38)], radius: 0.46 * H, parent: 'spine' },
            { name: 'neck', from: [0, Hn(0.68 * H), Lz(0.38)], to: [0, Hn(0.72 * H), Lz(0.60)], radius: 0.36 * H, parent: 'chest' },
            { name: 'head', from: [0, Hn(0.72 * H), Lz(0.60)], to: [0, Hn(0.64 * H), Lz(0.96)], radius: 0.32 * H, parent: 'neck' },
            { name: 'tail', from: [0, Hn(0.56 * H), Lz(-0.76)], to: [0, Hn(0.52 * H), Lz(-0.94)], radius: 0.18 * H, parent: 'pelvis' },
            { name: 'tailTip', from: [0, Hn(0.52 * H), Lz(-0.94)], to: [0, Hn(0.50 * H), Lz(-0.98)], radius: 0.12 * H, parent: 'tail' },
            { name: 'FLu', from: [0, 0, 0], to: [0, 0, 0], radius: 0.30 * H, parent: 'chest', side: -1, isLeg: true },
            { name: 'FLl', from: [0, 0, 0], to: [0, 0, 0], radius: 0.26 * H, parent: 'FLu', side: -1, isLeg: true },
            { name: 'FRu', from: [0, 0, 0], to: [0, 0, 0], radius: 0.30 * H, parent: 'chest', side: 1, isLeg: true },
            { name: 'FRl', from: [0, 0, 0], to: [0, 0, 0], radius: 0.26 * H, parent: 'FRu', side: 1, isLeg: true },
            { name: 'BLu', from: [0, 0, 0], to: [0, 0, 0], radius: 0.32 * H, parent: 'pelvis', side: -1, isLeg: true },
            { name: 'BLl', from: [0, 0, 0], to: [0, 0, 0], radius: 0.27 * H, parent: 'BLu', side: -1, isLeg: true },
            { name: 'BRu', from: [0, 0, 0], to: [0, 0, 0], radius: 0.32 * H, parent: 'pelvis', side: 1, isLeg: true },
            { name: 'BRl', from: [0, 0, 0], to: [0, 0, 0], radius: 0.27 * H, parent: 'BRu', side: 1, isLeg: true }
        ];
    }

    return [
        { name: 'pelvis', from: [0, Hn(0.64 * H), Lz(-0.44)], to: [0, Hn(0.67 * H), Lz(-0.18)], radius: 0.36 * H, parent: null },
        { name: 'spine', from: [0, Hn(0.67 * H), Lz(-0.18)], to: [0, Hn(0.70 * H), Lz(0.24)], radius: 0.36 * H, parent: 'pelvis' },
        { name: 'chest', from: [0, Hn(0.70 * H), Lz(0.24)], to: [0, Hn(0.72 * H), Lz(0.60)], radius: 0.36 * H, parent: 'spine' },
        { name: 'neck', from: [0, Hn(0.72 * H), Lz(0.60)], to: [0, Hn(0.84 * H), Lz(0.76)], radius: 0.28 * H, parent: 'chest' },
        { name: 'head', from: [0, Hn(0.84 * H), Lz(0.76)], to: [0, Hn(0.85 * H), Lz(0.98)], radius: 0.26 * H, parent: 'neck' },
        { name: 'tail', from: [0, Hn(0.66 * H), Lz(-0.46)], to: [0, Hn(0.44 * H), Lz(-0.74)], radius: 0.15 * H, parent: 'pelvis' },
        { name: 'tailTip', from: [0, Hn(0.44 * H), Lz(-0.74)], to: [0, Hn(0.21 * H), Lz(-0.98)], radius: 0.13 * H, parent: 'tail' },
        { name: 'FLu', from: [0, 0, 0], to: [0, 0, 0], radius: 0.24 * H, parent: 'chest', side: -1, isLeg: true },
        { name: 'FLl', from: [0, 0, 0], to: [0, 0, 0], radius: 0.20 * H, parent: 'FLu', side: -1, isLeg: true },
        { name: 'FRu', from: [0, 0, 0], to: [0, 0, 0], radius: 0.24 * H, parent: 'chest', side: 1, isLeg: true },
        { name: 'FRl', from: [0, 0, 0], to: [0, 0, 0], radius: 0.20 * H, parent: 'FRu', side: 1, isLeg: true },
        { name: 'BLu', from: [0, 0, 0], to: [0, 0, 0], radius: 0.26 * H, parent: 'pelvis', side: -1, isLeg: true },
        { name: 'BLl', from: [0, 0, 0], to: [0, 0, 0], radius: 0.22 * H, parent: 'BLu', side: -1, isLeg: true },
        { name: 'BRu', from: [0, 0, 0], to: [0, 0, 0], radius: 0.26 * H, parent: 'pelvis', side: 1, isLeg: true },
        { name: 'BRl', from: [0, 0, 0], to: [0, 0, 0], radius: 0.22 * H, parent: 'BRu', side: 1, isLeg: true }
    ];
}

function fitLegBones(positions, count, box, type, specMap, tailLimit) {
    const H = box.max.y - box.min.y;
    const zc = (box.min.z + box.max.z) / 2;
    const primaryCutoffY = box.min.y + 0.14 * H;
    const fallbackCutoffY = box.min.y + 0.32 * H;
    // The curled tip hangs as low as the paws. Keep it out of the paw
    // centroids or the two hocks will pivot at different depths.
    const paws = [];

    const primary = { FL: [0, 0, 0, 0], FR: [0, 0, 0, 0], BL: [0, 0, 0, 0], BR: [0, 0, 0, 0] };
    const fallback = { FL: [0, 0, 0, 0], FR: [0, 0, 0, 0], BL: [0, 0, 0, 0], BR: [0, 0, 0, 0] };

    for (let i = 0; i < count; i++) {
        const x = positions[i * 3];
        const y = positions[i * 3 + 1];
        const z = positions[i * 3 + 2];
        if (y > fallbackCutoffY || z < tailLimit) continue;
        if (y < box.min.y + 0.025 * H) paws.push(i);
        const key = (z >= zc ? 'F' : 'B') + (x < 0 ? 'L' : 'R');
        const fb = fallback[key];
        fb[0] += x;
        fb[1] += y;
        fb[2] += z;
        fb[3]++;
        if (y <= primaryCutoffY) {
            const pr = primary[key];
            pr[0] += x;
            pr[1] += y;
            pr[2] += z;
            pr[3]++;
        }
    }

    const Hn = (y) => box.min.y + y;
    const isBear = type === 'bear';
    const legTopY = Hn((isBear ? 0.56 : 0.60) * H);
    const kneeY = Hn((isBear ? 0.28 : 0.30) * H);

    for (const suffix of ['FL', 'FR', 'BL', 'BR']) {
        const bucket = primary[suffix][3] > 0 ? primary[suffix] : fallback[suffix];
        if (bucket[3] === 0) continue;
        const cx = bucket[0] / bucket[3];
        const cz = bucket[2] / bucket[3];
        const isFront = suffix[0] === 'F';
        const kneeZOffset = (isFront ? -0.025 : 0.025) * H;
        const upper = specMap.get(`${suffix}u`);
        const lower = specMap.get(`${suffix}l`);
        upper.from = [cx * 0.55, legTopY, cz * 0.90];
        upper.to = [cx, kneeY, cz + kneeZOffset];
        lower.from = [cx, kneeY, cz + kneeZOffset];
        lower.to = [cx, box.min.y + 0.02 * H, cz];
    }
    // Sample the soles so the animated pose can meet the ground without
    // recomputing a bounding box for the entire skinned animal each frame.
    const stride = Math.max(1, Math.ceil(paws.length / 96));
    return paws.filter((_, i) => i % stride === 0);
}

function distPointSegmentSquared(px, py, pz, ax, ay, az, bx, by, bz) {
    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const apx = px - ax;
    const apy = py - ay;
    const apz = pz - az;
    const ab2 = abx * abx + aby * aby + abz * abz;
    let t = ab2 > 0 ? (apx * abx + apy * aby + apz * abz) / ab2 : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const cx = ax + abx * t - px;
    const cy = ay + aby * t - py;
    const cz = az + abz * t - pz;
    return cx * cx + cy * cy + cz * cz;
}

export function rigStaticModel(gltfScene, height, type) {
    let source = null;
    gltfScene.traverse((child) => {
        if (child.isMesh && !source) source = child;
    });
    if (!source) throw new Error('No mesh found in model');

    const geometry = source.geometry.clone();

    geometry.computeBoundingBox();
    const srcBox = geometry.boundingBox.clone();
    const srcSize = srcBox.getSize(new THREE.Vector3());
    const scale = height / srcSize.y;
    geometry.scale(scale, scale, scale);
    geometry.computeBoundingBox();
    const scaledBox = geometry.boundingBox.clone();
    const cx = (scaledBox.min.x + scaledBox.max.x) / 2;
    const cz = (scaledBox.min.z + scaledBox.max.z) / 2;
    geometry.translate(-cx, -scaledBox.min.y, -cz);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox.clone();
    const H = box.max.y - box.min.y;

    const count = geometry.attributes.position.count;
    const positions = geometry.attributes.position.array;

    const specs = buildBoneSpecs(box, type);
    // GLTFLoader lowercases the sculpt's _REGION attribute. The skull, eyes
    // and nose move as one rigid piece. Only the lower teeth and jaw hinge.
    const regions = geometry.getAttribute('_region');
    if (regions) {
        const bear = type === 'bear';
        const hinge = [0, H * (bear ? 0.68 : 0.73), box.max.z * (bear ? 0.72 : 0.88)];
        specs.push({ name: 'jaw', parent: 'head', from: hinge, to: hinge, radius: 0.01 * H });
    }
    const specMap = new Map(specs.map((s) => [s.name, s]));
    const tailCutoffZ = type === 'bear' ? -Infinity : box.min.z + (box.max.z - box.min.z) * 0.26;
    const paws = fitLegBones(positions, count, box, type, specMap, tailCutoffZ);

    const bones = new Map();
    const boneIndexMap = new Map();
    const root = new THREE.Bone();
    root.name = 'root';
    bones.set('root', root);
    boneIndexMap.set('root', 0);

    let nextIndex = 1;
    for (const spec of specs) {
        const bone = new THREE.Bone();
        bone.name = spec.name;
        bones.set(spec.name, bone);
        boneIndexMap.set(spec.name, nextIndex++);
    }

    for (const spec of specs) {
        const bone = bones.get(spec.name);
        const parent = spec.parent ? bones.get(spec.parent) : root;
        const parentFrom = spec.parent ? specMap.get(spec.parent).from : [0, 0, 0];
        bone.position.set(
            spec.from[0] - parentFrom[0],
            spec.from[1] - parentFrom[1],
            spec.from[2] - parentFrom[2]
        );
        parent.add(bone);
    }

    const segments = specs.filter(spec => spec.name !== 'jaw').map((spec) => ({
        boneIndex: boneIndexMap.get(spec.name),
        side: spec.side || 0,
        isLeg: !!spec.isLeg,
        ax: spec.from[0],
        ay: spec.from[1],
        az: spec.from[2],
        bx: spec.to[0],
        by: spec.to[1],
        bz: spec.to[2],
        invRadius: 1 / spec.radius
    }));

    const skinIndices = new Uint16Array(count * 4);
    const skinWeights = new Float32Array(count * 4);
    const sideMargin = 0.03 * H;
    const segCount = segments.length;
    const head = boneIndexMap.get('head');
    const jaw = boneIndexMap.get('jaw');

    for (let i = 0; i < count; i++) {
        const region = regions?.getX(i);
        if (region) {
            skinIndices[i * 4] = region === 2 ? jaw : head;
            skinWeights[i * 4] = 1;
            continue;
        }
        const px = positions[i * 3];
        const py = positions[i * 3 + 1];
        const pz = positions[i * 3 + 2];

        let i0 = 0, i1 = 0, i2 = 0, i3 = 0;
        let w0 = -1, w1 = -1, w2 = -1, w3 = -1;

        for (let s = 0; s < segCount; s++) {
            const seg = segments[s];
            const d2 = distPointSegmentSquared(px, py, pz, seg.ax, seg.ay, seg.az, seg.bx, seg.by, seg.bz);
            const r = Math.sqrt(d2) * seg.invRadius;
            const r2 = r * r;
            let w = 1 / (1 + r2 * r2 * r2);

            if (seg.isLeg) {
                if ((seg.side < 0 && px > sideMargin) || (seg.side > 0 && px < -sideMargin)) {
                    w *= 0.02;
                }
                if (pz < tailCutoffZ) {
                    w *= 0.02;
                }
            }

            if (w > w3) {
                if (w > w0) {
                    w3 = w2; i3 = i2;
                    w2 = w1; i2 = i1;
                    w1 = w0; i1 = i0;
                    w0 = w; i0 = seg.boneIndex;
                } else if (w > w1) {
                    w3 = w2; i3 = i2;
                    w2 = w1; i2 = i1;
                    w1 = w; i1 = seg.boneIndex;
                } else if (w > w2) {
                    w3 = w2; i3 = i2;
                    w2 = w; i2 = seg.boneIndex;
                } else {
                    w3 = w; i3 = seg.boneIndex;
                }
            }
        }

        const total = w0 + w1 + w2 + w3;
        const base = i * 4;
        if (total > 0) {
            const invTotal = 1 / total;
            skinIndices[base] = i0;
            skinIndices[base + 1] = i1;
            skinIndices[base + 2] = i2;
            skinIndices[base + 3] = i3;
            skinWeights[base] = w0 * invTotal;
            skinWeights[base + 1] = w1 * invTotal;
            skinWeights[base + 2] = w2 * invTotal;
            skinWeights[base + 3] = w3 * invTotal;
        } else {
            skinIndices[base] = 1;
            skinWeights[base] = 1;
        }
    }

    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

    const material = Array.isArray(source.material) ? source.material[0].clone() : source.material.clone();
    const skinned = new THREE.SkinnedMesh(geometry, material);
    skinned.castShadow = true;
    skinned.receiveShadow = true;
    skinned.frustumCulled = false;

    root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton([...bones.values()]);
    skinned.bind(skeleton, new THREE.Matrix4());

    const inner = new THREE.Group();
    inner.add(root);
    inner.add(skinned);

    const pelvis = bones.get('pelvis');
    return {
        inner,
        mesh: skinned,
        skeleton,
        paws,
        bones,
        box,
        H,
        type,
        boneCount: bones.size,
        rest: {
            pelvisX: pelvis.position.x,
            pelvisY: pelvis.position.y,
            pelvisZ: pelvis.position.z
        }
    };
}

const DEG = (d) => THREE.MathUtils.degToRad(d);
const sstep = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);

function restPose(rig) {
    if (rig.rest) return rig.rest;
    const pelvis = rig.bones.get('pelvis');
    return {
        pelvisX: pelvis.position.x,
        pelvisY: pelvis.position.y,
        pelvisZ: pelvis.position.z
    };
}

function quadrupedStep(phase) {
    const cycles = phase / (Math.PI * 2);
    const u = cycles - Math.floor(cycles);
    if (u < 0.56) {
        const t = u / 0.56;
        return { swing: 1 - 2 * t, knee: 0 };
    }
    const t = (u - 0.56) / 0.44;
    return {
        swing: -Math.cos(t * Math.PI),
        knee: Math.sin(t * Math.PI)
    };
}

function applyMountainLionPose(rig, bones, progress, elapsedMs, motionState) {
    const H = rig.H ?? (rig.box ? rig.box.max.y - rig.box.min.y : 1.15);
    const stridePhase = motionState.stridePhase ?? elapsedMs * 0.012;
    const speed = motionState.speed ?? (1 - sstep(progress, 0.44, 0.56));
    const airborne = motionState.airborne ?? (sstep(progress, 0.58, 0.70) * (1 - sstep(progress, 0.84, 0.96)));
    const turnBias = motionState.turnBias ?? 0;

    const stalk = 1 - sstep(progress, 0.52, 0.62);
    const coil = sstep(progress, 0.40, 0.53) * (1 - sstep(progress, 0.57, 0.66));
    const launch = sstep(progress, 0.58, 0.68) * (1 - sstep(progress, 0.74, 0.86));
    const pounce = sstep(progress, 0.60, 0.72) * (1 - sstep(progress, 0.84, 0.96));
    const strike = sstep(progress, 0.82, 0.92);
    const walkAmp = stalk * speed;
    const breath = Math.sin(elapsedMs * 0.009) * (0.4 + coil * 0.8);

    const setRot = (name, x, y, z) => {
        const bone = bones.get(name);
        if (bone) bone.rotation.set(DEG(x), DEG(y), DEG(z));
    };

    const fl = quadrupedStep(stridePhase);
    const br = quadrupedStep(stridePhase + Math.PI * 0.45);
    const fr = quadrupedStep(stridePhase + Math.PI);
    const bl = quadrupedStep(stridePhase + Math.PI * 1.45);

    const pelvis = bones.get('pelvis');
    pelvis.position.set(
        rig.rest.pelvisX + Math.sin(stridePhase) * 0.015 * H * walkAmp,
        rig.rest.pelvisY
            - 0.028 * H * stalk
            - 0.075 * H * coil
            + 0.04 * H * pounce
            - 0.025 * H * strike
            + Math.sin(stridePhase * 2) * 0.02 * H * walkAmp,
        rig.rest.pelvisZ - 0.05 * H * coil + 0.04 * H * launch
    );

    const shoulderYaw = Math.sin(stridePhase) * 4 * walkAmp;
    setRot('pelvis', 2 * stalk + 4 * coil - 5 * launch - 3 * airborne + 3 * strike, -shoulderYaw * 0.6, Math.cos(stridePhase) * 2.5 * walkAmp);
    setRot('spine', stalk + 2 * coil - 3 * pounce - 4 * strike + breath * 1.2, shoulderYaw * 0.7 + turnBias * 6, Math.sin(stridePhase) * 3.5 * walkAmp);
    setRot('chest', stalk + 2 * coil - 2 * pounce - 2 * strike + breath * 1.5, shoulderYaw * 0.9 + turnBias * 8, Math.cos(stridePhase) * 4 * walkAmp);

    const biteYaw = Math.sin(elapsedMs * 0.048) * 18 * strike;
    const biteRoll = Math.cos(elapsedMs * 0.042) * 10 * strike;
    setRot('neck', -10 * stalk - 10 * coil + 6 * pounce - 12 * strike, -turnBias * 9, 0);
    setRot('head', -9 * stalk - 9 * coil + 8 * pounce - 12 * strike, -shoulderYaw * 0.4 - turnBias * 8 + biteYaw * 0.46, biteRoll);
    setRot('jaw', 3 + 14 * coil + 26 * pounce + 23 * strike - 18 * sstep(progress, 0.92, 1), 0, 0);

    const tailBaseWave = Math.sin(elapsedMs * 0.0055);
    const tailTipWave = Math.sin(elapsedMs * 0.0055 - 1.2);
    const coilTwitch = Math.sin(elapsedMs * 0.017) * 16 * coil;
    setRot('tail', -12 * stalk - 16 * coil + 28 * launch + 22 * pounce - 12 * strike, tailBaseWave * 16, Math.cos(elapsedMs * 0.0055) * 6);
    setRot('tailTip', 14 * stalk + 10 * coil + 22 * pounce - 10 * strike, tailTipWave * 24 + coilTwitch, 0);

    setRot('FLu', -fl.swing * 26 * walkAmp + 14 * coil - 62 * pounce + 18 * strike, 0, -19 * pounce + 5 * strike);
    setRot('FRu', -fr.swing * 26 * walkAmp + 14 * coil - 50 * pounce + 25 * strike, 0, 15 * pounce - 5 * strike);
    setRot('FLl', fl.knee * 38 * walkAmp + 32 * coil - 20 * pounce + 18 * strike, 0, 0);
    setRot('FRl', fr.knee * 38 * walkAmp + 32 * coil - 20 * pounce + 18 * strike, 0, 0);

    setRot('BLu', -bl.swing * 26 * walkAmp - 28 * coil + 48 * launch + 32 * pounce - 14 * strike, 0, -6 * coil - 8 * pounce);
    setRot('BRu', -br.swing * 26 * walkAmp - 28 * coil + 48 * launch + 32 * pounce - 14 * strike, 0, 6 * coil + 8 * pounce);
    setRot('BLl', bl.knee * 38 * walkAmp + 55 * coil - 20 * launch - 24 * pounce + 16 * strike, 0, 0);
    setRot('BRl', br.knee * 38 * walkAmp + 55 * coil - 20 * launch - 24 * pounce + 16 * strike, 0, 0);
}

function applyBearPose(rig, bones, progress, elapsedMs, motionState) {
    const H = rig.H ?? (rig.box ? rig.box.max.y - rig.box.min.y : 1.8);
    const stridePhase = motionState.stridePhase ?? elapsedMs * 0.010;
    const speed = motionState.speed ?? (1 - sstep(progress, 0.52, 0.64));
    const swipeSide = motionState.swipeSide ?? 1;

    const charge = 1 - sstep(progress, 0.56, 0.66);
    const gallopAmp = charge * speed;
    const rear = sstep(progress, 0.54, 0.72) * (1 - sstep(progress, 0.90, 1.0) * 0.35);
    const windup = sstep(progress, 0.58, 0.74) * (1 - sstep(progress, 0.76, 0.85));
    const swipe = sstep(progress, 0.76, 0.92);
    const impact = sstep(progress, 0.84, 0.95);

    const setRot = (name, x, y, z) => {
        const bone = bones.get(name);
        if (bone) bone.rotation.set(DEG(x), DEG(y), DEG(z));
    };

    const fl = quadrupedStep(stridePhase);
    const fr = quadrupedStep(stridePhase + Math.PI * 0.35);
    const bl = quadrupedStep(stridePhase + Math.PI);
    const br = quadrupedStep(stridePhase + Math.PI * 1.35);

    const gallopFlex = Math.sin(stridePhase) * gallopAmp;
    const gallopRoll = Math.cos(stridePhase * 0.5) * gallopAmp;

    const pelvis = bones.get('pelvis');
    pelvis.position.set(
        rig.rest.pelvisX + Math.sin(stridePhase * 0.5) * 0.02 * H * gallopAmp,
        rig.rest.pelvisY
            + Math.abs(Math.sin(stridePhase)) * 0.05 * H * gallopAmp
            + 0.08 * H * rear
            - 0.05 * H * impact,
        rig.rest.pelvisZ - 0.06 * H * rear
    );

    const torsoYaw = (17 * windup - 18 * swipe) * swipeSide;
    setRot('pelvis', -21 * rear + 7 * impact + gallopFlex * 3, torsoYaw * 0.15, gallopRoll * 4);
    setRot('spine', -12 * rear + 8 * impact + gallopFlex * 4, torsoYaw * 0.45, gallopRoll * 6 - swipe * 8 * swipeSide);
    setRot('chest', -6 * rear + 11 * impact + gallopFlex * 4, torsoYaw * 0.75, gallopRoll * 8 - swipe * 10 * swipeSide);

    const roarShake = Math.sin(elapsedMs * 0.035) * 8 * impact;
    setRot('neck', -4 * charge - gallopFlex * 7 + 23 * rear - 16 * impact, -torsoYaw * 0.45, 0);
    setRot('head', -3 * charge - gallopFlex * 4 + 32 * rear - 19 * impact, -torsoYaw * 0.65 + roarShake, roarShake * 0.5);
    setRot('jaw', 5 + 4 * gallopAmp + 24 * rear + 9 * windup + 6 * impact, 0, 0);

    setRot('tail', -6 * rear + gallopFlex * 5, Math.sin(elapsedMs * 0.01) * 5 * charge, 0);
    setRot('tailTip', -4 * rear, Math.cos(elapsedMs * 0.01) * 6 * charge, 0);

    const swipeUpperX = -76 * windup + 36 * swipe;
    const swipeUpperZ = (26 * windup - 34 * swipe) * swipeSide;
    const swipeLowerX = 32 * windup + 18 * swipe;

    const braceUpperX = -36 * rear + 14 * swipe;
    const braceUpperZ = -18 * rear * swipeSide;
    const braceLowerX = 24 * rear;

    if (swipeSide >= 0) {
        setRot('FRu', -fr.swing * 28 * gallopAmp + swipeUpperX, 0, swipeUpperZ);
        setRot('FRl', fr.knee * 32 * gallopAmp + swipeLowerX, 0, 0);
        setRot('FLu', -fl.swing * 28 * gallopAmp + braceUpperX, 0, braceUpperZ);
        setRot('FLl', fl.knee * 32 * gallopAmp + braceLowerX, 0, 0);
    } else {
        setRot('FLu', -fl.swing * 28 * gallopAmp + swipeUpperX, 0, swipeUpperZ);
        setRot('FLl', fl.knee * 32 * gallopAmp + swipeLowerX, 0, 0);
        setRot('FRu', -fr.swing * 28 * gallopAmp + braceUpperX, 0, braceUpperZ);
        setRot('FRl', fr.knee * 32 * gallopAmp + braceLowerX, 0, 0);
    }

    setRot('BLu', -bl.swing * 26 * gallopAmp + 22 * rear, 0, -12 * rear);
    setRot('BRu', -br.swing * 26 * gallopAmp + 22 * rear, 0, 12 * rear);
    setRot('BLl', bl.knee * 30 * gallopAmp + 24 * rear, 0, 0);
    setRot('BRl', br.knee * 30 * gallopAmp + 24 * rear, 0, 0);
}

export function applyAttackPose(rig, progress, elapsedMs, motionState = {}) {
    if (!rig.rest) rig.rest = restPose(rig);
    const bones = rig.bones;
    if (!bones) return;

    if (rig.type === 'bear') {
        applyBearPose(rig, bones, progress, elapsedMs, motionState);
    } else {
        applyMountainLionPose(rig, bones, progress, elapsedMs, motionState);
    }
}

export function resetPose(rig) {
    rig.rest = restPose(rig);
    for (const bone of rig.bones.values()) {
        if (bone.name === 'root') continue;
        bone.rotation.set(0, 0, 0);
    }
    rig.bones.get('pelvis').position.set(rig.rest.pelvisX, rig.rest.pelvisY, rig.rest.pelvisZ);
}
