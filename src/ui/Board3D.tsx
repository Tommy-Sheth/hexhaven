import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Anchor, ShieldAlert } from 'lucide-react';
import type { BoardState, Hex, Player, Port, Vertex } from '../types';
import { RESOURCE_META, ResourceSwatchIcon } from '../components/ResourceIcons';
import {
  BOARD_SCALE,
  boardToWorldXZ,
  buildTerrainDiorama,
  HEX_TOP_Y,
  type TerrainDioramaHandle,
} from './three/terrainBuilder';
import {
  buildGameplayLayer,
  buildTokensPortsAndRobber,
  ROBBER_LEDGE_OFFSET_Z,
  type GameplayHighlightSpec,
  type GameplayLayerHandle,
  type TokensPortsRobberHandle,
} from './three/pieceBuilder';
import { createTextureBundle, type TextureBundle } from './three/textures';
import {
  createMediterraneanOcean,
  createSunsetSkyDome,
  KEY_LIGHT_DIRECTION,
  type OceanHandle,
  type SkyDomeHandle,
} from './three/waterShader';

export type CameraPreset = 'isometric' | 'topdown' | 'reset';

export interface Board3DGameOverlay {
  players: Player[];
  highlights: GameplayHighlightSpec | null;
  onVertexClick?: (vertexId: string, kind: 'settlement' | 'city') => void;
  onEdgeClick?: (edgeId: string) => void;
  bannerText?: string | null;
}

interface Board3DProps {
  board: BoardState | null;
  loading: boolean;
  showPorts: boolean;
  showTopPips: boolean;
  showDebug: boolean;
  robberMode: boolean;
  animationsEnabled: boolean;
  cameraCommand: { preset: CameraPreset; seq: number } | null;
  onHexClick: (hex: Hex) => void;
  onVertexHover: () => void;
  onPortHover: () => void;
  gameOverlay?: Board3DGameOverlay | null;
  lastRollEvent?: { seq: number; value: number } | null;
}

interface ProjectedTooltip {
  x: number;
  y: number;
}

interface DebugLabelItem {
  id: string;
  x: number;
  y: number;
  isPort: boolean;
}

