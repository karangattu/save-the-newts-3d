# Save the Newts 3D

Rescue California newts on the Limekiln Creek bend of Alma Bridge Road near Los Gatos. Follow the double yellow lines around the Lexington Reservoir inlet through moonlight, dusk and a rainstorm.

![Save the Newts 3D](assets/game_poster.png)

**Controls** · WASD to move · Mouse to look · F to toggle the flashlight · Walk up to a newt to rescue it

Run `npm ci` and `npm start` to play at [localhost:3000](http://localhost:3000). The web and Android builds use the same Three.js scene. Android APKs are on the [Releases](https://github.com/karangattu/save-the-newts-3d/releases) page.

## Why this bend?

The [Alma Bridge Road mortality study](https://www.openspace.org/sites/default/files/20211112%20FINAL%20HTH%20-%20Revised%20Alma%20Bridge%20Road-Related%20Newt%20Mortality%20Study%20Report%20sm.pdf#page=10) recorded 769 newts killed across two adjoining sections spanning Limekiln Creek in the 2018–19 survey. That was the highest combined raw count, and survey effort varied by section. [UC Davis mapped the northeastern hairpin as a recurring hotspot](https://roadecology.ucdavis.edu/sites/g/files/dgvnsk8611/files/files/CROS-CHIPs_Hotspots_2024_fin.pdf#page=22).

The playable stretch is an approximately 274-metre interpretation of the hairpin. [Google Maps](https://www.google.com/maps/@37.20048,-121.98080,18z/data=!3m1!1e3) and Street View at the [trailhead](https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=37.2001723,-121.9801521&heading=20) and [creek crossing](https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=37.20094,-121.97998&heading=310) informed the layout, markings, trail fence, turn advisory and guardrails. The game uses original geometry. Sightlines, sign positions, water level, newt size and crossing frequency are adjusted for play. The map and patrol are fictionalized. Learn about the real [newt passage project](https://www.openspace.org/what-we-do/projects/newt-passage).

## Terrain assets

The game bundles WebP versions of two CC0 diffuse textures from Poly Haven, [Asphalt 02 by Rob Tuytel](https://polyhaven.com/a/asphalt_02) and [Forest Floor by eye-candy.xyz](https://polyhaven.com/a/forest_floor). It generates the road markings, normals and roughness locally.
