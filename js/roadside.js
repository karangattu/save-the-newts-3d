import * as THREE from 'three';
import { bankHeight } from './limekiln.js';

function signMaterial(level, width, height, draw) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb721';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = ctx.strokeStyle = '#131614';
    ctx.lineWidth = 12;
    ctx.strokeRect(14, 14, width - 28, height - 28);
    draw(ctx);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = level.getMaxAnisotropy();
    level._levelTextures.push(map);
    return new THREE.MeshStandardMaterial({
        map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.04, roughness: 0.65
    });
}

export function buildRoadside(level) {
    const road = level.roadCurve;
    const start = level.levelObjects.length;
    const group = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0xabb1af, roughness: 0.36, metalness: 0.68, envMap: level.scene.environment });
    const wood = new THREE.MeshStandardMaterial({ color: 0x80543a, roughness: 0.9, envMap: level.scene.environment });
    const cable = new THREE.MeshBasicMaterial({ color: 0x101419 });
    const ivory = new THREE.MeshStandardMaterial({ color: 0xe1d9c8, roughness: 0.8, envMap: level.scene.environment });
    const amber = new THREE.MeshStandardMaterial({ color: 0xffbf44, emissive: 0xff8a17, emissiveIntensity: 0.2 });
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

    const turn = signMaterial(level, 512, 512, ctx => {
        ctx.translate(256, 256);
        ctx.rotate(Math.PI / 4);
        ctx.fill(new Path2D('M42 176 V-22 H-53 V46 L-185 -63 -53 -172 V-103 H121 V176 Z'));
    });
    const advisory = signMaterial(level, 512, 440, ctx => {
        ctx.font = 'bold 278px Arial';
        ctx.fillText('15', 256, 258);
        ctx.font = 'bold 115px Arial';
        ctx.fillText('M P H', 256, 387);
    });
    const trail = signMaterial(level, 768, 260, ctx => {
        ctx.fillStyle = '#533821';
        ctx.fillRect(0, 0, 768, 260);
        ctx.fillStyle = ctx.strokeStyle = '#fff1ca';
        ctx.lineWidth = 6;
        ctx.strokeRect(12, 12, 744, 236);
        ctx.font = 'bold 87px Arial';
        ctx.fillText('Limekiln Trail', 335, 120);
        ctx.font = 'bold 51px Arial';
        ctx.fillText('ALMA BRIDGE RD', 337, 198);
        ctx.fill(new Path2D('M630 118 H689 V89 L730 130 689 171 V142 H630 Z'));
    });
    function panel(d, l, height, w, h, mat, rotation = 0) {
        const { tangent } = road.frame(d);
        const center = road.offset(d, l, height + bankHeight(d, l));
        const yaw = Math.atan2(-tangent.x, -tangent.z) - 0.18;
        const back = part(unit, steel, center);
        back.scale.set(w, h, 0.025);
        back.rotation.set(0, yaw, rotation, 'YXZ');
        back.translateZ(0.11);
        const front = part(new THREE.PlaneGeometry(w, h), mat, center);
        front.rotation.copy(back.rotation);
        front.translateZ(0.125);
    }
    const turnAt = road.trailhead + 12;
    post(turnAt, 4.65, 2.22, 0.07, steel);
    panel(turnAt, 4.65, 2.1, 0.87, 0.87, turn, Math.PI / 4);
    panel(turnAt, 4.65, 1.16, 0.64, 0.55, advisory);
    post(140, 5.35, 1.8, 0.16, wood);
    panel(140, 5.35, 1.56, 1.65, 0.56, trail);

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

    // Folded W-beam rails on the two sides of the Limekiln Creek crossing.
    for (const [from, to, side] of [[161, 220, -1], [174, 206, 1], [79, 104, -1]]) {
        const profile = [[0.79, 0], [0.73, 0.09], [0.64, 0.03], [0.55, 0.09], [0.49, 0]];
        const vertices = [], indices = [];
        for (let d = from; d <= to; d++) {
            const l = side * 4.48;
            if ((d - from) % 3 === 0) post(d, l + 0.1 * side, 0.77, 0.16, wood);
            for (let j = 0; j < profile.length; j++) {
                const [y, inset] = profile[j];
                const n = vertices.length / 3;
                vertices.push(...road.offset(d, l - side * inset, y).toArray());
                if (j && d > from) indices.push(n - 6, n - 5, n, n - 6, n, n - 1);
            }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        const mat = steel.clone();
        mat.side = THREE.DoubleSide;
        const rail = new THREE.Mesh(geo, mat);
        rail.castShadow = level.highDetail;
        level.scene.add(rail);
        level.levelObjects.push(rail);
    }

    for (let d = 25; d < road.lengthMeters; d += 13) {
        post(d, -4.95, 1.04, 0.09, ivory);
        const reflector = part(unit, amber, road.offset(d, -4.95, 0.92));
        reflector.scale.set(0.1, 0.12, 0.1);
    }
    for (let d = 5; d < road.lengthMeters; d += 8) {
        part(unit, amber, road.offset(d, 0, 0.022)).scale.set(0.085, 0.024, 0.085);
    }

    // The utility line tracks the cut bank and sags slightly between spans.
    let previous;
    for (let d = 28; d < road.lengthMeters; d += 38) {
        const top = road.offset(d, 5.55, 8.4);
        part(new THREE.CylinderGeometry(0.095, 0.16, 8.7, 9), wood, road.offset(d, 5.55, 4.34));
        beam(road.offset(d, 4.8, 8.15), road.offset(d, 6.3, 8.15), 0.1, 0.1, wood);
        if (previous) {
            for (const shift of [-0.58, 0.58]) {
                let last;
                for (let i = 0; i <= 12; i++) {
                    const t = i / 12;
                    const p = previous.clone().lerp(top, t);
                    p.y -= 3.2 * t * (1 - t);
                    p.x += shift;
                    if (last) beam(last, p, 0.024, 0.024, cable);
                    last = p;
                }
            }
        }
        previous = top;
    }
    for (const [d, side] of [[93, 1], [275, -1]]) {
        const pos = road.offset(d, side * 4.8);
        const tangent = road.frame(d).tangent;
        level.createNewtCrossingSign(pos.x, pos.z, Math.atan2(-side * tangent.x, -side * tangent.z));
    }
    level.mergeStaticObjects([...level.levelObjects.splice(start), group]);
}
