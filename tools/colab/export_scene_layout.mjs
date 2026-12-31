import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LAMP_POSITIONS,
  ROAD_BOUNDS,
  SAFE_ZONES,
  STATIC_COLLIDERS,
  TREE_COORDS,
} from '../../src/game/constants.ts';
import { OPEN_WORLD_STATIC_EXTRA } from '../../src/game/districts.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.join(__dirname, 'scene_layout.json');

const coreColliders = STATIC_COLLIDERS.filter((b) => !b.tankOnly).map((b) => ({
  id: b.id,
  minX: b.minX,
  maxX: b.maxX,
  minZ: b.minZ,
  maxZ: b.maxZ,
  height: b.height,
  kind: b.kind ?? 'prop',
}));

const openWorldExtras = OPEN_WORLD_STATIC_EXTRA.filter((b) => !b.tankOnly).map((b) => ({
  id: b.id,
  minX: b.minX,
  maxX: b.maxX,
  minZ: b.minZ,
  maxZ: b.maxZ,
  height: b.height,
  kind: b.kind ?? 'prop',
}));

const layout = {
  schemaVersion: 1,
  coordinateSystem: {
    source: 'three_js_y_up_meters',
    blenderMapping: 'blender_xyz = (three_x, -three_z, three_y)',
    groundUvNote: 'Top-down image row 0 = North (minZ), col 0 = West (minX)',
  },
  bakeRegions: {
    core: {
      minX: -78,
      maxX: 78,
      minZ: -48,
      maxZ: 58,
      aoResolution: 2048,
      giResolution: 1024,
      aoDistance: 6.5,
      yOffsetAo: 0.031,
      yOffsetGi: 0.032,
    },
    openWorld: {
      minX: -152,
      maxX: 152,
      minZ: -46,
      maxZ: 154,
      aoResolution: 2048,
      aoDistance: 8.5,
      yOffsetAo: -0.008,
    },
  },
  lightingPresets: {
    morning: { sunOffset: [52, 42, 34], hdri: 'public/cinema/hdri/morning.hdr', sunStrength: 3.4 },
    dusk: { sunOffset: [-58, 19, -16], hdri: 'public/cinema/hdri/dusk.hdr', sunStrength: 2.2 },
    night: { sunOffset: [25, 48, 22], hdri: 'public/cinema/hdri/night.hdr', sunStrength: 0.8 },
  },
  roadBounds: { ...ROAD_BOUNDS },
  lampPositions: LAMP_POSITIONS.map(([x, z]) => ({ x, z })),
  treeCoords: TREE_COORDS.map(([x, z]) => ({ x, z })),
  underpasses: SAFE_ZONES.filter((z) => z.kind === 'underpass').map((z) => ({
    id: z.id,
    x: z.x,
    z: z.z,
  })),
  coreColliders,
  openWorldExtras,
};

fs.writeFileSync(outPath, `${JSON.stringify(layout, null, 2)}\n`, 'utf8');
console.log(
  `Wrote ${path.relative(process.cwd(), outPath)}: ${coreColliders.length} core boxes, ${openWorldExtras.length} open-world boxes, ${layout.lampPositions.length} lamps, ${layout.treeCoords.length} trees`,
);
