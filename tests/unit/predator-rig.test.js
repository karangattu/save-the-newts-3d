import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { rigStaticModel, applyAttackPose, resetPose } from '../../js/predatorRig.js';

function createSyntheticQuadruped(withDroopingTail = true, { withRegions = false, lowTailTip = false } = {}) {
    const parts = [
        { size: [0.38, 0.34, 1.1], pos: [0, 0.72, 0.05], region: 0 },
        { size: [0.24, 0.24, 0.32], pos: [0, 0.92, 0.74], region: 1 },
        { size: [0.12, 0.56, 0.14], pos: [-0.2, 0.28, 0.45], region: 0 },
        { size: [0.12, 0.56, 0.14], pos: [0.2, 0.28, 0.45], region: 0 },
        { size: [0.12, 0.56, 0.14], pos: [-0.2, 0.28, -0.45], region: 0 },
        { size: [0.12, 0.56, 0.14], pos: [0.2, 0.28, -0.45], region: 0 }
    ];
    if (withDroopingTail) {
        parts.push({ size: [0.06, 0.06, 0.72], pos: [0, 0.22, -0.92], region: 0 });
    }
    if (lowTailTip) {
        parts.push({ size: [0.06, 0.06, 0.12], pos: [0, 0.03, -1.24], region: 0 });
    }
    if (withRegions) {
        parts.push({ size: [0.16, 0.08, 0.22], pos: [0, 0.78, 0.78], region: 2 });
    }

    const arrays = [];
    const regionArrays = [];
    let totalVerts = 0;
    for (const part of parts) {
        const box = new THREE.BoxGeometry(part.size[0], part.size[1], part.size[2]).toNonIndexed();
        box.translate(part.pos[0], part.pos[1], part.pos[2]);
        const pos = box.attributes.position.array;
        arrays.push(pos);
        const vertCount = pos.length / 3;
        const reg = new Float32Array(vertCount);
        reg.fill(part.region);
        regionArrays.push(reg);
        totalVerts += vertCount;
    }

    const merged = new Float32Array(totalVerts * 3);
    const mergedRegions = new Float32Array(totalVerts);
    let offset = 0;
    let regionOffset = 0;
    for (let i = 0; i < arrays.length; i++) {
        merged.set(arrays[i], offset);
        offset += arrays[i].length;
        mergedRegions.set(regionArrays[i], regionOffset);
        regionOffset += regionArrays[i].length;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(merged, 3));
    if (withRegions) {
        geometry.setAttribute('_region', new THREE.BufferAttribute(mergedRegions, 1));
    }
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
    const group = new THREE.Group();
    group.add(mesh);
    return group;
}

