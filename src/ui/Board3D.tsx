import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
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
  createPieceKit,
  robberSpot,
  type GameplayHighlightSpec,
  type GameplayLayerHandle,
  type PieceKit,
  type TokensPortsRobberHandle,
} from './three/pieceBuilder';
import { windTime } from './three/materials';
import { loadArtKit, type ArtKit } from './three/modelRegistry';
import { createPropKit, type PropKit } from './three/props';
import { createLetteringKit, type LetteringKit } from './three/textures';
import {
  createMediterraneanOcean,
  createSkyDome, horizonUniforms,
  KEY_LIGHT_DIRECTION,
  skySunAzimuth,
  type OceanHandle,
  type SkyDomeHandle,
} from './three/waterShader';

/** Everything the scene builders need, ready only once the local art has been decoded. */
interface SceneKit {
  art: ArtKit;
  props: PropKit;
  pieces: PieceKit;
  lettering: LetteringKit;
}

export type GraphicsQuality = 'auto' | 'high' | 'low';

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
  quality?: GraphicsQuality;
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
  quality = 'auto',
}: Board3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);

  const [hoveredVertexId, setHoveredVertexId] = useState<string | null>(null);
  const [hoveredPortId, setHoveredPortId] = useState<string | null>(null);
  const [tooltipPos, setTooltipPos] = useState<ProjectedTooltip>({ x: 0, y: 0 });
  const [debugLabels, setDebugLabels] = useState<DebugLabelItem[]>([]);
  const [artReady, setArtReady] = useState(false);
  const [artProgress, setArtProgress] = useState(0);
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
  const kitRef = useRef<SceneKit | null>(null);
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

  // Default framing: about 50 degrees down, fitted so island, harbours and sails stay inside the view
  const applyCameraPreset = (preset: CameraPreset) => {
    const radius = (terrainRef.current?.radiusWorld ?? 12.2) + 2.1;
    const cam = cameraRef.current;
    const aspect = cam?.aspect ?? 1.6;
    const half = Math.tan(THREE.MathUtils.degToRad((cam?.fov ?? 35) / 2));
    const top = preset === 'topdown';
    // vertical extent shrinks with the viewing angle; horizontal extent limits narrow windows
    const dist = Math.max((radius * (top ? 1.0 : gameOverlay ? 1.13 : 1.05)) / half, (radius * 0.99) / (half * aspect));
    _camGoalTarget.set(0, 0.3, top ? 0 : radius * 0.035);
    const el = THREE.MathUtils.degToRad(top ? 87.5 : 37);
    const az = top ? 0 : 0.1;
    _camGoalPos.set(
      _camGoalTarget.x + Math.sin(az) * Math.cos(el) * dist,
      _camGoalTarget.y + Math.sin(el) * dist,
      _camGoalTarget.z + Math.cos(az) * Math.cos(el) * dist,
    );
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
    kit: SceneKit,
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
    const terrain = buildTerrainDiorama(nextBoard, kit.art, kit.props);
    const tokens = buildTokensPortsAndRobber(nextBoard, kit.art, kit.props, kit.pieces, kit.lettering);
    scene.add(terrain.root);
    scene.add(tokens.root);
    terrainRef.current = terrain;
    tokensRef.current = tokens;

    // Safeguard 1: Update fixed-size 30-hex ocean seafoam perimeter array
    ocean.setIslandHexes(terrain.hexCentersXZ, nextBoard.stats.hexSize * BOARD_SCALE);

    // Shadow frustum hugs the island plus its harbours on both map sizes
    if (sunLightRef.current) {
      const bound = terrain.radiusWorld + 2.4;
      const cam = sunLightRef.current.shadow.camera;
      cam.left = -bound;
      cam.right = bound;
      cam.top = bound * 0.86;
      cam.bottom = -bound * 0.86;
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
    const kit = kitRef.current;
    const ocean = oceanRef.current;
    if (!artReady || !scene || !kit || !ocean || !board) return;

    const boardKey = `${board.mode}::${board.seed}`;
    if (prevBoardKeyRef.current !== boardKey) {
      rebuildIsland(scene, kit, board, ocean);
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

        tokens.robber.startPos.copy(tokens.robber.currentPos);
        tokens.robber.targetPos.copy(robberSpot(targetHex));
        const dist = tokens.robber.startPos.distanceTo(tokens.robber.targetPos);
        tokens.robber.hopDuration = Math.min(0.6, Math.max(0.38, dist * 0.08));
        tokens.robber.hopPeak = Math.min(2.6, Math.max(1.2, dist * 0.25));
        tokens.robber.hopProgress = animationsRef.current ? 0 : 1;
        tokens.robber.currentHexId = targetHex.id;
        if (!animationsRef.current) {
          tokens.robber.currentPos.copy(tokens.robber.targetPos);
          tokens.robber.root.position.copy(tokens.robber.targetPos);
          pendingRobberImpactRef.current = null;
        } else {
          pendingRobberImpactRef.current = targetHex.id;
        }
      }
    }
  }, [board, artReady]);

  // Rebuild gameplay pieces & legal target overlays whenever overlay state updates
  useEffect(() => {
    const scene = sceneRef.current;
    const kit = kitRef.current;
    if (!artReady || !scene || !kit) return;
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
      kit.pieces,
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
  }, [board, gameOverlay, artReady]);

  useEffect(() => {
    if (!showDebug) setDebugLabels([]);
  }, [showDebug]);

  // Initialize Three.js WebGLRenderer, sunset sky dome, open ocean shader, lighting & controls ONCE
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isSoftwareGl = quality === 'low' || (quality === 'auto' && detectSoftwareGl());
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    // three r182+ folds the old "soft" type into PCFShadowMap (hardware filtered, soft by default)
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.setSize(mount.clientWidth || 800, mount.clientHeight || 600);
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x5faed1);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      35,
      (mount.clientWidth || 800) / Math.max(1, mount.clientHeight || 600),
      1,
      2600,
    );
    camera.position.set(1.7, 18.0, 14.2);
    cameraRef.current = camera;

    // Safeguard 2: Clamp polar angle so camera stays above ocean horizon & avoids muddy silhouettes
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 7;
    controls.maxDistance = 62;
    controls.minPolarAngle = 0.12;
    controls.maxPolarAngle = Math.PI * 0.45;
    // panning slides along the sea and stays near the island: it can never dip the camera to the waterline
    controls.screenSpacePanning = false;
    controls.target.set(0, 0.35, 0);
    controls.update();
    const keepOverIsland = () => {
      const t = controls.target;
      const len = Math.hypot(t.x, t.z);
      const k = len > 6 ? 6 / len : 1;
      const dx = t.x * k - t.x;
      const dz = t.z * k - t.z;
      const dy = 0.35 - t.y;
      if (!dx && !dz && Math.abs(dy) < 1e-4) return;
      t.set(t.x + dx, 0.35, t.z + dz);
      camera.position.x += dx;
      camera.position.y += dy;
      camera.position.z += dz;
    };
    controls.addEventListener('change', keepOverIsland);
    controlsRef.current = controls;

    (window as unknown as { __hxView?: (az: number, el: number, dist: number, tx?: number, tz?: number) => void }).__hxView = (az, el, dist, tx = 0, tz = 0) => {
      camTransitionRef.current = false;
      controls.minDistance = Math.min(controls.minDistance, dist);
      controls.target.set(tx, 0.3, tz);
      camera.position.set(tx + Math.sin(az) * Math.cos(el) * dist, 0.3 + Math.sin(el) * dist, tz + Math.cos(az) * Math.cos(el) * dist);
    };
    const handleControlsStart = () => {
      camTransitionRef.current = false;
    };
    controls.addEventListener('start', handleControlsStart);

    // One warm sun casts every shadow; the photographed sky supplies all fill light.
    const sunLight = new THREE.DirectionalLight(0xffcf94, 3.3);
    sunLight.position.copy(KEY_LIGHT_DIRECTION).multiplyScalar(42);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(4096, 4096);
    sunLight.shadow.camera.near = 8;
    sunLight.shadow.camera.far = 80;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.018;
    sunLight.shadow.radius = 2.2;
    scene.add(sunLight);
    sunLightRef.current = sunLight;
    const bounce = new THREE.HemisphereLight(0xffc49a, 0x55607a, 0.5);
    scene.add(bounce);
    // low orange rim from the setting sun behind the island
    const rim = new THREE.DirectionalLight(0xff8a2e, 1.5);
    rim.position.set(0, 9, -40);
    scene.add(rim);

    const ocean = createMediterraneanOcean();
    scene.add(ocean.mesh);
    oceanRef.current = ocean;

    let envTarget: THREE.WebGLRenderTarget | null = null;
    let cancelled = false;
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    void (async () => {
      // lettering is painted to canvas, so the display face has to be ready first
      const fonts = document.fonts?.load('800 64px "Bitter Variable"', '0123456789:?').catch(() => []);
      const [art] = await Promise.all([
        loadArtKit(maxAniso, (done, total) => {
          if (!cancelled) setArtProgress(Math.round((done / Math.max(1, total)) * 100));
        }),
        fonts,
      ]);
      if (cancelled) {
        art.dispose();
        return;
      }
      let turn = 0;
      if (art.sky) {
        // rotate the photographed sky so its sun stands where our sun stands
        turn = 0.9;
        const pmrem = new THREE.PMREMGenerator(renderer);
        envTarget = pmrem.fromEquirectangular(art.sky);
        pmrem.dispose();
        scene.environment = envTarget.texture;
        scene.environmentRotation.set(0, turn, 0);
        scene.environmentIntensity = 0.5;
      } else bounce.intensity = 1.5;
      const sky = createSkyDome();
      scene.add(sky.mesh);
      skyRef.current = sky;
      const props = createPropKit(art);
      kitRef.current = { art, props, pieces: createPieceKit(art, props), lettering: createLetteringKit(maxAniso) };
      (window as unknown as { __hxReady?: boolean }).__hxReady = true; // for screenshot automation
      setArtReady(true); // the board and gameplay effects build the island from here
    })();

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

    let frameId = 0;
    let disposed = false;
    let elapsed = 0;
    let lastTime = performance.now();
    let frameNo = 0;
    let slowFrames = 0;
    let pixelRatio = renderer.getPixelRatio();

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
        windTime.value = elapsed;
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

        tokens.faceCamera(camera.position.x - controls.target.x, camera.position.z - controls.target.z, dt);

        if (animOn) {
          // foliage, crops and banners sway in their vertex shaders; only whole objects move here
          tokens.updateBoats(elapsed);

          for (const wm of terrain.windmills) {
            // a slow, heavy turn with a gentle gust (about 1.5 rpm)
            wm.blades.rotation.z = -(elapsed * 0.16 + 0.05 * Math.sin(elapsed * 0.4 + wm.phase) + wm.phase);
            // the cap turns with the viewer so the sails are never seen edge-on
            if (wm.blades.parent) wm.blades.parent.rotation.y = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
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
          }
        }

        // New pieces fall, squash on contact, then ring down like a damped spring
        if (gameplayRef.current && gameplayRef.current.dropIns.length > 0) {
          for (const d of gameplayRef.current.dropIns) {
            if (!animOn || d.timer >= d.duration) {
              d.timer = d.duration;
              d.group.position.y = d.baseY;
              d.group.scale.set(1, 1, 1);
              continue;
            }
            d.timer = Math.min(d.duration, d.timer + dt);
            const fall = 0.24;
            if (d.timer < fall) {
              const u = d.timer / fall;
              d.group.position.y = d.baseY + 1.6 * (1 - u * u);
              d.group.scale.set(0.96, 1.06, 0.96);
            } else {
              const u = d.timer - fall;
              const ring = Math.exp(-u * 8) * Math.cos(u * 30);
              d.group.position.y = d.baseY;
              d.group.scale.set(1 + ring * 0.13, 1 - ring * 0.2, 1 + ring * 0.13);
            }
          }
        }

        // Robber: one parabolic leap, heavy landing, then stands still (breathing only)
        const rob = tokens.robber;
        if (rob.hopProgress < 1) {
          rob.hopProgress = Math.min(1, rob.hopProgress + dt / rob.hopDuration);
          const p = rob.hopProgress;
          rob.currentPos.lerpVectors(rob.startPos, rob.targetPos, p * p * (3 - 2 * p));
          const lift = 4 * rob.hopPeak * p * (1 - p);
          rob.root.position.copy(rob.currentPos);
          rob.pawnBody.position.y = lift;
          rob.pawnBody.rotation.x = Math.sin(p * Math.PI) * 0.22;
          rob.pawnBody.scale.set(1, 1, 1);
          const sh = 0.72 * Math.max(0.4, 1 - lift / 3.4);
          rob.shadow.scale.set(sh, 1, sh);
          if (rob.hopProgress >= 1) {
            rob.landing = 0;
            if (pendingRobberImpactRef.current) {
              terrain.triggerRobberImpact(pendingRobberImpactRef.current, animOn);
              pendingRobberImpactRef.current = null;
            }
          }
        } else {
          rob.root.position.copy(rob.targetPos);
          rob.currentPos.copy(rob.targetPos);
          rob.pawnBody.rotation.x = 0;
          rob.pawnBody.position.y = 0;
          rob.shadow.scale.set(0.72, 1, 0.72);
          rob.landing = Math.min(1, rob.landing + dt / 0.5);
          const squash = animOn ? Math.exp(-rob.landing * 5) * Math.cos(rob.landing * 14) * (1 - rob.landing) * 0.24 : 0;
          const breath = animOn ? Math.sin(elapsed * 1.7) * 0.008 : 0;
          rob.pawnBody.scale.set(1 + squash * 0.6, 1 - squash + breath, 1 + squash * 0.6);
        }

        // Hover vertex ring
        const hVid = hoveredVertexRef.current;
        if (hVid && !robberModeRef.current) {
          const v = curBoard.vertices.find((item) => item.id === hVid);
          if (v) {
            const xz = boardToWorldXZ(v.position.x, v.position.y);
            terrain.vertexHoverRing.position.set(xz.x, HEX_TOP_Y + 0.05, xz.z);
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

      // Shadows follow the animation at a third of the frame rate: invisible at this scale, a large saving
      if (!isSoftwareGl && (frameNo % 3 === 0 || camTransitionRef.current)) renderer.shadowMap.needsUpdate = true;
      frameNo += 1;
      {
        // The sunset is composed in screen space: keep the island below a horizon that rises out of
        // frame as the player tilts towards top-down.
        const dx = camera.position.x - controls.target.x;
        const dz = camera.position.z - controls.target.z;
        const el = Math.atan2(camera.position.y - controls.target.y, Math.hypot(dx, dz));
        const az = Math.atan2(dx, dz);
        renderer.getDrawingBufferSize(horizonUniforms.uRes.value);
        const { x: w, y: h } = horizonUniforms.uRes.value;
        const tilt = THREE.MathUtils.smoothstep(el, 0.75, 1.25);
        const halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
        horizonUniforms.uSunX.value = Math.cos(az) > 0.2 ? Math.tan(az) / halfW : az > 0 ? 3 : -3;
        const offset = -Math.round((gameplayRef.current ? 0.06 : 0.15) * (1 - tilt) * h);
        if (!camera.view || camera.view.offsetY !== offset || camera.view.fullWidth !== w || camera.view.fullHeight !== h) {
          camera.setViewOffset(w, h, 0, offset, w, h);
        }
        // The painted horizon may never slice the island's own water, nor sit above the sea's true horizon
        camera.updateMatrixWorld();
        const trueHorizon = Math.tan(el) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) + (2 * offset) / h;
        const painted = Math.max(0.37 + tilt * 1.34, ocean.islandTop(camera) + 0.07);
        horizonUniforms.uHorizon.value = Math.min(painted, trueHorizon - 0.004);
      }
      renderer.render(scene, camera);

      // Hold 60 fps on weak GPUs by lowering resolution in small steps instead of dropping effects
      if (!isSoftwareGl && quality === 'auto' && frameNo > 90) {
        slowFrames = dt > 0.0215 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
        if (slowFrames > 50 && pixelRatio > 0.85) {
          pixelRatio = Math.max(0.85, pixelRatio * 0.86);
          renderer.setPixelRatio(pixelRatio);
          slowFrames = 0;
        }
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      cancelled = true;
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
      skyRef.current?.dispose();
      skyRef.current = null;
      const kit = kitRef.current;
      if (kit) {
        kit.pieces.dispose();
        kit.props.dispose();
        kit.lettering.dispose();
        kit.art.dispose();
        kitRef.current = null;
      }
      envTarget?.dispose();
      sunLight.shadow.map?.dispose();
      oceanRef.current = null;
      sceneRef.current = null;
      prevBoardKeyRef.current = null;
      setArtReady(false);
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [quality]);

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

      {!artReady && (
        <div role="status" className="pointer-events-none absolute inset-x-0 top-1/2 z-30 mx-auto w-64 -translate-y-1/2 rounded-xl bg-[#1D130D]/90 px-4 py-3 text-center text-xs text-[#F6EFE1]">
          Carving the island… {artProgress}%
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#4A3628]">
            <div className="h-full bg-[#E5B23E]" style={{ width: `${artProgress}%` }} />
          </div>
        </div>
      )}

      {/* Quiet bottom-left board summary line (studio only) */}
      {board && !gameOverlay && (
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
          <span>Drag to orbit · Scroll to zoom</span>
        </div>
      )}
    </div>
  );
}
