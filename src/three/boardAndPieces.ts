import * as THREE from 'three';
import type { PlayerColor } from '../game/checkersEngine';
import {
  BOARD_THEMES,
  createBoardCoordinateTexture,
  createContactShadowTexture,
  createTableSurfaceTexture,
  createWoodTexture,
  type BoardTheme,
} from './texturesAndMaterials';

export const SQUARE_SIZE = 1.0;
export const BOARD_TOP_Y = 0.24;
export const TRAY_FLOOR_Y = 0.085;
export const PIECE_HEIGHT = 0.155;

export function squareToWorld(row: number, col: number): { x: number; z: number } {
  return {
    x: (col - 3.5) * SQUARE_SIZE,
    z: (row - 3.5) * SQUARE_SIZE,
  };
}

export function capturedSlotToWorld(
  color: PlayerColor,
  index: number
): { x: number; y: number; z: number } {
  // Captured crimson pieces sit in left tray (-5.35), ivory in right tray (+5.35)
  const sideX = color === 'crimson' ? -5.32 : 5.32;
  const colIdx = index % 2;
  const rowIdx = Math.floor(index / 2);
  const xOffset = (colIdx - 0.5) * 0.88;
  const zOffset = (rowIdx - 2.5) * 0.96;
  return {
    x: sideX + xOffset,
    y: TRAY_FLOOR_Y,
    z: zOffset,
  };
}

export interface BoardMaterialsBundle {
  frameMat: THREE.MeshStandardMaterial;
  plinthMat: THREE.MeshStandardMaterial;
  metalMat: THREE.MeshPhysicalMaterial;
  lightTileMat: THREE.MeshStandardMaterial;
  darkTileMat: THREE.MeshStandardMaterial;
  feltMat: THREE.MeshStandardMaterial;
  dispose: () => void;
  applyTheme: (theme: BoardTheme, maxAnisotropy: number) => void;
}

export function createBoardMaterials(
  initialTheme: BoardTheme,
  maxAnisotropy: number
): BoardMaterialsBundle {
  const palette = BOARD_THEMES[initialTheme];
  let lightTex = createWoodTexture(
    palette.lightTileBase,
    palette.lightTileGrain,
    maxAnisotropy,
    1
  );
  let darkTex = createWoodTexture(
    palette.darkTileBase,
    palette.darkTileGrain,
    maxAnisotropy,
    7
  );
  let frameTex = createWoodTexture(
    palette.frameColor,
    palette.frameAccent,
    maxAnisotropy,
    13
  );

  const frameMat = new THREE.MeshStandardMaterial({
    map: frameTex,
    roughness: 0.42,
    metalness: 0.05,
  });

  const plinthMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.frameAccent),
    roughness: 0.65,
    metalness: 0.05,
  });

  const metalMat = new THREE.MeshPhysicalMaterial({
    color: palette.metalColor,
    metalness: 0.92,
    roughness: 0.2,
    clearcoat: 0.4,
    clearcoatRoughness: 0.2,
  });

  const lightTileMat = new THREE.MeshStandardMaterial({
    map: lightTex,
    roughness: palette.lightRoughness,
    metalness: 0.03,
  });

  const darkTileMat = new THREE.MeshStandardMaterial({
    map: darkTex,
    roughness: palette.darkRoughness,
    metalness: 0.06,
  });

  const feltMat = new THREE.MeshStandardMaterial({
    color: palette.feltColor,
    roughness: 0.94,
    metalness: 0.0,
  });

  const applyTheme = (theme: BoardTheme, aniso: number) => {
    const next = BOARD_THEMES[theme];
    const nextLight = createWoodTexture(
      next.lightTileBase,
      next.lightTileGrain,
      aniso,
      1
    );
    const nextDark = createWoodTexture(
      next.darkTileBase,
      next.darkTileGrain,
      aniso,
      7
    );
    const nextFrame = createWoodTexture(
      next.frameColor,
      next.frameAccent,
      aniso,
      13
    );

    lightTex.dispose();
    darkTex.dispose();
    frameTex.dispose();

    lightTex = nextLight;
    darkTex = nextDark;
    frameTex = nextFrame;

    lightTileMat.map = lightTex;
    lightTileMat.roughness = next.lightRoughness;
    lightTileMat.needsUpdate = true;

    darkTileMat.map = darkTex;
    darkTileMat.roughness = next.darkRoughness;
    darkTileMat.needsUpdate = true;

    frameMat.map = frameTex;
    frameMat.needsUpdate = true;

    plinthMat.color.set(next.frameAccent);
    metalMat.color.setHex(next.metalColor);
    feltMat.color.setHex(next.feltColor);
  };

  const dispose = () => {
    lightTex.dispose();
    darkTex.dispose();
    frameTex.dispose();
    frameMat.dispose();
    plinthMat.dispose();
    metalMat.dispose();
    lightTileMat.dispose();
    darkTileMat.dispose();
    feltMat.dispose();
  };

  return {
    frameMat,
    plinthMat,
    metalMat,
    lightTileMat,
    darkTileMat,
    feltMat,
    dispose,
    applyTheme,
  };
}

