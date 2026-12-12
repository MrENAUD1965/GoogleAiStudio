import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  CheckersGameState,
  LegalMove,
  MoveRecord,
  PlayerColor,
} from '../game/checkersEngine';
import {
  BOARD_TOP_Y,
  PIECE_HEIGHT,
  buildCheckersBoard,
  capturedSlotToWorld,
  createSharedPieceAssets,
  squareToWorld,
  type BuiltBoard,
  type PieceVisual,
} from './boardAndPieces';
import { soundEngine } from './soundEffects';
import {
  createContactShadowTexture,
  type BoardTheme,
} from './texturesAndMaterials';

export type CameraPreset = 'angled' | 'overhead' | 'cinematic';

interface PiecePhysicsState {
  id: string;
  color: PlayerColor;
  isKing: boolean;
  isCaptured: boolean;
  visual: PieceVisual;

  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;

  targetX: number;
  targetY: number;
  targetZ: number;

  pitch: number;
  roll: number;
  yaw: number;
  vPitch: number;
  vRoll: number;
  vYaw: number;

  scaleY: number;
  vScaleY: number;

  crownY: number;
  vCrownY: number;
  crownDropActive: boolean;

  // Ballistic arc move
  flightActive: boolean;
  flightElapsed: number;
  flightDuration: number;
  startX: number;
  startY: number;
  startZ: number;
  apexHeight: number;
  isCaptureHop: boolean;
  didTriggerLandSound: boolean;
}

interface RippleEffect {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  duration: number;
}

export interface SceneInteractionCallbacks {
  onSelectPiece: (pieceId: string | null) => void;
  onAttemptMove: (pieceId: string, toRow: number, toCol: number) => void;
  onHoverSquareOrPiece: (
    pieceId: string | null,
    row: number | null,
    col: number | null
  ) => void;
  onContextLostChange?: (lost: boolean) => void;
}

