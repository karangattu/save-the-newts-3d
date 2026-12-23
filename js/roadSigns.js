import * as THREE from 'three';
import { NEWT_CROSSINGS } from './limekiln.js';

function artwork(level, width, height, draw) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.textAlign = 'center';
    draw(ctx);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = level.getMaxAnisotropy();
    level._levelTextures.push(map);
    return map;
}

function warning(level, height, draw) {
    return artwork(level, 512, height, ctx => {
        ctx.fillStyle = '#ffb514';
        ctx.fillRect(0, 0, 512, height);
        ctx.fillStyle = ctx.strokeStyle = '#0c0b09';
        ctx.lineWidth = height < 200 ? 10 : 15;
        ctx.beginPath();
        ctx.roundRect(17, 17, 478, height - 34, 19);
        ctx.stroke();
        if (height === 512) {
            // Keep the symbol upright when the square plate is turned 45 degrees.
            ctx.translate(256, 256);
            ctx.rotate(Math.PI / 4);
        }
        draw(ctx);
    });
}

export function newtCrossingTexture(level) {
    return warning(level, 512, ctx => {
        // A sinuous tail, broad head and splayed toes in a single ink silhouette.
        ctx.fill(new Path2D(`M-252 -12 C-174 -65 -146 89 -58 10
            C5 -47 42 -24 87 -48 C113 -83 183 -72 211 -35
            C227 -10 184 13 145 14 Q121 14 100 6
            C41 -4 15 89 -89 81 C-175 75 -179 -18 -252 -12Z`));
        ctx.lineCap = ctx.lineJoin = 'round';
        ctx.lineWidth = 23;
        ctx.stroke(new Path2D(`M55 -13 L16 -73 L48 -121 M66 0 L118 39 L99 91
            M-59 36 L-85 -25 L-64 -78 M-28 55 L-8 113 L-45 150`));
        ctx.lineWidth = 10;
        for (const [x, y, angle] of [[48,-121,-1], [99,91,1.9], [-64,-78,-1.2], [-45,150,2.4]]) {
            for (const a of [-1, 0, 1]) {
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x + 26 * Math.cos(angle + a), y + 26 * Math.sin(angle + a));
                ctx.stroke();
            }
        }
        ctx.fillStyle = '#ffb514';
        ctx.beginPath();
        ctx.arc(158, -44, 10, 0, Math.PI * 2);
        ctx.fill();
    });
}

function trailTexture(level) {
    return artwork(level, 1024, 320, ctx => {
        const cream = '#fff0c7';
        ctx.fillStyle = '#103630';
        ctx.fillRect(0, 0, 1024, 320);
        ctx.strokeStyle = cream;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.roundRect(16, 16, 992, 288, 22);
        ctx.stroke();

        // A sunset above the ridgeline, with a trail winding up between the pines.
        ctx.save();
        ctx.beginPath();
        ctx.arc(161, 160, 104, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = '#de8937';
        ctx.fillRect(55, 54, 212, 212);
        ctx.fillStyle = cream;
        ctx.beginPath();
        ctx.arc(188, 124, 39, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#547568';
        ctx.fill(new Path2D('M45 126 L78 114 L154 160 L225 120 L272 141 V270 H45Z'));
        ctx.fillStyle = '#103630';
        ctx.fill(new Path2D(`M55 148 L110 173 L104 151 H114 L105 133
            L127 84 L148 133 H140 L151 151 H141 L153 176
            L183 176 L215 162 L208 162 L222 135 L236 160 L265 142 V270 H55Z`));
        ctx.fillStyle = cream;
        ctx.fill(new Path2D('M105 267 C122 216 249 217 159 180 C290 215 161 227 176 267Z'));
        ctx.restore();
        ctx.beginPath();
        ctx.arc(161, 160, 104, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = cream;
        ctx.font = 'bold 100px Arial';
        ctx.fillText('Limekiln Trail', 560, 155, 537);
        ctx.font = 'bold 43px Arial';
        ctx.fillText('ALMA BRIDGE RD', 560, 234);
        ctx.fill(new Path2D('M848 142 H910 V97 L974 160 910 223 V178 H848Z'));
    });
}

// Build solid plates behind single-sided printed faces. ShapeGeometry uses
// local metres as UVs, so fit the print to the rounded outline explicitly.
function plate(parent, y, width, height, map, backing, { diamond = false, timber = false } = {}) {
    const depth = timber ? 0.075 : 0.014;
    const radius = timber ? 0.06 : 0.033;
    const outline = new THREE.Shape();
    const x = width / 2, h = height / 2;
    outline.moveTo(-x + radius, -h);
    outline.lineTo(x - radius, -h);
    outline.quadraticCurveTo(x, -h, x, -h + radius);
    outline.lineTo(x, h - radius);
    outline.quadraticCurveTo(x, h, x - radius, h);
    outline.lineTo(-x + radius, h);
    outline.quadraticCurveTo(-x, h, -x, h - radius);
    outline.lineTo(-x, -h + radius);
    outline.quadraticCurveTo(-x, -h, -x + radius, -h);
    const rim = timber ? 0.017 : 0.004;
    const board = new THREE.Mesh(new THREE.ExtrudeGeometry(outline, {
        depth, bevelSize: rim, bevelThickness: rim, bevelSegments: 1, curveSegments: 4
    }), backing);
    board.position.set(0, y, (timber ? 0.09 : 0.035) + rim);
    if (diamond) board.rotation.z = Math.PI / 4;
    parent.add(board);

    const surface = new THREE.ShapeGeometry(outline, 4);
    const uv = surface.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) / width + 0.5, uv.getY(i) / height + 0.5);
    }
    // Matte ink keeps the symbol legible in the flashlight's central hotspot.
    const face = new THREE.Mesh(surface, new THREE.MeshLambertMaterial({
        map, color: 0x858585, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.065
    }));
    face.position.z = depth + rim + 0.001;
    board.add(face);
    return board.position.z + face.position.z;
}