// Pre-allocated math helpers (zero GC inside animation loop)
const _mat4 = new THREE.Matrix4();
const _deltaMat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _proj = new THREE.Vector3();
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3(0, 0.35, 0);

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function Board3D({
  board,
  loading,
  showPorts,
  showTopPips,
  showDebug,
  robberMode,
  animationsEnabled,
  cameraCommand,
  onHexClick,
  onVertexHover,
  onPortHover,
  gameOverlay = null,
  lastRollEvent = null,
}: Board3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);

  const [hoveredVertexId, setHoveredVertexId] = useState<string | null>(null);
  const [hoveredPortId, setHoveredPortId] = useState<string | null>(null);
  const [tooltipPos, setTooltipPos] = useState<ProjectedTooltip>({ x: 0, y: 0 });
  const [debugLabels, setDebugLabels] = useState<DebugLabelItem[]>([]);
  const [coachTag, setCoachTag] = useState<{ rank: 1 | 2 | 3; x: number; y: number } | null>(null);

  // Mutable refs so animation loop & raycaster never tear down WebGL canvas
  const boardRef = useRef<BoardState | null>(board);
  const showPortsRef = useRef(showPorts);
  const showTopPipsRef = useRef(showTopPips);
  const showDebugRef = useRef(showDebug);
  const robberModeRef = useRef(robberMode);
  const animationsRef = useRef(animationsEnabled && !prefersReducedMotion());
  const hoveredVertexRef = useRef<string | null>(null);
  const hoveredPortRef = useRef<string | null>(null);
  const onHexClickRef = useRef(onHexClick);
  const onVertexHoverRef = useRef(onVertexHover);
  const onPortHoverRef = useRef(onPortHover);
  const gameOverlayRef = useRef<Board3DGameOverlay | null>(gameOverlay);
  const camTransitionRef = useRef(false);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const terrainRef = useRef<TerrainDioramaHandle | null>(null);
  const tokensRef = useRef<TokensPortsRobberHandle | null>(null);
  const gameplayRef = useRef<GameplayLayerHandle | null>(null);
  const texturesRef = useRef<TextureBundle | null>(null);
  const oceanRef = useRef<OceanHandle | null>(null);
  const skyRef = useRef<SkyDomeHandle | null>(null);
  const sunLightRef = useRef<THREE.DirectionalLight | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const prevBoardKeyRef = useRef<string | null>(null);
  const longestRoadHolderRef = useRef<string | null>(null);
  const prevPieceKeysRef = useRef<Set<string>>(new Set());
  const hasInitializedPiecesRef = useRef(false);
  const pendingRobberImpactRef = useRef<string | null>(null);
  const lastDebugUpdateRef = useRef(0);
  const lastCoachTagRef = useRef<string>('');

  boardRef.current = board;
  showPortsRef.current = showPorts;
  showTopPipsRef.current = showTopPips;
  showDebugRef.current = showDebug;
  robberModeRef.current = robberMode;
  animationsRef.current = animationsEnabled && !prefersReducedMotion();
  onHexClickRef.current = onHexClick;
  onVertexHoverRef.current = onVertexHover;
  onPortHoverRef.current = onPortHover;
  gameOverlayRef.current = gameOverlay;

  const maps = useMemo(() => {
    if (!board) return null;
    const hexById = new Map<string, Hex>(board.hexes.map((h) => [h.id, h]));
    const vertexById = new Map<string, Vertex>(board.vertices.map((v) => [v.id, v]));
    const portById = new Map<string, Port>(board.ports.map((p) => [p.id, p]));
    const topPipSet = new Set<string>(board.stats.topPipVertexIds);
    return { hexById, vertexById, portById, topPipSet };
  }, [board]);

  const lastRollSeqRef = useRef<number>(-1);

  // Steeper ~50° isometric framing wide enough to showcase 2.4× offshore harbor caravels cleanly
  const applyCameraPreset = (preset: CameraPreset) => {
    const radius = terrainRef.current?.radiusWorld ?? 12.2;
    _camGoalTarget.set(0, 0.35, 0);
    if (preset === 'topdown') {
      _camGoalPos.set(0, radius * 2.28, radius * 0.08);
    } else {
      _camGoalPos.set(radius * 0.14, radius * 1.64, radius * 1.32);
    }
    camTransitionRef.current = true;
  };

  useEffect(() => {
    if (!cameraCommand) return;
    applyCameraPreset(cameraCommand.preset);
  }, [cameraCommand]);

  // Trigger per-hex golden elevation pulse + curved harvest sparkles on 2d6 roll events
  useEffect(() => {
    if (!lastRollEvent || lastRollEvent.seq === lastRollSeqRef.current) return;
    lastRollSeqRef.current = lastRollEvent.seq;
    terrainRef.current?.triggerRollPulse(
      lastRollEvent.value,
      animationsRef.current,
      boardRef.current,
    );
  }, [lastRollEvent]);

  const rebuildIsland = (
    scene: THREE.Scene,
    textures: TextureBundle,
    nextBoard: BoardState,
    ocean: OceanHandle,
  ) => {
    if (terrainRef.current) {
      scene.remove(terrainRef.current.root);
      terrainRef.current.dispose();
      terrainRef.current = null;
    }
    if (tokensRef.current) {
      scene.remove(tokensRef.current.root);
      tokensRef.current.dispose();
      tokensRef.current = null;
    }
    const terrain = buildTerrainDiorama(nextBoard, textures);
    const tokens = buildTokensPortsAndRobber(nextBoard, textures);
    scene.add(terrain.root);
    scene.add(tokens.root);
    terrainRef.current = terrain;
    tokensRef.current = tokens;

    // Safeguard 1: Update fixed-size 30-hex ocean seafoam perimeter array
    ocean.setIslandHexes(terrain.hexCentersXZ, nextBoard.stats.hexSize * BOARD_SCALE);

    // Tighten directional sun shadow frustum dynamically to fit 4P/6P island & 2.4× offshore caravels
    if (sunLightRef.current) {
      const bound = Math.max(16.5, terrain.radiusWorld + 5.0);
      const cam = sunLightRef.current.shadow.camera;
      cam.left = -bound;
      cam.right = bound;
      cam.top = bound;
      cam.bottom = -bound;
      cam.updateProjectionMatrix();
    }

    terrain.setBlockedHex(nextBoard.robberHexId);
    longestRoadHolderRef.current = null;
    prevPieceKeysRef.current = new Set();
    hasInitializedPiecesRef.current = false;
    pendingRobberImpactRef.current = null;
    prevBoardKeyRef.current = `${nextBoard.mode}::${nextBoard.seed}`;
  };

  // Rebuild 3D island only when mode or seed changes; animate Robber cleanly on robberHexId updates
  useEffect(() => {
    const scene = sceneRef.current;
    const textures = texturesRef.current;
    const ocean = oceanRef.current;
    if (!scene || !textures || !ocean || !board) return;

    const boardKey = `${board.mode}::${board.seed}`;
    if (prevBoardKeyRef.current !== boardKey) {
      rebuildIsland(scene, textures, board, ocean);
      setHoveredVertexId(null);
      setHoveredPortId(null);
      hoveredVertexRef.current = null;
      hoveredPortRef.current = null;
      applyCameraPreset('isometric');
      return;
    }

    // Same board -> animate Robber hop onto adjacent clearing ledge WITHOUT moving the center token (Safeguard 3)
    const terrain = terrainRef.current;
    const tokens = tokensRef.current;
    if (!terrain || !tokens) return;
    if (tokens.robber.currentHexId !== board.robberHexId) {
      const targetHex = board.hexes.find((h) => h.id === board.robberHexId);
      if (targetHex) {
        terrain.setBlockedHex(targetHex.id);

        const xz = boardToWorldXZ(targetHex.center.x, targetHex.center.y);
        const numbered = targetHex.numberToken !== null;
        tokens.robber.startPos.copy(tokens.robber.currentPos);
        tokens.robber.targetPos.set(
          xz.x,
          HEX_TOP_Y + 0.02,
          numbered ? xz.z + ROBBER_LEDGE_OFFSET_Z : xz.z,
        );
        const dist = tokens.robber.startPos.distanceTo(tokens.robber.targetPos);
        tokens.robber.hopDuration = Math.min(0.6, Math.max(0.38, dist * 0.08));
        tokens.robber.hopPeak = Math.min(2.6, Math.max(1.2, dist * 0.25));
        tokens.robber.hopProgress = animationsRef.current ? 0 : 1;
        tokens.robber.currentHexId = targetHex.id;
        tokens.robber.isOnNumberedHex = numbered;
        if (!animationsRef.current) {
          tokens.robber.currentPos.copy(tokens.robber.targetPos);
          tokens.robber.root.position.copy(tokens.robber.targetPos);
          pendingRobberImpactRef.current = null;
        } else {
          pendingRobberImpactRef.current = targetHex.id;
        }
      }
    }
  }, [board]);

  // Rebuild gameplay pieces & legal target overlays whenever overlay state updates
  useEffect(() => {
    const scene = sceneRef.current;
    const textures = texturesRef.current;
    if (!scene || !textures) return;
    if (gameplayRef.current) {
      scene.remove(gameplayRef.current.root);
      gameplayRef.current.dispose();
      gameplayRef.current = null;
    }
    if (!board || !gameOverlay) {
      longestRoadHolderRef.current = null;
      prevPieceKeysRef.current = new Set();
      hasInitializedPiecesRef.current = false;
      return;
    }

    // Track Longest Road holder locally (official Catan rule: >=5, retain on ties)
    const eligible = gameOverlay.players.filter((p) => p.longestRoadLength >= 5);
    if (eligible.length === 0) {
      longestRoadHolderRef.current = null;
    } else {
      let maxLen = 0;
      for (const p of eligible) {
        if (p.longestRoadLength > maxLen) maxLen = p.longestRoadLength;
      }
      const leaders = eligible.filter((p) => p.longestRoadLength === maxLen);
      const prevHolder = longestRoadHolderRef.current;
      if (prevHolder && leaders.some((p) => p.id === prevHolder)) {
        longestRoadHolderRef.current = prevHolder;
      } else if (leaders.length === 1) {
        longestRoadHolderRef.current = leaders[0].id;
      } else {
        longestRoadHolderRef.current = null;
      }
    }

    // Diff piece keys to animate drop-in bounce ONLY on newly built pieces
    const currentKeys = new Set<string>();
    for (const edge of board.edges) {
      if (edge.hasRoad && edge.ownerId) currentKeys.add(`road:${edge.id}`);
    }
    for (const v of board.vertices) {
      if (v.building === 'settlement' && v.ownerId) currentKeys.add(`settle:${v.id}`);
      else if (v.building === 'city' && v.ownerId) currentKeys.add(`city:${v.id}`);
    }
    const newlyBuiltKeys = new Set<string>();
    if (hasInitializedPiecesRef.current && animationsRef.current) {
      for (const key of currentKeys) {
        if (!prevPieceKeysRef.current.has(key)) newlyBuiltKeys.add(key);
      }
    }
    prevPieceKeysRef.current = currentKeys;
    hasInitializedPiecesRef.current = true;

    const layer = buildGameplayLayer(
      board,
      gameOverlay.players,
      gameOverlay.highlights,
      textures,
      {
        longestRoadHolderId: longestRoadHolderRef.current,
        newlyBuiltKeys,
      },
    );
    scene.add(layer.root);
    gameplayRef.current = layer;
    if (!layer.coachMarkerLabelPos) {
      lastCoachTagRef.current = '';
      setCoachTag(null);
    }
  }, [board, gameOverlay]);

  useEffect(() => {
    if (!showDebug) setDebugLabels([]);
  }, [showDebug]);

  // Initialize Three.js WebGLRenderer, sunset sky dome, open ocean shader, lighting & controls ONCE
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isSoftwareGl = detectSoftwareGl();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(mount.clientWidth || 800, mount.clientHeight || 600);
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x5faed1);
    sceneRef.current = scene;

    // Subtle procedural studio reflections (ore glints, brass rim, satin painted wood)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      39,
      (mount.clientWidth || 800) / Math.max(1, mount.clientHeight || 600),
      0.5,
      340,
    );
    camera.position.set(1.7, 18.0, 14.2);
    cameraRef.current = camera;

    // Safeguard 2: Clamp polar angle so camera stays above ocean horizon & avoids muddy silhouettes
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 8.5;
    controls.maxDistance = 44;
    controls.minPolarAngle = 0.12;
    controls.maxPolarAngle = Math.PI * 0.44;
    controls.target.set(0, 0.35, 0);
    controls.update();
    controlsRef.current = controls;

    const handleControlsStart = () => {
      camTransitionRef.current = false;
    };
    controls.addEventListener('start', handleControlsStart);

    // Unified Late-Afternoon Amber Sunlight Rig (deep sculpted relief, zero orange haze washout)
    // 1. Crisp azure sky / deep Aegean bounce fill so shadows stay rich & legible
    const hemiLight = new THREE.HemisphereLight(0xcfe9ff, 0x2f687a, 0.88);
    scene.add(hemiLight);

    // 2. Single low warm-amber directional sun (~32° elevation, west-southwest)
    const sunLight = new THREE.DirectionalLight(0xffdfb0, 2.75);
    sunLight.position.copy(KEY_LIGHT_DIRECTION).multiplyScalar(38);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 6;
    sunLight.shadow.camera.far = 90;
    const d = 18;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);
    sunLightRef.current = sunLight;

    // 3. Soft front-quarter fill so south/east walls & player pieces read cleanly
    const frontFill = new THREE.DirectionalLight(0xeef4ff, 0.36);
    frontFill.position.set(18, 16, 16);
    scene.add(frontFill);

    // 4. Cool sky rim light separating alpine peaks, citadel spires & billowing ship sails
    const coolRim = new THREE.DirectionalLight(0xaad6ff, 0.56);
    coolRim.position.set(18, 14, -22);
    scene.add(coolRim);

    // Procedural PBR textures
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const textures = createTextureBundle(maxAniso);
    texturesRef.current = textures;

    // Open Mediterranean sunset sky dome with glowing low setting sun
    const sky = createSunsetSkyDome();
    scene.add(sky.mesh);
    skyRef.current = sky;

    // Expansive open Mediterranean ocean with dynamic 30-hex seafoam shader (Safeguard 1)
    const ocean = createMediterraneanOcean();
    scene.add(ocean.mesh);
    oceanRef.current = ocean;

    // Build initial board if already loaded
    if (boardRef.current) {
      rebuildIsland(scene, textures, boardRef.current, ocean);
      applyCameraPreset('isometric');
    }

    // Raycasting strictly isolated to dedicated invisible hit targets (Safeguard 3)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2(-10, -10);
    let lastRaycastMs = 0;
    let pointerDownPos = { x: 0, y: 0 };

    const updatePointerFromEvent = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const projectWorldToScreen = (world: THREE.Vector3) => {
      _proj.copy(world).project(camera);
      const rect = renderer.domElement.getBoundingClientRect();
      return {
        x: ((_proj.x + 1) / 2) * rect.width,
        y: (-(_proj.y - 1) / 2) * rect.height,
      };
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastRaycastMs < 24) return;
      lastRaycastMs = now;
      updatePointerFromEvent(e);

      const terrain = terrainRef.current;
      const tokens = tokensRef.current;
      const curBoard = boardRef.current;
      if (!terrain || !tokens || !curBoard) return;

      raycaster.setFromCamera(pointerNdc, camera);

      if (robberModeRef.current) {
        const hits = raycaster.intersectObjects(terrain.hexHitMeshes, false);
        renderer.domElement.style.cursor =
          hits.length > 0 && hits[0].object.userData.hexId !== curBoard.robberHexId
            ? 'pointer'
            : 'grab';
        if (hoveredVertexRef.current !== null) {
          hoveredVertexRef.current = null;
          setHoveredVertexId(null);
        }
        if (hoveredPortRef.current !== null) {
          hoveredPortRef.current = null;
          setHoveredPortId(null);
        }
        return;
      }

      const gp = gameplayRef.current;
      if (gp) {
        const lvHits = raycaster.intersectObjects(gp.legalVertexHitMeshes, false);
        if (lvHits.length > 0) {
          renderer.domElement.style.cursor = 'pointer';
          const vid = lvHits[0].object.userData.vertexId as string;
          if (hoveredVertexRef.current !== vid) {
            hoveredVertexRef.current = vid;
            setHoveredVertexId(vid);
            onVertexHoverRef.current();
          }
          setTooltipPos(projectWorldToScreen(lvHits[0].object.position));
          return;
        }
        const leHits = raycaster.intersectObjects(gp.legalEdgeHitMeshes, false);
        if (leHits.length > 0) {
          renderer.domElement.style.cursor = 'pointer';
          return;
        }
      }

      const vHits = raycaster.intersectObjects(terrain.vertexHitMeshes, false);
      if (vHits.length > 0) {
        const vid = vHits[0].object.userData.vertexId as string;
        renderer.domElement.style.cursor = 'pointer';
        if (hoveredVertexRef.current !== vid) {
          hoveredVertexRef.current = vid;
          setHoveredVertexId(vid);
          onVertexHoverRef.current();
        }
        if (hoveredPortRef.current !== null) {
          hoveredPortRef.current = null;
          setHoveredPortId(null);
        }
        setTooltipPos(projectWorldToScreen(vHits[0].object.position));
        return;
      }

      const pHits = raycaster.intersectObjects(tokens.portHitMeshes, false);
      if (pHits.length > 0) {
        const pid = pHits[0].object.userData.portId as string;
        renderer.domElement.style.cursor = 'pointer';
        if (hoveredPortRef.current !== pid) {
          hoveredPortRef.current = pid;
          setHoveredPortId(pid);
          onPortHoverRef.current();
        }
        if (hoveredVertexRef.current !== null) {
          hoveredVertexRef.current = null;
          setHoveredVertexId(null);
        }
        setTooltipPos(projectWorldToScreen(pHits[0].object.position));
        return;
      }

      renderer.domElement.style.cursor = 'grab';
      if (hoveredVertexRef.current !== null) {
        hoveredVertexRef.current = null;
        setHoveredVertexId(null);
      }
      if (hoveredPortRef.current !== null) {
        hoveredPortRef.current = null;
        setHoveredPortId(null);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      const moveDist = Math.hypot(
        e.clientX - pointerDownPos.x,
        e.clientY - pointerDownPos.y,
      );
      if (moveDist > 5) return; // Strict 5px orbit-vs-click guard
      updatePointerFromEvent(e);
      const terrain = terrainRef.current;
      const curBoard = boardRef.current;
      if (!terrain || !curBoard) return;
      raycaster.setFromCamera(pointerNdc, camera);

      if (robberModeRef.current) {
        const hits = raycaster.intersectObjects(terrain.hexHitMeshes, false);
        if (hits.length > 0) {
          const hexId = hits[0].object.userData.hexId as string;
          const hex = curBoard.hexes.find((h) => h.id === hexId);
          if (hex) onHexClickRef.current(hex);
        }
        return;
      }

      const gp = gameplayRef.current;
      const overlay = gameOverlayRef.current;
      if (gp && overlay) {
        if (gp.legalVertexHitMeshes.length > 0 && overlay.onVertexClick) {
          const lvHits = raycaster.intersectObjects(gp.legalVertexHitMeshes, false);
          if (lvHits.length > 0) {
            const vid = lvHits[0].object.userData.vertexId as string;
            const kind = lvHits[0].object.userData.targetKind as 'settlement' | 'city';
            overlay.onVertexClick(vid, kind);
            return;
          }
        }
        if (gp.legalEdgeHitMeshes.length > 0 && overlay.onEdgeClick) {
          const leHits = raycaster.intersectObjects(gp.legalEdgeHitMeshes, false);
          if (leHits.length > 0) {
            const eid = leHits[0].object.userData.edgeId as string;
            overlay.onEdgeClick(eid);
            return;
          }
        }
      }
    };

    const onPointerLeave = () => {
      hoveredVertexRef.current = null;
      hoveredPortRef.current = null;
      setHoveredVertexId(null);
      setHoveredPortId(null);
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, entry.contentRect.width);
        const h = Math.max(1, entry.contentRect.height);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    ro.observe(mount);

    // Pre-compile shaders on hardware WebGL for smooth first frame
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let disposed = false;
    let elapsed = 0;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const animOn = animationsRef.current;

      if (animOn) {
        elapsed += dt;
        ocean.uniforms.uTime.value = elapsed;
        sky.uniforms.uTime.value = elapsed;
      }

      if (camTransitionRef.current) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoalPos.x, 6, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoalPos.y, 6, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoalPos.z, 6, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _camGoalTarget.x, 6, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _camGoalTarget.y, 6, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _camGoalTarget.z, 6, dt);
        if (camera.position.distanceTo(_camGoalPos) < 0.05) {
          camTransitionRef.current = false;
        }
      }

      controls.update();

      const terrain = terrainRef.current;
      const tokens = tokensRef.current;
      const curBoard = boardRef.current;

      if (terrain && tokens && curBoard) {
        // Update per-hex dice-roll golden pulses, sparkles, sheep/motes & wheat/desert shimmer
        terrain.updateHexAnimations(dt, elapsed, animOn);
        for (const [hexId, entry] of tokens.tokenGroups) {
          entry.group.position.y = entry.baseY + (terrain.hexLiftMap.get(hexId) ?? 0);
          const pop = terrain.tokenPopMap.get(hexId) ?? 1;
          entry.group.scale.set(pop, pop, pop);
        }

        if (animOn) {
          // Grounded physical sway on multi-tiered pine/spruce canopies & oasis palms ONLY
          for (const sg of terrain.swayGroups) {
            const count = sg.mesh.count;
            for (let i = 0; i < count; i++) {
              _mat4.fromArray(sg.baseMatrices, i * 16);
              const phase = sg.phases[i];

              if (sg.kind === 'pine') {
                _euler.set(
                  Math.sin(elapsed * 1.45 + phase) * 0.036,
                  0,
                  Math.cos(elapsed * 1.2 + phase) * 0.04,
                );
              } else {
                _euler.set(
                  Math.sin(elapsed * 1.5 + phase) * 0.075,
                  0,
                  Math.cos(elapsed * 1.3 + phase) * 0.075,
                );
              }
              _quat.setFromEuler(_euler);
              _pos.set(0, 0, 0);
              _scale.set(1, 1, 1);
              _deltaMat.compose(_pos, _quat, _scale);
              _mat4.multiply(_deltaMat);

              sg.mesh.setMatrixAt(i, _mat4);
            }
            sg.mesh.instanceMatrix.needsUpdate = true;
          }

          // Smoothly bobbing 2.4× harbor caravels & subtle billowing sail breeze
          for (const b of tokens.boats) {
            b.group.position.y = b.baseY + Math.sin(elapsed * 1.65 + b.phase) * 0.048;
            b.group.rotation.z = Math.sin(elapsed * 1.25 + b.phase) * 0.042;
            b.group.rotation.x = Math.cos(elapsed * 1.05 + b.phase) * 0.028;
            const sailScaleZ = 1 + Math.sin(elapsed * 2.1 + b.phase) * 0.08;
            b.sailPivot.scale.set(1, 1, sailScaleZ);
          }

          for (const wm of terrain.windmills) {
            wm.blades.rotation.z = -(elapsed * 1.18 + wm.phase);
          }

          if (gameplayRef.current) {
            const gp = gameplayRef.current;
            const pulse = 0.72 + Math.sin(elapsed * 3.6) * 0.24;
            for (const pm of gp.pulseMaterials) {
              pm.mat.opacity = Math.min(1, pm.baseOpacity * (0.78 + pulse * 0.24));
              pm.mat.emissiveIntensity = 0.5 + pulse * 0.42;
            }
            const lrShimmer = 0.48 + (Math.sin(elapsed * 3.1) * 0.5 + 0.5) * 0.56;
            for (const mat of gp.longestRoadMats) {
              mat.emissiveIntensity = lrShimmer;
            }
            for (const ff of gp.flutterFlags) {
              ff.mesh.rotation.y = ff.baseRotY + Math.sin(elapsed * 4.2 + ff.phase) * 0.26;
            }
          }
        }

        // Clean grounded piece drop-in bounce (zero dust sprites)
        if (gameplayRef.current && gameplayRef.current.dropIns.length > 0) {
          for (const d of gameplayRef.current.dropIns) {
            if (!animOn || d.timer >= d.duration) {
              d.timer = d.duration;
              d.group.position.y = d.baseY;
              continue;
            }
            d.timer = Math.min(d.duration, d.timer + dt);
            const t = d.timer / d.duration;
            let offsetY = 0;
            if (t < 0.55) {
              const u = t / 0.55;
              offsetY = 1.25 * (1 - u * u);
            } else {
              const u = (t - 0.55) / 0.45;
              offsetY = Math.sin(u * Math.PI) * 0.18 * (1 - u * 0.35);
            }
            d.group.position.y = d.baseY + offsetY;
          }
        }

        // Robber idle hover / aura + parabolic hop transition (zero floating shadow sprites)
        const rob = tokens.robber;
        if (rob.hopProgress < 1) {
          rob.hopProgress = Math.min(1, rob.hopProgress + dt / rob.hopDuration);
          const p = rob.hopProgress;
          const ease = 1 - Math.pow(1 - p, 3);
          rob.currentPos.lerpVectors(rob.startPos, rob.targetPos, ease);
          const lift = 4 * rob.hopPeak * p * (1 - p);
          rob.root.position.set(rob.currentPos.x, rob.currentPos.y, rob.currentPos.z);
          rob.pawnBody.position.y = lift;
          const shScale = Math.max(0.42, 1 - lift / 3.4);
          rob.shadow.scale.set(shScale, shScale, 1);
          rob.aura.visible = false;

          if (rob.hopProgress >= 1 && pendingRobberImpactRef.current) {
            terrain.triggerRobberImpact(pendingRobberImpactRef.current, animOn);
            pendingRobberImpactRef.current = null;
          }
        } else {
          rob.root.position.copy(rob.targetPos);
          rob.currentPos.copy(rob.targetPos);
          rob.pawnBody.position.y = animOn ? Math.abs(Math.sin(elapsed * 2.1)) * 0.042 : 0;
          rob.shadow.scale.set(1, 1, 1);
          rob.aura.visible = true;
          const auraScale = animOn ? 0.94 + Math.sin(elapsed * 2.2) * 0.08 : 1;
          rob.aura.scale.set(auraScale, auraScale, 1);
        }

        // Hover vertex ring
        const hVid = hoveredVertexRef.current;
        if (hVid && !robberModeRef.current) {
          const v = curBoard.vertices.find((item) => item.id === hVid);
          if (v) {
            const xz = boardToWorldXZ(v.position.x, v.position.y);
            terrain.vertexHoverRing.position.set(xz.x, HEX_TOP_Y + 0.09, xz.z);
            terrain.vertexHoverRing.visible = true;
          }
        } else {
          terrain.vertexHoverRing.visible = false;
        }

        // Top-pip vertex rings
        const showTop = showTopPipsRef.current;
        for (const tp of terrain.topPipRings) {
          tp.visible = showTop;
          if (showTop && animOn) {
            tp.children[1].rotation.y = elapsed * 1.6;
          }
        }

        // Port highlight rings & matching 2:1 resource hex highlights
        const hPid = hoveredPortRef.current;
        const hoveredVertPortId =
          hVid ? curBoard.vertices.find((v) => v.id === hVid)?.portId ?? null : null;
        const activePortId = hPid || hoveredVertPortId;
        const activePort = activePortId
          ? curBoard.ports.find((p) => p.id === activePortId) ?? null
          : null;

        for (const ph of tokens.portHandles) {
          const illuminated = showPortsRef.current || ph.port.id === activePortId;
          ph.ring1.visible = illuminated;
          ph.ring2.visible = illuminated;
          for (const pm of ph.pierMaterials) {
            pm.emissive.setHex(illuminated ? 0xd99b26 : 0x000000);
            pm.emissiveIntensity = illuminated ? 0.36 : 0;
          }
        }

        const matchRes =
          activePort && activePort.type !== 'generic' ? activePort.type : null;
        for (const hex of curBoard.hexes) {
          const hRing = terrain.hexHighlightRings.get(hex.id);
          if (hRing) {
            hRing.visible = matchRes !== null && hex.resource === matchRes;
          }
        }

        // Projected debug IDs
        if (showDebugRef.current && now - lastDebugUpdateRef.current > 90) {
          lastDebugUpdateRef.current = now;
          const rect = renderer.domElement.getBoundingClientRect();
          const projected: DebugLabelItem[] = [];
          for (const v of curBoard.vertices) {
            const xz = boardToWorldXZ(v.position.x, v.position.y);
            _proj.set(xz.x, HEX_TOP_Y + 0.16, xz.z).project(camera);
            if (_proj.z < 1) {
              projected.push({
                id: v.id,
                x: ((_proj.x + 1) / 2) * rect.width,
                y: (-(_proj.y - 1) / 2) * rect.height,
                isPort: v.portId !== null,
              });
            }
          }
          setDebugLabels(projected);
        }

        // Projected hover-only Coach rank tag (#1 Gold / #2 Silver / #3 Bronze)
        const cLabel = gameplayRef.current?.coachMarkerLabelPos;
        if (cLabel) {
          const rect = renderer.domElement.getBoundingClientRect();
          _proj.copy(cLabel.world).project(camera);
          if (_proj.z < 1) {
            const x = Math.round(((_proj.x + 1) / 2) * rect.width);
            const y = Math.round((- (_proj.y - 1) / 2) * rect.height);
            const sig = `${cLabel.rank}:${x}:${y}`;
            if (sig !== lastCoachTagRef.current) {
              lastCoachTagRef.current = sig;
              setCoachTag({ rank: cLabel.rank, x, y });
            }
          }
        } else if (lastCoachTagRef.current !== '') {
          lastCoachTagRef.current = '';
          setCoachTag(null);
        }
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.removeEventListener('start', handleControlsStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      if (gameplayRef.current) {
        gameplayRef.current.dispose();
        gameplayRef.current = null;
      }
      if (terrainRef.current) {
        terrainRef.current.dispose();
        terrainRef.current = null;
      }
      if (tokensRef.current) {
        tokensRef.current.dispose();
        tokensRef.current = null;
      }
      ocean.dispose();
      sky.dispose();
      textures.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, []);

  const hoveredVertex =
    hoveredVertexId && maps ? maps.vertexById.get(hoveredVertexId) ?? null : null;
  const hoveredPort =
    hoveredPortId && maps ? maps.portById.get(hoveredPortId) ?? null : null;

  const getClampedTooltipStyle = (width: number, estHeight: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const maxW = rect?.width ?? 1200;
    const maxH = rect?.height ?? 720;
    let left = tooltipPos.x + 20;
    let top = tooltipPos.y - estHeight / 2;

    if (left + width > maxW - 14) left = tooltipPos.x - width - 20;
    if (left < 14) left = 14;
    if (top < 14) top = 14;
    if (top + estHeight > maxH - 14) top = maxH - estHeight - 14;
    return { left, top, width };
  };

  return (
    <div
      ref={containerRef}
      className="relative flex-1 w-full h-full overflow-hidden select-none bg-[#2b83a8]"
    >
      {/* Dedicated isolated WebGL canvas mount — edge-to-edge open ocean horizon */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Projected Debug Vertex IDs Overlay */}
      {showDebug && debugLabels.length > 0 && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
          {debugLabels.map((lbl) => (
            <span
              key={lbl.id}
              className={`absolute -translate-x-1/2 -translate-y-1/2 px-1 py-px rounded text-[9px] font-mono font-semibold border ${
                lbl.isPort
                  ? 'bg-[#261912]/90 text-[#FDE08A] border-[#D99B26]'
                  : 'bg-[#1A110C]/85 text-[#F6EFE1] border-[#6F523A]'
              }`}
              style={{ left: lbl.x, top: lbl.y }}
            >
              {lbl.id}
            </span>
          ))}
        </div>
      )}

      {/* Projected Hover-Only Coach Rank Tag (#1 Gold / #2 Silver / #3 Bronze) */}
      {coachTag && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden z-30">
          <div
            className={`absolute -translate-x-1/2 -translate-y-1/2 px-2 py-0.5 rounded-md border font-mono text-[11px] font-bold shadow-[0_6px_16px_rgba(0,0,0,0.6)] whitespace-nowrap ${
              coachTag.rank === 1
                ? 'bg-[#D99B26] border-[#FFFBEB] text-[#1F140F]'
                : coachTag.rank === 2
                  ? 'bg-[#CBD5E1] border-[#FFFFFF] text-[#1E293B]'
                  : 'bg-[#CD7F32] border-[#FED7AA] text-[#1F140F]'
            }`}
            style={{ left: coachTag.x, top: coachTag.y }}
          >
            #{coachTag.rank} Coach
          </div>
        </div>
      )}

      {/* Armed Move Robber or Gameplay Prompt banner */}
      {(robberMode || gameOverlay?.bannerText) && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2A1B14]/95 border border-[#D99B26]/80 text-[#F6EFE1] text-xs font-medium shadow-lg pointer-events-none">
          <ShieldAlert className="w-4 h-4 text-[#F0C259] shrink-0" />
          <span>
            {gameOverlay?.bannerText ??
              'Move Robber active — click any hex other than the current Robber tile'}
          </span>
        </div>
      )}

      {/* Subtle loading state (no backdrop-filter over WebGL) */}
      {loading && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#062E41]/48 pointer-events-none">
          <div className="px-5 py-3 rounded-lg bg-[#2B1C14]/95 border border-[#6F523A] text-[#F6EFE1] text-sm font-medium shadow-xl">
            Generating 3D Mediterranean island…
          </div>
        </div>
      )}

      {/* Floating Parchment Tooltip — Hovered Vertex */}
      {hoveredVertex && board && maps && !robberMode && (
        <div
          className="pointer-events-none absolute z-40 rounded-lg bg-[#F6EFE1] text-[#231A13] border border-[#8E6F4E] shadow-[0_14px_32px_rgba(6,18,28,0.5)] px-3.5 py-2.5"
          style={getClampedTooltipStyle(242, 168)}
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#D9C7A8]">
            <span className="font-mono text-xs font-semibold text-[#5C3F28] tabular-nums">
              {hoveredVertex.id}
            </span>
            <span className="text-xs font-semibold text-[#231A13] tabular-nums">
              {hoveredVertex.totalPips} {hoveredVertex.totalPips === 1 ? 'pip' : 'pips'}
            </span>
          </div>

          <div className="mt-2 space-y-1.5">
            {hoveredVertex.adjacentHexIds.map((hid) => {
              const h = maps.hexById.get(hid);
              if (!h) return null;
              const meta = RESOURCE_META[h.resource];
              const isBlocked = h.id === board.robberHexId;
              const isRed = h.numberToken === 6 || h.numberToken === 8;
              return (
                <div
                  key={hid}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ResourceSwatchIcon resource={h.resource} size={14} />
                    <span className="font-medium truncate">{meta.label}</span>
                    {isBlocked && (
                      <span className="text-[10px] font-semibold text-[#B91C1C] whitespace-nowrap">
                        · Blocked by Robber
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums">
                    <span
                      className={`font-semibold ${
                        isRed ? 'text-[#B91C1C]' : 'text-[#3C291C]'
                      }`}
                    >
                      {h.numberToken ?? '—'}
                    </span>
                    <span className="text-[11px] text-[#735B44]">({h.pips})</span>
                  </div>
                </div>
              );
            })}
          </div>

          {hoveredVertex.portId && (() => {
            const p = maps.portById.get(hoveredVertex.portId);
            if (!p) return null;
            return (
              <div className="mt-2 pt-1.5 border-t border-[#D9C7A8] flex items-center gap-1.5 text-xs font-semibold text-[#155E75]">
                <Anchor className="w-3.5 h-3.5 shrink-0" />
                <span>{p.label}</span>
              </div>
            );
          })()}

          {maps.topPipSet.has(hoveredVertex.id) && (
            <div className="mt-1.5 text-[11px] font-semibold text-[#9A650B]">
              Highest-pip intersection on this board
            </div>
          )}
        </div>
      )}

      {/* Floating Parchment Tooltip — Hovered Port */}
      {hoveredPort && !hoveredVertex && board && !robberMode && (
        <div
          className="pointer-events-none absolute z-40 rounded-lg bg-[#F6EFE1] text-[#231A13] border border-[#8E6F4E] shadow-[0_14px_32px_rgba(6,18,28,0.5)] px-3.5 py-2.5"
          style={getClampedTooltipStyle(228, 108)}
        >
          <div className="flex items-center gap-2 pb-1.5 border-b border-[#D9C7A8]">
            <Anchor className="w-3.5 h-3.5 text-[#155E75] shrink-0" />
            <span className="font-semibold text-xs">{hoveredPort.label}</span>
          </div>
          <div className="mt-1.5 space-y-1 text-[11px] text-[#523F2E]">
            <div className="flex justify-between gap-2">
              <span>Dock vertices</span>
              <span className="font-mono font-semibold tabular-nums">
                {hoveredPort.vertexIds[0]}, {hoveredPort.vertexIds[1]}
              </span>
            </div>
            {hoveredPort.type !== 'generic' ? (
              <div className="flex justify-between gap-2">
                <span>Matching tiles</span>
                <span className="font-mono font-semibold tabular-nums">
                  {board.stats.resourceCounts[hoveredPort.type]}{' '}
                  {RESOURCE_META[hoveredPort.type].label}
                </span>
              </div>
            ) : (
              <div>Trade any 3 identical resources for 1.</div>
            )}
          </div>
        </div>
      )}

      {/* Quiet bottom-left board summary line (unboxed metadata) */}
      {board && (
        <div className="pointer-events-none absolute bottom-4 left-5 z-20 flex flex-wrap items-center gap-2 text-[11px] text-[#E6F4F9]/92 drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]">
          <span className="font-mono tabular-nums">{board.stats.hexCount} hexes</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{board.stats.vertexCount} vertices</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{board.stats.edgeCount} edges</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {board.stats.portCount} ports ({board.stats.distinctPortVertexCount} vertices)
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            Peak {board.stats.topPipValue} pips
          </span>
          <span aria-hidden="true">·</span>
          <span>Drag to orbit · Scroll to zoom</span>
        </div>
      )}
    </div>
  );
}