describe('predatorRig', () => {
    test('rigs tailTip, normalized skin weights, and tail-safe symmetric hind legs', () => {
        const rig = rigStaticModel(createSyntheticQuadruped(true), 1.15, 'mountain lion');

        expect(rig.bones.has('tail')).toBe(true);
        expect(rig.bones.has('tailTip')).toBe(true);

        const weights = rig.mesh.geometry.attributes.skinWeight.array;
        for (let i = 0; i < weights.length; i += 4) {
            const sum = weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3];
            expect(Number.isFinite(sum)).toBe(true);
            expect(sum).toBeCloseTo(1, 4);
        }

        rig.inner.updateMatrixWorld(true);
        const blPos = new THREE.Vector3();
        const brPos = new THREE.Vector3();
        rig.bones.get('BLl').getWorldPosition(blPos);
        rig.bones.get('BRl').getWorldPosition(brPos);

        expect(Math.abs(blPos.x + brPos.x)).toBeLessThan(0.02);
        expect(Math.abs(blPos.z - brPos.z)).toBeLessThan(0.02);
        expect(blPos.z).toBeGreaterThan(-0.7);
    });

    test('mountain lion poses cover stalk, coil, pounce splay, and bite head-shake', () => {
        const rig = rigStaticModel(createSyntheticQuadruped(true), 1.15, 'mountain lion');

        applyAttackPose(rig, 0.2, 500, { stridePhase: 0, speed: 1, airborne: 0, turnBias: 0 });
        const stalkFL = rig.bones.get('FLu').rotation.x;
        const stalkTailTipYaw = rig.bones.get('tailTip').rotation.y;
        applyAttackPose(rig, 0.2, 500, { stridePhase: Math.PI, speed: 1, airborne: 0, turnBias: 0 });
        expect(rig.bones.get('FLu').rotation.x).not.toBeCloseTo(stalkFL, 2);
        expect(stalkTailTipYaw).not.toBe(0);

        applyAttackPose(rig, 0.50, 1100, { stridePhase: 6, speed: 0, airborne: 0, turnBias: 0 });
        expect(rig.bones.get('pelvis').position.y).toBeLessThan(rig.rest.pelvisY);

        applyAttackPose(rig, 0.70, 1500, { stridePhase: 6, speed: 0, airborne: 1, turnBias: 0 });
        expect(rig.bones.get('FLu').rotation.z).toBeLessThan(0);
        expect(rig.bones.get('FRu').rotation.z).toBeGreaterThan(0);
        expect(rig.bones.get('BLu').rotation.x).toBeGreaterThan(0);
        expect(rig.bones.get('BRu').rotation.x).toBeGreaterThan(0);

        applyAttackPose(rig, 0.94, 2000, { stridePhase: 6, speed: 0, airborne: 0, turnBias: 0 });
        const headPitch = rig.bones.get('head').rotation.x;
        const headYawA = rig.bones.get('head').rotation.y;
        applyAttackPose(rig, 0.94, 2040, { stridePhase: 6, speed: 0, airborne: 0, turnBias: 0 });
        const headYawB = rig.bones.get('head').rotation.y;

        // The cat looks up at the player as it lands below eye level.
        expect(headPitch).toBeLessThan(-0.15);
        expect(Math.abs(headYawA - headYawB)).toBeGreaterThan(0.05);
    });

    test('bear poses cover gallop, rear-up wind-up, and cross-body swipe', () => {
        const rig = rigStaticModel(createSyntheticQuadruped(false), 1.8, 'bear');

        applyAttackPose(rig, 0.30, 600, { stridePhase: 0.4, speed: 1, swipeSide: 1 });
        const gallopA = rig.bones.get('FRu').rotation.x;
        applyAttackPose(rig, 0.30, 600, { stridePhase: 3.4, speed: 1, swipeSide: 1 });
        expect(rig.bones.get('FRu').rotation.x).not.toBeCloseTo(gallopA, 2);

        applyAttackPose(rig, 0.72, 1580, { stridePhase: 6, speed: 0, swipeSide: 1 });
        expect(rig.bones.get('pelvis').rotation.x).toBeLessThan(-0.25);
        expect(rig.bones.get('chest').rotation.y).toBeGreaterThan(0.15);

        applyAttackPose(rig, 0.90, 1980, { stridePhase: 6, speed: 0, swipeSide: 1 });
        expect(rig.bones.get('chest').rotation.y).toBeLessThan(-0.2);
        expect(rig.bones.get('FRu').rotation.z).toBeLessThan(0);
    });

    test('resetPose restores bind rotations and pelvis position', () => {
        const rig = rigStaticModel(createSyntheticQuadruped(true), 1.15, 'mountain lion');
        applyAttackPose(rig, 0.72, 1500, { stridePhase: 5, speed: 0, airborne: 1, turnBias: 0.3 });

        resetPose(rig);

        for (const bone of rig.bones.values()) {
            expect(bone.rotation.x).toBe(0);
            expect(bone.rotation.y).toBe(0);
            expect(bone.rotation.z).toBe(0);
        }
        expect(rig.bones.get('pelvis').position.x).toBe(rig.rest.pelvisX);
        expect(rig.bones.get('pelvis').position.y).toBe(rig.rest.pelvisY);
        expect(rig.bones.get('pelvis').position.z).toBe(rig.rest.pelvisZ);
    });

    test('rigs jaw bone and facial region weights when _region is present', () => {
        const plainRig = rigStaticModel(createSyntheticQuadruped(true, { withRegions: false }), 1.15, 'mountain lion');
        expect(plainRig.bones.has('jaw')).toBe(false);

        for (const [type, height, progress, elapsedMs] of [
            ['mountain lion', 1.15, 0.70, 1500],
            ['bear', 1.8, 0.72, 1580]
        ]) {
            const rig = rigStaticModel(createSyntheticQuadruped(type === 'mountain lion', { withRegions: true }), height, type);
            const jaw = rig.bones.get('jaw');
            const head = rig.bones.get('head');
            expect(jaw).toBeDefined();
            expect(jaw.parent).toBe(head);

            const boneIndices = [...rig.bones.keys()];
            const headIdx = boneIndices.indexOf('head');
            const jawIdx = boneIndices.indexOf('jaw');
            const regions = rig.mesh.geometry.getAttribute('_region');
            const skinIndex = rig.mesh.geometry.getAttribute('skinIndex').array;
            const skinWeight = rig.mesh.geometry.getAttribute('skinWeight').array;

            for (let i = 0; i < regions.count; i++) {
                const region = regions.getX(i);
                if (region === 1 || region === 2) {
                    const base = i * 4;
                    expect(skinIndex[base]).toBe(region === 2 ? jawIdx : headIdx);
                    expect(skinWeight[base]).toBe(1);
                    expect(skinWeight[base + 1]).toBe(0);
                    expect(skinWeight[base + 2]).toBe(0);
                    expect(skinWeight[base + 3]).toBe(0);
                }
            }

            applyAttackPose(rig, progress, elapsedMs, { stridePhase: 6, speed: 0, airborne: 1, turnBias: 0 });
            expect(jaw.rotation.x).toBeGreaterThan(0);

            resetPose(rig);
            expect(jaw.rotation.x).toBe(0);
        }
    });

    test('paws samples sole vertices and excludes low tail vertices', () => {
        const rig = rigStaticModel(createSyntheticQuadruped(true, { lowTailTip: true }), 1.15, 'mountain lion');
        expect(rig.paws.length).toBeGreaterThan(0);
        expect(rig.paws.length).toBeLessThanOrEqual(96);

        const pos = rig.mesh.geometry.getAttribute('position');
        const tailCutoffZ = rig.box.min.z + (rig.box.max.z - rig.box.min.z) * 0.26;
        for (const index of rig.paws) {
            expect(pos.getZ(index)).toBeGreaterThanOrEqual(tailCutoffZ);
        }
    });
});
