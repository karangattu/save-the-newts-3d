import * as THREE from 'three';
import { bankHeight } from './limekiln.js';
import { buildSigns } from './roadSigns.js';

function timberMaterial(level) {
    // One strip of sawn cedar shared by posts, poles and fence rails.
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const grain = ctx.createImageData(canvas.width, canvas.height);
    for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
            const knot = Math.hypot(x - 44, (y - 176) * 0.4);
            const u = x + 3 * Math.sin(y * 0.012 + x * 0.04) + 11 * Math.exp(-knot / 12);
            const fibre = Math.sin(u * 1.6 + Math.sin(u * 0.38)) + Math.sin(u * 4.2 + y * 0.06);
            const n = Math.imul(x + 31, 374761393) ^ Math.imul(y + 7, 668265263);
            const noise = ((Math.imul(n ^ n >>> 13, 1274126177) >>> 24) / 255 - 0.5);
            const tone = 95 + 15 * Math.sin(u * 0.41) + 13 * fibre + noise * 34 - 54 * Math.exp(-knot / 6);
            const i = (y * canvas.width + x) * 4;
            grain.data[i] = tone;
            grain.data[i + 1] = tone * 0.69;
            grain.data[i + 2] = tone * 0.45;
            grain.data[i + 3] = 255;
        }
    }
    ctx.putImageData(grain, 0, 0);
    const map = level.configureTexture(new THREE.CanvasTexture(canvas));
    return new THREE.MeshStandardMaterial({ map, roughness: 0.92, envMap: level.scene.environment });
}