// Reusable module-scope math helpers (zero GC inside render loop)
const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(BOARD_TOP_Y + 0.16));
const _planeHit = new THREE.Vector3();
const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3(0, 0.2, 0);

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class CheckersSceneController {
  private container: HTMLElement;
  private callbacks: SceneInteractionCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private clock = new THREE.Clock();

  private board: BuiltBoard;
  private shadowTex: THREE.CanvasTexture;
  private pieceAssets: ReturnType<typeof createSharedPieceAssets>;
  private pieceStates = new Map<string, PiecePhysicsState>();
  private pieceHitMeshes: THREE.Mesh[] = [];
  private ripples: RippleEffect[] = [];

  private frameId = 0;
  private disposed = false;

  // Game & interaction state refs
  private gameState: CheckersGameState | null = null;
  private legalMoves: LegalMove[] = [];
  private canLocalInteract = true;
  private selectedPieceId: string | null = null;
  private hoveredPieceId: string | null = null;
  private draggingPieceId: string | null = null;
  private dragStartClient = { x: 0, y: 0 };
  private hasMovedDuringDrag = false;
  private dragTargetXZ = { x: 0, z: 0 };
  private snapDest: { row: number; col: number } | null = null;

  // Camera transition state
  private cameraAnimating = false;
  private desiredCamPos = new THREE.Vector3(0, 8.6, 8.2);
  private desiredCamLook = new THREE.Vector3(0, 0.15, 0);
  private currentPreset: CameraPreset = 'angled';
  private perspectiveSide: PlayerColor = 'crimson';

  constructor(
    container: HTMLElement,
    initialTheme: BoardTheme,
    callbacks: SceneInteractionCallbacks
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    // Scene & Fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x121110);
    this.scene.fog = new THREE.FogExp2(0x121110, 0.022);

    // Studio Environment Reflections (PMREM + RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    pmrem.dispose();

    // Camera
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    this.camera.position.copy(this.desiredCamPos);
    this.camera.lookAt(this.desiredCamLook);

    // Orbit Controls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 6.2;
    this.controls.maxDistance = 17.5;
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.target.copy(this.desiredCamLook);
    this.controls.addEventListener('start', () => {
      this.cameraAnimating = false;
    });

    // 3-Point Studio Lighting Rig
    const hemi = new THREE.HemisphereLight(0xcbd8f0, 0x2c221a, 0.65);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.15);
    keyLight.position.set(5.5, 11.5, 6.2);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 28;
    const d = 7.4;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x9bc0ff, 0.85);
    rimLight.position.set(-7, 6.5, -7.5);
    this.scene.add(rimLight);

    // Board & Piece Assets
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.shadowTex = createContactShadowTexture();
    this.board = buildCheckersBoard(initialTheme, maxAniso, this.shadowTex);
    this.scene.add(this.board.root);
    this.pieceAssets = createSharedPieceAssets(this.shadowTex);

    // Impact Ripple Pool
    const rippleGeo = new THREE.RingGeometry(0.32, 0.44, 36);
    rippleGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const mesh = new THREE.Mesh(rippleGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.ripples.push({ mesh, mat, active: false, age: 0, duration: 0.48 });
    }

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.startLoop();
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('resize', this.onResize);
    dom.addEventListener('webglcontextlost', this.onContextLost);
    dom.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLostChange?.(true);
  };

  private onContextRestored = (): void => {
    this.callbacks.onContextLostChange?.(false);
  };

  public resize(): void {
    this.onResize();
  }

  private onResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 240);
    const height = Math.max(this.container.clientHeight, 240);
    this.camera.aspect = width / height;
    // Adjust FOV subtly on narrow portrait phones so the 8x8 board & side trays fit comfortably
    this.camera.fov = width < height ? Math.min(58, 42 * (height / width) * 0.72) : 42;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private updateNdc(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  }

  private getMovablePieceIds(): Set<string> {
    const ids = new Set<string>();
    for (const m of this.legalMoves) ids.add(m.pieceId);
    return ids;
  }

  private getValidMovesForSelected(): LegalMove[] {
    if (!this.selectedPieceId) return [];
    return this.legalMoves.filter((m) => m.pieceId === this.selectedPieceId);
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!this.canLocalInteract || !this.gameState || this.gameState.winner) return;

    this.updateNdc(e.clientX, e.clientY);
    _raycaster.setFromCamera(_ndc, this.camera);

    // 1. Check if clicking a movable piece
    const pieceHits = _raycaster.intersectObjects(this.pieceHitMeshes, false);
    if (pieceHits.length > 0) {
      const hitId = String(pieceHits[0].object.userData.pieceId || '');
      const movableIds = this.getMovablePieceIds();
      if (movableIds.has(hitId)) {
        this.controls.enabled = false;
        this.draggingPieceId = hitId;
        this.dragStartClient.x = e.clientX;
        this.dragStartClient.y = e.clientY;
        this.hasMovedDuringDrag = false;

        if (this.selectedPieceId !== hitId) {
          this.selectedPieceId = hitId;
          this.callbacks.onSelectPiece(hitId);
          this.refreshBoardHighlights();
          soundEngine.playPickup();
        }

        const ps = this.pieceStates.get(hitId);
        if (ps) {
          this.dragTargetXZ.x = ps.x;
          this.dragTargetXZ.z = ps.z;
        }
        return;
      }
    }

    // 2. Check if clicking a highlighted legal destination square
    if (this.selectedPieceId) {
      const squareHits = _raycaster.intersectObjects(this.board.squareMeshes, false);
      if (squareHits.length > 0) {
        const { row, col } = squareHits[0].object.userData as {
          row: number;
          col: number;
        };
        const valid = this.getValidMovesForSelected().find(
          (m) => m.toRow === row && m.toCol === col
        );
        if (valid) {
          this.callbacks.onAttemptMove(this.selectedPieceId, row, col);
          return;
        }
      }
      // Clicked elsewhere -> deselect (unless mid-chain jump)
      if (!this.gameState.chainPieceId) {
        this.selectedPieceId = null;
        this.callbacks.onSelectPiece(null);
        this.refreshBoardHighlights();
      }
    }
  };

  private lastHoverEmit = 0;

  private onPointerMove = (e: PointerEvent): void => {
    this.updateNdc(e.clientX, e.clientY);
    _raycaster.setFromCamera(_ndc, this.camera);

    if (this.draggingPieceId) {
      const distMoved = Math.hypot(
        e.clientX - this.dragStartClient.x,
        e.clientY - this.dragStartClient.y
      );
      if (distMoved > 8) {
        this.hasMovedDuringDrag = true;
      }

      if (_raycaster.ray.intersectPlane(_boardPlane, _planeHit)) {
        this.dragTargetXZ.x = THREE.MathUtils.clamp(_planeHit.x, -4.4, 4.4);
        this.dragTargetXZ.z = THREE.MathUtils.clamp(_planeHit.z, -4.4, 4.4);

        // Find nearest legal destination square for snappy landing reticle
        const validMoves = this.getValidMovesForSelected();
        let bestMove: LegalMove | null = null;
        let bestDist = 0.92;
        for (const m of validMoves) {
          const w = squareToWorld(m.toRow, m.toCol);
          const d = Math.hypot(w.x - this.dragTargetXZ.x, w.z - this.dragTargetXZ.z);
          if (d < bestDist) {
            bestDist = d;
            bestMove = m;
          }
        }
        if (bestMove) {
          this.snapDest = { row: bestMove.toRow, col: bestMove.toCol };
          const w = squareToWorld(bestMove.toRow, bestMove.toCol);
          this.board.dragReticle.position.set(w.x, BOARD_TOP_Y + 0.014, w.z);
          this.board.dragReticle.visible = true;
        } else {
          this.snapDest = null;
          this.board.dragReticle.visible = false;
        }
      }
      return;
    }

    // Throttled hover raycast for desktop feedback & multiplayer cursor sync
    const now = performance.now();
    if (now - this.lastHoverEmit < 45) return;
    this.lastHoverEmit = now;

    if (!this.canLocalInteract || !this.gameState || this.gameState.winner) {
      this.hoveredPieceId = null;
      this.renderer.domElement.style.cursor = 'grab';
      return;
    }

    const movableIds = this.getMovablePieceIds();
    const pieceHits = _raycaster.intersectObjects(this.pieceHitMeshes, false);
    if (pieceHits.length > 0) {
      const pid = String(pieceHits[0].object.userData.pieceId || '');
      if (movableIds.has(pid)) {
        this.hoveredPieceId = pid;
        this.renderer.domElement.style.cursor = 'pointer';
        const piece = this.gameState.pieces.find((p) => p.id === pid);
        this.callbacks.onHoverSquareOrPiece(
          pid,
          piece?.row ?? null,
          piece?.col ?? null
        );
        return;
      }
    }

    this.hoveredPieceId = null;
    if (this.selectedPieceId) {
      const sqHits = _raycaster.intersectObjects(this.board.squareMeshes, false);
      if (sqHits.length > 0) {
        const { row, col } = sqHits[0].object.userData as {
          row: number;
          col: number;
        };
        const isDest = this.getValidMovesForSelected().some(
          (m) => m.toRow === row && m.toCol === col
        );
        this.renderer.domElement.style.cursor = isDest ? 'pointer' : 'grab';
        this.callbacks.onHoverSquareOrPiece(this.selectedPieceId, row, col);
        return;
      }
    }

    this.renderer.domElement.style.cursor = 'grab';
    this.callbacks.onHoverSquareOrPiece(this.selectedPieceId, null, null);
  };

  private onPointerUp = (): void => {
    this.controls.enabled = true;
    this.board.dragReticle.visible = false;

    if (!this.draggingPieceId) return;
    const pid = this.draggingPieceId;
    this.draggingPieceId = null;

    if (this.hasMovedDuringDrag && this.snapDest) {
      const { row, col } = this.snapDest;
      this.snapDest = null;
      this.callbacks.onAttemptMove(pid, row, col);
    } else {
      this.snapDest = null;
    }
  };

  public setBoardTheme(theme: BoardTheme): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.board.materials.applyTheme(theme, maxAniso);
  }

  public setCameraPreset(preset: CameraPreset, side?: PlayerColor): void {
    this.currentPreset = preset;
    if (side) this.perspectiveSide = side;

    const sign = this.perspectiveSide === 'crimson' ? 1 : -1;
    if (preset === 'overhead') {
      this.desiredCamPos.set(0, 12.2, 0.65 * sign);
      this.desiredCamLook.set(0, 0, 0);
    } else if (preset === 'cinematic') {
      this.desiredCamPos.set(4.8 * sign, 4.9, 8.8 * sign);
      this.desiredCamLook.set(0, 0.25, 0);
    } else {
      this.desiredCamPos.set(0, 8.6, 8.2 * sign);
      this.desiredCamLook.set(0, 0.15, 0);
    }
    this.cameraAnimating = true;
  }

  public setOpponentHover(row: number | null, col: number | null): void {
    if (row === null || col === null) {
      this.board.opponentRing.visible = false;
      return;
    }
    const { x, z } = squareToWorld(row, col);
    this.board.opponentRing.position.set(x, BOARD_TOP_Y + 0.011, z);
    this.board.opponentRing.visible = true;
  }

  public setSelectedPieceId(pieceId: string | null): void {
    this.selectedPieceId = pieceId;
    this.refreshBoardHighlights();
  }

  public syncState(
    nextState: CheckersGameState,
    legalMoves: LegalMove[],
    canInteract: boolean,
    lastMove?: MoveRecord
  ): void {
    const prevIds = new Set(this.pieceStates.keys());
    this.gameState = nextState;
    this.legalMoves = legalMoves;
    this.canLocalInteract = canInteract;

    if (nextState.chainPieceId) {
      this.selectedPieceId = nextState.chainPieceId;
    } else if (
      this.selectedPieceId &&
      !legalMoves.some((m) => m.pieceId === this.selectedPieceId)
    ) {
      this.selectedPieceId = null;
    }

    // Ensure all active and captured pieces have visuals & physics state
    const activeMap = new Map(nextState.pieces.map((p) => [p.id, p]));
    const capturedMap = new Map(nextState.captured.map((c) => [c.id, c]));

    // Initial spawn check (reset if board was cleared/restarted)
    const isFreshReset =
      nextState.moveCount === 0 &&
      nextState.history.length === 0 &&
      prevIds.size > 0;

    for (const p of nextState.pieces) {
      const world = squareToWorld(p.row, p.col);
      let ps = this.pieceStates.get(p.id);
      if (!ps) {
        const visual = this.pieceAssets.createPieceVisual(p.id, p.color);
        visual.group.position.set(world.x, BOARD_TOP_Y, world.z);
        this.scene.add(visual.group);
        this.pieceHitMeshes.push(visual.hitMesh);
        ps = {
          id: p.id,
          color: p.color,
          isKing: p.isKing,
          isCaptured: false,
          visual,
          x: world.x,
          y: BOARD_TOP_Y,
          z: world.z,
          vx: 0,
          vy: 0,
          vz: 0,
          targetX: world.x,
          targetY: BOARD_TOP_Y,
          targetZ: world.z,
          pitch: 0,
          roll: 0,
          yaw: 0,
          vPitch: 0,
          vRoll: 0,
          vYaw: 0,
          scaleY: 1,
          vScaleY: 0,
          crownY: PIECE_HEIGHT - 0.01,
          vCrownY: 0,
          crownDropActive: false,
          flightActive: false,
          flightElapsed: 0,
          flightDuration: 0.34,
          startX: world.x,
          startY: BOARD_TOP_Y,
          startZ: world.z,
          apexHeight: 0.6,
          isCaptureHop: false,
          didTriggerLandSound: true,
        };
        this.pieceStates.set(p.id, ps);
      }

      ps.isCaptured = false;
      ps.visual.hitMesh.visible = true;

      if (isFreshReset) {
        ps.flightActive = false;
        ps.x = world.x;
        ps.y = BOARD_TOP_Y + 0.35 + Math.random() * 0.25;
        ps.z = world.z;
        ps.vx = 0;
        ps.vy = 0;
        ps.vz = 0;
        ps.pitch = 0;
        ps.roll = 0;
        ps.yaw = 0;
        ps.targetX = world.x;
        ps.targetY = BOARD_TOP_Y;
        ps.targetZ = world.z;
        ps.isKing = p.isKing;
        ps.visual.crownGroup.visible = p.isKing;
      } else {
        const movedThisTurn =
          lastMove && lastMove.pieceId === p.id &&
          (Math.abs(ps.targetX - world.x) > 0.05 ||
            Math.abs(ps.targetZ - world.z) > 0.05);

        if (movedThisTurn) {
          const isCapture = Boolean(lastMove.capturedId);
          ps.startX = ps.x;
          ps.startY = ps.y;
          ps.startZ = ps.z;
          ps.targetX = world.x;
          ps.targetY = BOARD_TOP_Y;
          ps.targetZ = world.z;
          ps.flightActive = true;
          ps.flightElapsed = 0;
          ps.flightDuration = isCapture ? 0.44 : 0.3;
          ps.apexHeight = isCapture ? 1.12 : 0.48;
          ps.isCaptureHop = isCapture;
          ps.didTriggerLandSound = false;
        } else {
          ps.targetX = world.x;
          ps.targetY = BOARD_TOP_Y;
          ps.targetZ = world.z;
        }

        // Trigger King Crown drop physics!
        if (p.isKing && !ps.isKing) {
          ps.isKing = true;
          ps.visual.crownGroup.visible = true;
          ps.crownY = 1.85;
          ps.vCrownY = -1.2;
          ps.crownDropActive = true;
          ps.vYaw += 8.5;
          soundEngine.playCrown();
          this.spawnRipple(world.x, world.z, 0xfbbf24);
        } else {
          ps.isKing = p.isKing;
          ps.visual.crownGroup.visible = p.isKing;
        }
      }
    }

    // Handle captured pieces physics knock-off into side trays
    for (const cap of nextState.captured) {
      const ps = this.pieceStates.get(cap.id);
      if (!ps) continue;
      const trayPos = capturedSlotToWorld(cap.color, cap.capturedOrder);
      if (!ps.isCaptured) {
        ps.isCaptured = true;
        ps.visual.hitMesh.visible = false;
        ps.startX = ps.x;
        ps.startY = ps.y;
        ps.startZ = ps.z;
        ps.targetX = trayPos.x;
        ps.targetY = trayPos.y;
        ps.targetZ = trayPos.z;
        ps.flightActive = true;
        ps.flightElapsed = 0;
        ps.flightDuration = 0.56;
        ps.apexHeight = 1.55;
        ps.isCaptureHop = true;
        ps.didTriggerLandSound = false;
        // Impart playful physical spin
        ps.vPitch = (Math.random() - 0.5) * 9;
        ps.vRoll = (Math.random() - 0.5) * 9;
        ps.vYaw = (Math.random() - 0.5) * 12;
      } else {
        ps.targetX = trayPos.x;
        ps.targetY = trayPos.y;
        ps.targetZ = trayPos.z;
      }
    }

    // Also handle Undo if a piece returned from captured (not in activeMap nor capturedMap shouldn't happen, but handle cleanly)
    for (const [id, ps] of this.pieceStates.entries()) {
      if (!activeMap.has(id) && !capturedMap.has(id)) {
        this.scene.remove(ps.visual.group);
      }
    }

    if (nextState.winner && nextState.winner !== 'draw' && lastMove) {
      soundEngine.playVictory();
    }

    this.refreshBoardHighlights();
  }

  private spawnRipple(x: number, z: number, colorHex: number): void {
    const slot = this.ripples.find((r) => !r.active) ?? this.ripples[0];
    slot.active = true;
    slot.age = 0;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = 0.85;
    slot.mesh.position.set(x, BOARD_TOP_Y + 0.015, z);
    slot.mesh.scale.set(0.8, 0.8, 0.8);
    slot.mesh.visible = true;
  }

  private refreshBoardHighlights(): void {
    for (const mesh of this.board.highlightMeshes.values()) {
      mesh.visible = false;
      (mesh.material as THREE.MeshBasicMaterial).opacity = 0;
    }

    if (!this.canLocalInteract || !this.gameState || this.gameState.winner) return;

    const validMoves = this.getValidMovesForSelected();
    for (const m of validMoves) {
      const hl = this.board.highlightMeshes.get(`${m.toRow},${m.toCol}`);
      if (hl) {
        hl.visible = true;
        const mat = hl.material as THREE.MeshBasicMaterial;
        mat.color.setHex(m.capturedId ? 0xf59e0b : 0x34d399);
        mat.opacity = 0.82;
      }
    }
  }

  private stepPhysics(dt: number, elapsed: number): void {
    const clampedDt = Math.min(dt, 0.05);
    const movableIds = this.getMovablePieceIds();

    for (const ps of this.pieceStates.values()) {
      const isSelected = ps.id === this.selectedPieceId;
      const isHovered = ps.id === this.hoveredPieceId;
      const isDragging = ps.id === this.draggingPieceId;

      if (ps.flightActive) {
        ps.flightElapsed += clampedDt;
        const rawT = Math.min(1, ps.flightElapsed / ps.flightDuration);
        // Smooth ease-in-out horizontal, true parabolic vertical arc
        const easeT =
          rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
        const nextX = THREE.MathUtils.lerp(ps.startX, ps.targetX, easeT);
        const nextZ = THREE.MathUtils.lerp(ps.startZ, ps.targetZ, easeT);
        const baseLineY = THREE.MathUtils.lerp(ps.startY, ps.targetY, rawT);
        const arcY = 4 * ps.apexHeight * rawT * (1 - rawT);

        // Compute velocity for realistic forward lean/tilt
        const instVx = (nextX - ps.x) / Math.max(clampedDt, 0.004);
        const instVz = (nextZ - ps.z) / Math.max(clampedDt, 0.004);
        ps.vx = instVx;
        ps.vz = instVz;
        ps.x = nextX;
        ps.z = nextZ;
        ps.y = baseLineY + arcY;

        if (!ps.isCaptured) {
          const targetPitch = THREE.MathUtils.clamp(instVz * 0.025, -0.26, 0.26);
          const targetRoll = THREE.MathUtils.clamp(-instVx * 0.025, -0.26, 0.26);
          ps.pitch = THREE.MathUtils.damp(ps.pitch, targetPitch, 14, clampedDt);
          ps.roll = THREE.MathUtils.damp(ps.roll, targetRoll, 14, clampedDt);
        } else {
          ps.pitch += ps.vPitch * clampedDt;
          ps.roll += ps.vRoll * clampedDt;
          ps.yaw += ps.vYaw * clampedDt;
        }

        if (rawT >= 1) {
          ps.flightActive = false;
          ps.x = ps.targetX;
          ps.y = ps.targetY;
          ps.z = ps.targetZ;
          // Convert landing kinetic energy into vertical bounce + squash impulse
          ps.vy = ps.isCaptureHop ? 1.55 : 0.95;
          ps.vScaleY = ps.isCaptureHop ? -2.2 : -1.35;
          ps.pitch = ps.isCaptured ? ps.pitch * 0.2 : 0;
          ps.roll = ps.isCaptured ? ps.roll * 0.2 : 0;

          if (!ps.didTriggerLandSound) {
            ps.didTriggerLandSound = true;
            if (!ps.isCaptured) {
              if (ps.isCaptureHop) {
                soundEngine.playCapture();
                this.spawnRipple(ps.x, ps.z, 0xf59e0b);
              } else {
                soundEngine.playWoodLand(1.0);
              }
            } else {
              soundEngine.playWoodLand(0.45);
            }
          }
        }
      } else if (isDragging) {
        // Spring follow pointer on drag plane
        const k = 260;
        const c = 26;
        const ax = (this.dragTargetXZ.x - ps.x) * k - ps.vx * c;
        const az = (this.dragTargetXZ.z - ps.z) * k - ps.vz * c;
        ps.vx += ax * clampedDt;
        ps.vz += az * clampedDt;
        ps.x += ps.vx * clampedDt;
        ps.z += ps.vz * clampedDt;

        const targetDragY = BOARD_TOP_Y + 0.36;
        const ay = (targetDragY - ps.y) * 220 - ps.vy * 22;
        ps.vy += ay * clampedDt;
        ps.y += ps.vy * clampedDt;

        const targetPitch = THREE.MathUtils.clamp(ps.vz * 0.032, -0.3, 0.3);
        const targetRoll = THREE.MathUtils.clamp(-ps.vx * 0.032, -0.3, 0.3);
        ps.pitch = THREE.MathUtils.damp(ps.pitch, targetPitch, 16, clampedDt);
        ps.roll = THREE.MathUtils.damp(ps.roll, targetRoll, 16, clampedDt);
      } else {
        // Spring settle back to target X, Z
        const kx = 180;
        const cx = 22;
        ps.vx += ((ps.targetX - ps.x) * kx - ps.vx * cx) * clampedDt;
        ps.vz += ((ps.targetZ - ps.z) * kx - ps.vz * cx) * clampedDt;
        ps.x += ps.vx * clampedDt;
        ps.z += ps.vz * clampedDt;

        // Vertical rest height (levitates slightly when selected or hovered)
        let desiredY = ps.targetY;
        if (!ps.isCaptured && this.canLocalInteract) {
          if (isSelected) {
            desiredY += 0.24 + Math.sin(elapsed * 3.8) * 0.02;
          } else if (isHovered && movableIds.has(ps.id)) {
            desiredY += 0.09;
          }
        }

        if (ps.y > desiredY + 0.002 || Math.abs(ps.vy) > 0.05) {
          if (isSelected || isHovered) {
            // Smooth levitation spring
            ps.vy += ((desiredY - ps.y) * 190 - ps.vy * 20) * clampedDt;
            ps.y += ps.vy * clampedDt;
          } else {
            // Gravity + damped bounce off board surface
            ps.vy -= 26.0 * clampedDt;
            ps.y += ps.vy * clampedDt;
            if (ps.y <= desiredY) {
              ps.y = desiredY;
              if (Math.abs(ps.vy) > 0.38) {
                ps.vy = -ps.vy * 0.36;
                ps.vScaleY -= 0.7;
              } else {
                ps.vy = 0;
              }
            }
          }
        } else {
          ps.y = THREE.MathUtils.damp(ps.y, desiredY, 18, clampedDt);
          ps.vy = 0;
        }

        // Settle pitch/roll/yaw
        ps.pitch = THREE.MathUtils.damp(ps.pitch, 0, 14, clampedDt);
        ps.roll = THREE.MathUtils.damp(ps.roll, 0, 14, clampedDt);
        ps.vYaw *= Math.exp(-8 * clampedDt);
        ps.yaw += ps.vYaw * clampedDt;
      }

      // Squash & stretch spring
      ps.vScaleY += ((1 - ps.scaleY) * 280 - ps.vScaleY * 18) * clampedDt;
      ps.scaleY = THREE.MathUtils.clamp(ps.scaleY + ps.vScaleY * clampedDt, 0.84, 1.15);

      // King Crown Drop Physics
      if (ps.crownDropActive) {
        const crownFloor = PIECE_HEIGHT - 0.01;
        ps.vCrownY -= 24 * clampedDt;
        ps.crownY += ps.vCrownY * clampedDt;
        if (ps.crownY <= crownFloor) {
          ps.crownY = crownFloor;
          if (Math.abs(ps.vCrownY) > 0.45) {
            ps.vCrownY = -ps.vCrownY * 0.42;
          } else {
            ps.vCrownY = 0;
            ps.crownDropActive = false;
          }
        }
        ps.visual.crownGroup.position.y = ps.crownY;
      }

      // Apply transforms to Three.js objects
      ps.visual.group.position.set(ps.x, ps.y, ps.z);
      const xzSquash = 1 / Math.sqrt(ps.scaleY);
      ps.visual.bodyGroup.scale.set(xzSquash, ps.scaleY, xzSquash);
      ps.visual.bodyGroup.rotation.set(ps.pitch, ps.yaw, ps.roll);

      // Ground contact shadow stays anchored on board/tray height and fades as piece rises
      const groundY = ps.isCaptured ? 0.088 : BOARD_TOP_Y + 0.003;
      const heightAboveGround = Math.max(0, ps.y - groundY);
      ps.visual.shadowMesh.position.y = -heightAboveGround + 0.004;
      const shadowScale = THREE.MathUtils.clamp(1 + heightAboveGround * 0.35, 1, 1.55);
      ps.visual.shadowMesh.scale.set(shadowScale, 1, shadowScale);
      (ps.visual.shadowMesh.material as THREE.MeshBasicMaterial).opacity =
        THREE.MathUtils.clamp(0.45 - heightAboveGround * 0.25, 0.1, 0.45);

      // Subtle emissive highlight on selected / movable pieces
      const targetEmissive = isSelected
        ? 0.28
        : isHovered && movableIds.has(ps.id)
          ? 0.14
          : 0.0;
      ps.visual.bodyMat.emissive.setHex(
        isSelected ? 0xb45309 : 0x78350f
      );
      ps.visual.bodyMat.emissiveIntensity = THREE.MathUtils.damp(
        ps.visual.bodyMat.emissiveIntensity,
        targetEmissive,
        14,
        clampedDt
      );
    }

    // Pulse legal move highlights subtly
    const pulse = 0.68 + Math.sin(elapsed * 4.2) * 0.18;
    for (const hl of this.board.highlightMeshes.values()) {
      if (hl.visible) {
        (hl.material as THREE.MeshBasicMaterial).opacity = pulse;
      }
    }

    // Animate impact ripples
    for (const r of this.ripples) {
      if (!r.active) continue;
      r.age += clampedDt;
      const t = r.age / r.duration;
      if (t >= 1) {
        r.active = false;
        r.mesh.visible = false;
      } else {
        const s = 0.8 + t * 1.45;
        r.mesh.scale.set(s, s, s);
        r.mat.opacity = 0.82 * (1 - t);
      }
    }

    // Smooth camera preset damping
    if (this.cameraAnimating) {
      _camTargetPos.copy(this.desiredCamPos);
      _camTargetLook.copy(this.desiredCamLook);
      const lambda = 6.5;
      this.camera.position.x = THREE.MathUtils.damp(
        this.camera.position.x,
        _camTargetPos.x,
        lambda,
        clampedDt
      );
      this.camera.position.y = THREE.MathUtils.damp(
        this.camera.position.y,
        _camTargetPos.y,
        lambda,
        clampedDt
      );
      this.camera.position.z = THREE.MathUtils.damp(
        this.camera.position.z,
        _camTargetPos.z,
        lambda,
        clampedDt
      );
      this.controls.target.x = THREE.MathUtils.damp(
        this.controls.target.x,
        _camTargetLook.x,
        lambda,
        clampedDt
      );
      this.controls.target.y = THREE.MathUtils.damp(
        this.controls.target.y,
        _camTargetLook.y,
        lambda,
        clampedDt
      );
      this.controls.target.z = THREE.MathUtils.damp(
        this.controls.target.z,
        _camTargetLook.z,
        lambda,
        clampedDt
      );

      if (
        this.camera.position.distanceTo(_camTargetPos) < 0.03 &&
        this.controls.target.distanceTo(_camTargetLook) < 0.03
      ) {
        this.cameraAnimating = false;
      }
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const dt = this.clock.getDelta();
      const elapsed = this.clock.elapsedTime;
      this.stepPhysics(dt, elapsed);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    this.onResize();
    if (this.isSoftwareGl) {
      tick();
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('resize', this.onResize);
    dom.removeEventListener('webglcontextlost', this.onContextLost);
    dom.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.controls.dispose();
    this.board.dispose();
    this.pieceAssets.dispose();
    this.shadowTex.dispose();

    for (const ps of this.pieceStates.values()) {
      ps.visual.bodyMat.dispose();
      ps.visual.rimMat.dispose();
      (ps.visual.shadowMesh.material as THREE.Material).dispose();
    }
    this.pieceStates.clear();

    for (const r of this.ripples) {
      r.mesh.geometry.dispose();
      r.mat.dispose();
    }

    if (this.scene.environment) {
      this.scene.environment.dispose();
    }
    this.renderer.dispose();
    if (dom.parentNode) {
      dom.parentNode.removeChild(dom);
    }
  }
}