export function buildSigns(level, group, steel, wood) {
    const road = level.roadCurve;
    const bolt = new THREE.CylinderGeometry(0.014, 0.017, 0.012, 6).rotateX(Math.PI / 2);
    function mount(d, lateral, side, timber = false) {
        const sign = new THREE.Group();
        const { tangent } = road.frame(d);
        sign.rotation.y = Math.atan2(-side * tangent.x, -side * tangent.z) - 0.18;
        sign.position.copy(road.offset(d, lateral));
        group.add(sign);
        const support = timber ? new THREE.BoxGeometry(0.15, 1.94, 0.18) : new THREE.BoxGeometry(0.07, 2.65, 0.07);
        for (const x of timber ? [-0.78, 0.78] : [0]) {
            const post = new THREE.Mesh(support, timber ? wood : steel);
            post.position.set(x, timber ? 0.92 : 1.275, 0);
            sign.add(post);
        }
        return sign;
    }
    function fasten(sign, x, y, z) {
        const head = new THREE.Mesh(bolt, steel);
        head.position.set(x, y, z);
        sign.add(head);
    }

    const turn = warning(level, 512, ctx => {
        ctx.fill(new Path2D('M42 176 V-22 H-53 V46 L-185 -63 -53 -172 V-103 H121 V176 Z'));
    });
    const advisory = warning(level, 440, ctx => {
        ctx.font = 'bold 278px Arial';
        ctx.fillText('15', 256, 258);
        ctx.font = 'bold 115px Arial';
        ctx.fillText('M P H', 256, 387);
    });
    const crossing = level.getNewtCrossingSignTexture();
    const label = warning(level, 160, ctx => {
        ctx.font = 'bold 72px Arial';
        ctx.fillText('NEWT XING', 256, 106, 408);
    });
    function warningPanels(symbol, plaque, y, width, height) {
        const sign = new THREE.Group();
        const z = plate(sign, 2.12, 0.86, 0.86, symbol, steel, { diamond: true });
        for (const y of [1.68, 2.56]) fasten(sign, 0, y, z);
        plate(sign, y, width, height, plaque, steel);
        return sign;
    }
    mount(road.trailhead + 12, 4.65, 1).add(warningPanels(turn, advisory, 1.16, 0.64, 0.55));

    // Players patrol in both directions. Rotate a second set of panels around
    // the post so the text reads forwards on the return walk.
    const panels = warningPanels(crossing, label, 1.32, 0.76, 0.238);
    for (const [d, side] of NEWT_CROSSINGS) {
        const sign = mount(d, side * 4.8, side);
        sign.add(panels.clone(), panels.clone().rotateY(Math.PI));
    }

    const trail = mount(140, 5.35, 1, true);
    const front = plate(trail, 1.56, 2.08, 0.65, trailTexture(level), wood, { timber: true });
    for (const x of [-0.78, 0.78]) {
        for (const y of [1.305, 1.815]) fasten(trail, x, y, front);
    }
}