export function buildRoadside(level) {
    const road = level.roadCurve;
    const group = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0xabb1af, roughness: 0.36, metalness: 0.68, envMap: level.scene.environment });
    const wood = timberMaterial(level);
    const charcoal = new THREE.MeshStandardMaterial({ color: 0x20232a, roughness: 0.68 });
    const ivory = new THREE.MeshStandardMaterial({ color: 0xe1d9c8, roughness: 0.8, envMap: level.scene.environment });
    const amber = new THREE.MeshLambertMaterial({ color: 0xc76007, emissive: 0xff850e, emissiveIntensity: 0.27 });
    const unit = new THREE.BoxGeometry();
    const up = new THREE.Vector3(0, 1, 0);

    function part(geometry, material, position) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.copy(position);
        group.add(mesh);
        return mesh;
    }
    function beam(a, b, width, depth, material) {
        const mesh = part(unit, material, a.clone().lerp(b, 0.5));
        mesh.scale.set(width, a.distanceTo(b), depth);
        mesh.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
    }
    function post(d, l, h, width, material) {
        const y = bankHeight(d, l);
        beam(road.offset(d, l, y - 0.05), road.offset(d, l, y + h), width, width, material);
    }

    buildSigns(level, group, steel, wood);

    // Two-rail timber fence up the trail approach.
    for (let i = 0; i < 10; i++) {
        const d = 138 + 2.1 * i, l = 6.5 + i * 0.42;
        post(d, l, 1.08, 0.15, wood);
        if (!i) continue;
        for (const h of [0.48, 0.92]) {
            beam(road.offset(d - 2.1, l - 0.42, bankHeight(d - 2.1, l - 0.42) + h),
                road.offset(d, l, bankHeight(d, l) + h), 0.10, 0.10, wood);
        }
    }

    // Local X points across the road, Z back towards the approach.
    function aligned(geometry, material, d, lateral, height) {
        const mesh = part(geometry, material, road.offset(d, lateral, height));
        const { tangent } = road.frame(d);
        mesh.rotation.y = Math.atan2(-tangent.x, -tangent.z);
        return mesh;
    }

    // A dark surround and a two-sided amber lens on each guide post.
    const lens = new THREE.CylinderGeometry(0.047, 0.047, 0.073, level.highDetail ? 12 : 6).rotateX(Math.PI / 2);
    function reflector(d, l, y) {
        aligned(unit, charcoal, d, l, y).scale.set(0.138, 0.18, 0.062);
        aligned(lens, amber, d, l, y);
    }

    // Keep the folds sharp so the W-beam catches alternating bands of light.
    const rails = [[161, 220, -1], [174, 206, 1], [79, 104, -1]];
    const profile = [
        [0.80, -0.025], [0.79, 0.025], [0.75, 0.09], [0.71, 0.09],
        [0.65, 0.025], [0.63, 0.025], [0.57, 0.09], [0.53, 0.09],
        [0.49, 0.025], [0.48, -0.025]
    ];
    const fastener = new THREE.CylinderGeometry(0.021, 0.026, 0.022, 6).rotateZ(Math.PI / 2);
    for (const [from, to, side] of rails) {
        const l = side * 4.48;
        const vertices = [], indices = [];
        for (let d = from; d <= to; d++) {
            if ((d - from) % 3 === 0 || d === to) {
                aligned(unit, wood, d, l + 0.08 * side, 0.36).scale.set(0.16, 0.82, 0.18);
                if (level.highDetail) aligned(fastener, steel, d, l - 0.034 * side, 0.64);
            }
            if ((d - from) % 9 === 0 || d === to) {
                aligned(unit, steel, d, l + 0.05 * side, 0.85).scale.set(0.1, 0.20, 0.04);
                reflector(d, l + 0.05 * side, 0.96);
            }
            if (d === from || d === to) {
                aligned(unit, steel, d, l - side * 0.027, 0.64).scale.set(0.154, 0.35, 0.08);
            }
            const { point, normal } = road.frame(d);
            for (const [j, [y, inset]] of profile.entries()) {
                const offset = l - side * inset;
                const n = vertices.length / 3;
                vertices.push(point.x + offset * normal.x, y, point.z + offset * normal.z);
                const prev = n - profile.length;
                if (j && d > from) indices.push(prev - 1, prev, n, prev - 1, n, n - 1);
            }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        const mat = steel.clone();
        mat.side = THREE.DoubleSide;
        mat.flatShading = true;
        group.add(new THREE.Mesh(geo, mat));
    }

    for (let d = 25; d < road.lengthMeters; d += 13) {
        if (rails.some(([from, to, side]) => side < 0 && d >= from - 3 && d <= to + 3)) continue;
        aligned(unit, ivory, d, -4.95, 0.51).scale.set(0.125, 1.12, 0.05);
        aligned(unit, charcoal, d, -4.95, 0.07).scale.set(0.14, 0.19, 0.075);
        reflector(d, -4.95, 0.93);
    }

    // Sloped cat's eyes fit in the gap between the double yellow lines.
    const stud = new THREE.CylinderGeometry(0.043, 0.082, 0.026, 4).rotateY(Math.PI / 4);
    for (let d = 5; d < road.lengthMeters; d += 8) {
        aligned(stud, charcoal, d, 0, 0.022);
        aligned(unit, amber, d, 0, 0.024).scale.set(0.069, 0.017, 0.103);
    }

    // Seat each wire on its own insulator even as the road turns back on itself.
    const pole = new THREE.CylinderGeometry(0.095, 0.16, 8.7, 9);
    const insulator = new THREE.CylinderGeometry(0.046, 0.069, 0.105, 8);
    const previous = new Map();
    for (let d = 37; d < road.lengthMeters; d += 38) {
        part(pole, wood, road.offset(d, 5.55, 4.3));
        beam(road.offset(d, 4.8, 8.15), road.offset(d, 6.3, 8.15), 0.1, 0.1, wood);
        for (const shift of [-0.58, 0.58]) {
            const l = 5.55 + shift;
            beam(road.offset(d, 5.55, 7.57), road.offset(d, l, 8.15), 0.045, 0.045, steel);
            part(insulator, ivory, road.offset(d, l, 8.25));
            const top = road.offset(d, l, 8.3);
            const start = previous.get(shift);
            if (start) {
                let last = start;
                for (let i = 1; i <= 12; i++) {
                    const t = i / 12;
                    const p = start.clone().lerp(top, t);
                    p.y -= 3.2 * t * (1 - t);
                    beam(last, p, 0.024, 0.024, charcoal);
                    last = p;
                }
            }
            previous.set(shift, top);
        }
    }
    level.mergeStaticObjects([group]);
}
