import * as THREE from 'three';

export const ROAD_WIDTH = 7.6;
export const SHOULDER = ROAD_WIDTH / 2 + 1.1;
export const NEWT_CROSSINGS = [[93, 1], [275, -1]]; // distance, side

// Metres in a local frame looking up the trailhead approach (-Z).
// The road wraps left around the inlet and returns down the quarry side.
// The extra pavement beyond the patrol limits gives traffic room to enter.
export class LimekilnRoad extends THREE.CatmullRomCurve3 {
    constructor() {
        super([
            [21, 130], [13, 106], [3, 81], [-3, 56], [-2, 34],
            [0, 0], [0, -19], [-3, -34], [-11, -46], [-23, -54],
            [-39, -56], [-55, -52], [-68, -42], [-78, -27],
            [-85, -6], [-91, 22], [-98, 46], [-110, 68], [-116, 96], [-115, 120]
        ].map(([x, z]) => new THREE.Vector3(x, 0, z)));
        this.arcLengthDivisions = 1000;
        this.lengthMeters = this.getLength();
        this.samples = Array.from({ length: Math.ceil(this.lengthMeters) + 1 },
            (_, i) => this.frame(Math.min(i, this.lengthMeters)));
        this.trailhead = this.nearest(0, 0).distance;
        this.start = this.trailhead - 64;
        this.end = this.lengthMeters - 75;
    }

    frame(distance) {
        const u = THREE.MathUtils.clamp(distance / this.lengthMeters, 0, 1);
        const tangent = this.getTangentAt(u);
        return {
            distance, point: this.getPointAt(u), tangent,
            normal: new THREE.Vector3(-tangent.z, 0, tangent.x)
        };
    }

    offset(distance, lateral, height = 0) {
        const { point, normal } = this.frame(distance);
        point.addScaledVector(normal, lateral);
        point.y = height;
        return point;
    }

    // Both arms share Z coordinates. Search the metre samples in the XZ plane.
    nearest(x, z) {
        let nearest, best = Infinity;
        for (const sample of this.samples) {
            const dx = x - sample.point.x, dz = z - sample.point.z;
            const d2 = dx * dx + dz * dz;
            if (d2 < best) {
                best = d2;
                nearest = sample;
            }
        }
        return nearest;
    }

    lateralAt(x, z, sample = this.nearest(x, z)) {
        return (x - sample.point.x) * sample.normal.x + (z - sample.point.z) * sample.normal.z;
    }

    heightAt(x, z) {
        const sample = this.nearest(x, z);
        return bankHeight(sample.distance, this.lateralAt(x, z, sample));
    }

    // Stay on the creek section, including enough bank to enter predator territory.
    constrain(position) {
        const sample = this.nearest(position.x, position.z);
        const distance = THREE.MathUtils.clamp(sample.distance, this.start, this.end);
        const lateral = this.lateralAt(position.x, position.z, sample);
        const side = THREE.MathUtils.clamp(lateral, -14, 19);
        if (distance !== sample.distance) {
            position.copy(this.offset(distance, side));
        } else if (lateral !== side) {
            position.addScaledVector(sample.normal, side - lateral);
        }
        return bankHeight(distance, side);
    }
}

export function bankHeight(distance, lateral) {
    // Gravel turnout, sloping drawdown zone and the cut into the canyon wall.
    if (lateral < 0) return -Math.max(0, -lateral - 6.5) * (0.32 + 0.06 * Math.sin(distance * 0.15));
    const rise = Math.max(0, lateral - 5.7);
    return rise * (0.58 + 0.10 * Math.sin(distance * 0.078) + 0.07 * Math.cos(distance * 0.18 + rise * 0.12));
}