export interface BuiltBoard {
  root: THREE.Group;
  squareMeshes: THREE.Mesh[];
  highlightMeshes: Map<string, THREE.Mesh>;
  dragReticle: THREE.Mesh;
  opponentRing: THREE.Mesh;
  materials: BoardMaterialsBundle;
  dispose: () => void;
}

export function buildCheckersBoard(
  theme: BoardTheme,
  maxAnisotropy: number,
  shadowTex: THREE.CanvasTexture
): BuiltBoard {
  const root = new THREE.Group();
  const materials = createBoardMaterials(theme, maxAnisotropy);
  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Studio tabletop surface extending into fog
  const tableTex = createTableSurfaceTexture(maxAnisotropy);
  const tableMat = new THREE.MeshStandardMaterial({
    map: tableTex,
    roughness: 0.88,
    metalness: 0.04,
  });
  const tableGeo = new THREE.CircleGeometry(36, 64);
  tableGeo.rotateX(-Math.PI / 2);
  const tableMesh = new THREE.Mesh(tableGeo, tableMat);
  tableMesh.position.y = -0.02;
  tableMesh.receiveShadow = true;
  root.add(tableMesh);
  disposables.push(tableTex, tableMat, tableGeo);

  // 2. Soft board contact shadow on the tabletop
  const boardShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const boardShadowGeo = new THREE.PlaneGeometry(14.5, 11.2);
  boardShadowGeo.rotateX(-Math.PI / 2);
  const boardShadow = new THREE.Mesh(boardShadowGeo, boardShadowMat);
  boardShadow.position.y = -0.005;
  root.add(boardShadow);
  disposables.push(boardShadowMat, boardShadowGeo);

  // 3. Lower stepped plinth & board bed
  const plinthGeo = new THREE.BoxGeometry(9.2, 0.12, 9.2);
  const plinthMesh = new THREE.Mesh(plinthGeo, materials.plinthMat);
  plinthMesh.position.y = 0.06;
  plinthMesh.castShadow = true;
  plinthMesh.receiveShadow = true;
  root.add(plinthMesh);
  disposables.push(plinthGeo);

  const bedGeo = new THREE.BoxGeometry(8.16, 0.14, 8.16);
  const bedMesh = new THREE.Mesh(bedGeo, materials.plinthMat);
  bedMesh.position.y = 0.15;
  bedMesh.receiveShadow = true;
  root.add(bedMesh);
  disposables.push(bedGeo);

  // 4. Four beveled hardwood outer rails
  const railLongGeo = new THREE.BoxGeometry(9.1, 0.25, 0.48);
  const railSideGeo = new THREE.BoxGeometry(0.48, 0.25, 8.14);
  disposables.push(railLongGeo, railSideGeo);

  const northRail = new THREE.Mesh(railLongGeo, materials.frameMat);
  northRail.position.set(0, 0.165, -4.31);
  northRail.castShadow = true;
  northRail.receiveShadow = true;
  root.add(northRail);

  const southRail = new THREE.Mesh(railLongGeo, materials.frameMat);
  southRail.position.set(0, 0.165, 4.31);
  southRail.castShadow = true;
  southRail.receiveShadow = true;
  root.add(southRail);

  const westRail = new THREE.Mesh(railSideGeo, materials.frameMat);
  westRail.position.set(-4.31, 0.165, 0);
  westRail.castShadow = true;
  westRail.receiveShadow = true;
  root.add(westRail);

  const eastRail = new THREE.Mesh(railSideGeo, materials.frameMat);
  eastRail.position.set(4.31, 0.165, 0);
  eastRail.castShadow = true;
  eastRail.receiveShadow = true;
  root.add(eastRail);

  // 5. Four brushed brass corner brackets
  const cornerGeo = new THREE.BoxGeometry(0.54, 0.262, 0.54);
  disposables.push(cornerGeo);
  const cornerOffsets = [
    [-4.31, -4.31],
    [4.31, -4.31],
    [-4.31, 4.31],
    [4.31, 4.31],
  ];
  for (const [cx, cz] of cornerOffsets) {
    const corner = new THREE.Mesh(cornerGeo, materials.metalMat);
    corner.position.set(cx, 0.165, cz);
    corner.castShadow = true;
    corner.receiveShadow = true;
    root.add(corner);
  }

  // 6. Recessed brass inner border strips around playing grid
  const inlayHGeo = new THREE.BoxGeometry(8.08, 0.015, 0.04);
  const inlayVGeo = new THREE.BoxGeometry(0.04, 0.015, 8.08);
  disposables.push(inlayHGeo, inlayVGeo);
  for (const zSign of [-1, 1]) {
    const strip = new THREE.Mesh(inlayHGeo, materials.metalMat);
    strip.position.set(0, BOARD_TOP_Y + 0.004, zSign * 4.03);
    root.add(strip);
  }
  for (const xSign of [-1, 1]) {
    const strip = new THREE.Mesh(inlayVGeo, materials.metalMat);
    strip.position.set(xSign * 4.03, BOARD_TOP_Y + 0.004, 0);
    root.add(strip);
  }

  // 7. 64 Individually Beveled Tiles
  const tileShape = new THREE.Shape();
  const hs = 0.472;
  tileShape.moveTo(-hs, -hs);
  tileShape.lineTo(hs, -hs);
  tileShape.lineTo(hs, hs);
  tileShape.lineTo(-hs, hs);
  tileShape.closePath();

  const tileGeo = new THREE.ExtrudeGeometry(tileShape, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelSegments: 2,
  });
  tileGeo.rotateX(-Math.PI / 2);
  disposables.push(tileGeo);

  const squareMeshes: THREE.Mesh[] = [];
  const highlightMeshes = new Map<string, THREE.Mesh>();

  const ringGeo = new THREE.RingGeometry(0.24, 0.34, 36);
  ringGeo.rotateX(-Math.PI / 2);
  disposables.push(ringGeo);

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const isDark = (row + col) % 2 === 1;
      const tileMat = isDark ? materials.darkTileMat : materials.lightTileMat;
      const tile = new THREE.Mesh(tileGeo, tileMat);
      const { x, z } = squareToWorld(row, col);
      tile.position.set(x, BOARD_TOP_Y - 0.044, z);
      tile.receiveShadow = true;
      tile.userData = { kind: 'square', row, col, isDark };
      root.add(tile);
      squareMeshes.push(tile);

      if (isDark) {
        const hlMat = new THREE.MeshBasicMaterial({
          color: 0x34d399,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        });
        const hlMesh = new THREE.Mesh(ringGeo, hlMat);
        hlMesh.position.set(x, BOARD_TOP_Y + 0.008, z);
        hlMesh.visible = false;
        hlMesh.userData = { kind: 'square', row, col, isDark: true };
        root.add(hlMesh);
        highlightMeshes.set(`${row},${col}`, hlMesh);
        disposables.push(hlMat);
      }
    }
  }

  // 8. Subtle Coordinate Labels (A-H, 1-8) along south and west rails
  const files = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const labelGeo = new THREE.PlaneGeometry(0.32, 0.32);
  labelGeo.rotateX(-Math.PI / 2);
  disposables.push(labelGeo);
  for (let i = 0; i < 8; i++) {
    const fTex = createBoardCoordinateTexture(files[i]);
    const fMat = new THREE.MeshBasicMaterial({
      map: fTex,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const fMesh = new THREE.Mesh(labelGeo, fMat);
    fMesh.position.set((i - 3.5) * SQUARE_SIZE, 0.292, 4.31);
    root.add(fMesh);

    const rTex = createBoardCoordinateTexture(String(8 - i));
    const rMat = new THREE.MeshBasicMaterial({
      map: rTex,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const rMesh = new THREE.Mesh(labelGeo, rMat);
    rMesh.position.set(-4.31, 0.292, (i - 3.5) * SQUARE_SIZE);
    root.add(rMesh);

    disposables.push(fTex, fMat, rTex, rMat);
  }

  // 9. Recessed Side Capture Trays (left & right flanks)
  const trayBaseGeo = new THREE.BoxGeometry(2.05, 0.08, 6.4);
  const trayFeltGeo = new THREE.PlaneGeometry(1.8, 6.0);
  trayFeltGeo.rotateX(-Math.PI / 2);
  const trayBorderLong = new THREE.BoxGeometry(2.05, 0.14, 0.14);
  const trayBorderSide = new THREE.BoxGeometry(0.14, 0.14, 6.4);
  disposables.push(trayBaseGeo, trayFeltGeo, trayBorderLong, trayBorderSide);

  for (const sideX of [-5.32, 5.32]) {
    const trayGroup = new THREE.Group();
    trayGroup.position.set(sideX, 0.04, 0);

    const base = new THREE.Mesh(trayBaseGeo, materials.frameMat);
    base.castShadow = true;
    base.receiveShadow = true;
    trayGroup.add(base);

    const felt = new THREE.Mesh(trayFeltGeo, materials.feltMat);
    felt.position.y = 0.043;
    felt.receiveShadow = true;
    trayGroup.add(felt);

    for (const zOff of [-3.13, 3.13]) {
      const lip = new THREE.Mesh(trayBorderLong, materials.frameMat);
      lip.position.set(0, 0.05, zOff);
      lip.castShadow = true;
      trayGroup.add(lip);
    }
    for (const xOff of [-0.955, 0.955]) {
      const lip = new THREE.Mesh(trayBorderSide, materials.frameMat);
      lip.position.set(xOff, 0.05, 0);
      lip.castShadow = true;
      trayGroup.add(lip);
    }

    root.add(trayGroup);
  }

  // 10. Drag landing reticle & opponent live hover ring
  const reticleGeo = new THREE.RingGeometry(0.36, 0.44, 40);
  reticleGeo.rotateX(-Math.PI / 2);
  const reticleMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const dragReticle = new THREE.Mesh(reticleGeo, reticleMat);
  dragReticle.visible = false;
  dragReticle.position.y = BOARD_TOP_Y + 0.012;
  root.add(dragReticle);

  const oppRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const opponentRing = new THREE.Mesh(reticleGeo, oppRingMat);
  opponentRing.visible = false;
  opponentRing.position.y = BOARD_TOP_Y + 0.011;
  root.add(opponentRing);

  disposables.push(reticleGeo, reticleMat, oppRingMat);

  return {
    root,
    squareMeshes,
    highlightMeshes,
    dragReticle,
    opponentRing,
    materials,
    dispose: () => {
      materials.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}

export interface PieceVisual {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  crownGroup: THREE.Group;
  shadowMesh: THREE.Mesh;
  hitMesh: THREE.Mesh;
  bodyMat: THREE.MeshPhysicalMaterial;
  rimMat: THREE.MeshStandardMaterial;
}

export interface SharedPieceAssets {
  createPieceVisual: (id: string, color: PlayerColor) => PieceVisual;
  dispose: () => void;
}

export function createSharedPieceAssets(
  shadowTex: THREE.CanvasTexture
): SharedPieceAssets {
  // Lathe profile for sculpted checker body (bottom-center pivot at y=0)
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.355, 0.0),
    new THREE.Vector2(0.388, 0.028),
    new THREE.Vector2(0.392, 0.056),
    new THREE.Vector2(0.376, 0.072),
    new THREE.Vector2(0.394, 0.092),
    new THREE.Vector2(0.39, 0.132),
    new THREE.Vector2(0.358, 0.155),
    new THREE.Vector2(0.285, 0.155),
    new THREE.Vector2(0.265, 0.128),
    new THREE.Vector2(0.16, 0.122),
    new THREE.Vector2(0.145, 0.136),
    new THREE.Vector2(0.0, 0.136),
  ];
  const bodyGeo = new THREE.LatheGeometry(profile, 44);
  bodyGeo.computeVertexNormals();

  // Outer raised grip rim ring (roughness contrast)
  const rimRingGeo = new THREE.TorusGeometry(0.32, 0.022, 12, 40);
  rimRingGeo.rotateX(Math.PI / 2);

  // Inner metallic inlay ring
  const inlayRingGeo = new THREE.TorusGeometry(0.215, 0.011, 10, 36);
  inlayRingGeo.rotateX(Math.PI / 2);

  // Crown base collar
  const crownCollarGeo = new THREE.CylinderGeometry(0.22, 0.25, 0.065, 32);
  // Crown flared ring
  const crownFlareGeo = new THREE.CylinderGeometry(0.245, 0.195, 0.07, 32);
  // Crown spire & orb
  const spireGeo = new THREE.ConeGeometry(0.036, 0.11, 12);
  const orbGeo = new THREE.SphereGeometry(0.024, 12, 12);
  const centerJewelGeo = new THREE.OctahedronGeometry(0.05, 0);

  // Contact shadow & simplified raycast cylinder
  const shadowGeo = new THREE.PlaneGeometry(0.92, 0.92);
  shadowGeo.rotateX(-Math.PI / 2);
  const hitGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 16);

  const goldCrownMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6b84c,
    metalness: 0.94,
    roughness: 0.18,
    clearcoat: 0.7,
    clearcoatRoughness: 0.15,
  });

  const silverInlayMat = new THREE.MeshStandardMaterial({
    color: 0xd6d2c8,
    metalness: 0.88,
    roughness: 0.24,
  });

  const brassInlayMat = new THREE.MeshStandardMaterial({
    color: 0xd9a84e,
    metalness: 0.9,
    roughness: 0.22,
  });

  const hitMat = new THREE.MeshBasicMaterial({ visible: false });

  const createPieceVisual = (id: string, color: PlayerColor): PieceVisual => {
    const group = new THREE.Group();
    const bodyGroup = new THREE.Group();
    group.add(bodyGroup);

    const isCrimson = color === 'crimson';

    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: isCrimson ? 0x8b1e24 : 0xebe3d2,
      roughness: isCrimson ? 0.26 : 0.32,
      metalness: 0.04,
      clearcoat: 0.55,
      clearcoatRoughness: 0.22,
    });

    const rimMat = new THREE.MeshStandardMaterial({
      color: isCrimson ? 0x5c1116 : 0xcbc0aa,
      roughness: 0.62,
      metalness: 0.02,
    });

    // 1. Sculpted lathe body
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyGroup.add(bodyMesh);

    // 2. Matte outer shoulder collar (contrasting roughness)
    const rimMesh = new THREE.Mesh(rimRingGeo, rimMat);
    rimMesh.position.y = 0.145;
    rimMesh.castShadow = true;
    bodyGroup.add(rimMesh);

    // 3. Metallic inner medallion inlay
    const inlayMesh = new THREE.Mesh(
      inlayRingGeo,
      isCrimson ? brassInlayMat : silverInlayMat
    );
    inlayMesh.position.y = 0.132;
    bodyGroup.add(inlayMesh);

    // 4. Sculpted King Crown sub-assembly (animated Y drop on promotion)
    const crownGroup = new THREE.Group();
    crownGroup.visible = false;
    crownGroup.position.y = PIECE_HEIGHT - 0.01;

    const collar = new THREE.Mesh(crownCollarGeo, bodyMat);
    collar.position.y = 0.032;
    collar.castShadow = true;
    crownGroup.add(collar);

    const flare = new THREE.Mesh(crownFlareGeo, goldCrownMat);
    flare.position.y = 0.088;
    flare.castShadow = true;
    crownGroup.add(flare);

    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const r = 0.205;
      const spire = new THREE.Mesh(spireGeo, goldCrownMat);
      spire.position.set(Math.cos(angle) * r, 0.165, Math.sin(angle) * r);
      spire.castShadow = true;
      crownGroup.add(spire);

      const orb = new THREE.Mesh(orbGeo, goldCrownMat);
      orb.position.set(Math.cos(angle) * r, 0.222, Math.sin(angle) * r);
      crownGroup.add(orb);
    }

    const centerJewel = new THREE.Mesh(centerJewelGeo, goldCrownMat);
    centerJewel.position.y = 0.145;
    crownGroup.add(centerJewel);

    bodyGroup.add(crownGroup);

    // 5. Contact shadow disc
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.y = 0.003;
    group.add(shadowMesh);

    // 6. Invisible raycast proxy
    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.position.y = 0.16;
    hitMesh.userData = { kind: 'piece', pieceId: id, color };
    group.add(hitMesh);

    return {
      group,
      bodyGroup,
      crownGroup,
      shadowMesh,
      hitMesh,
      bodyMat,
      rimMat,
    };
  };

  return {
    createPieceVisual,
    dispose: () => {
      bodyGeo.dispose();
      rimRingGeo.dispose();
      inlayRingGeo.dispose();
      crownCollarGeo.dispose();
      crownFlareGeo.dispose();
      spireGeo.dispose();
      orbGeo.dispose();
      centerJewelGeo.dispose();
      shadowGeo.dispose();
      hitGeo.dispose();
      goldCrownMat.dispose();
      silverInlayMat.dispose();
      brassInlayMat.dispose();
      hitMat.dispose();
    },
  };
}
