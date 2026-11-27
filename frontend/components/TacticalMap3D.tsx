"use client";

import { useEffect, useRef, useState, useMemo } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  Compass,
  Radio,
  Route,
  Target,
  Box,
  MapPin,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { STATUS_COLORS, ROLE_STATUS_MAP } from "@/lib/status";
import { Chip, IconButton } from "@/components/ui";
import type { Geofence, LinkMetrics, Position, SwarmState, UAVRole } from "@/types/swarm";
import type { IncidentAnalysis } from "@/components/dashboard/useDashboardState";

type Props = {
  swarmState: SwarmState;
  selectedUavId: string | null;
  selectedPoiId: string | null;
  onSelectUav: (id: string | null) => void;
  onSelectPoi: (id: string | null) => void;
  onSelectLink: (link: LinkMetrics) => void;
  history: readonly SwarmState[];
  incident?: IncidentAnalysis | null;
  className?: string;
};

const edgeKey = (a: string, b: string) => [a, b].sort().join("/");

function dispose(object: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  object.traverse((child) => {
    if ("geometry" in child) geometries.add(child.geometry as THREE.BufferGeometry);
    if ("material" in child) {
      const entries = Array.isArray(child.material) ? child.material : [child.material];
      entries.forEach((material) => materials.add(material as THREE.Material));
    }
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => {
    if ("map" in material && material.map instanceof THREE.Texture) material.map.dispose();
    material.dispose();
  });
}

/**
 * Minimal dark chip label (12px, clean dark background, no bright bulky box)
 */
function createLabelSprite(text: string, dotColor: string, size: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 340;
  canvas.height = 72;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.Object3D();

  const fontSize = 26;
  ctx.font = `600 ${fontSize}px "Geist Mono", monospace`;
  const textWidth = ctx.measureText(text).width;
  const paddingX = 20;
  const pillWidth = Math.min(canvas.width - 8, textWidth + paddingX * 2 + 18);
  const pillHeight = 44;
  const startX = (canvas.width - pillWidth) / 2;
  const startY = (canvas.height - pillHeight) / 2;

  // Background #09090d with high opacity
  ctx.fillStyle = "rgba(9, 9, 13, 0.94)";
  ctx.beginPath();
  ctx.roundRect(startX, startY, pillWidth, pillHeight, 3);
  ctx.fill();

  // Border hairline: rgba(236,230,223,0.22)
  ctx.strokeStyle = "rgba(236, 230, 223, 0.22)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Status indicator dot
  ctx.fillStyle = dotColor;
  ctx.beginPath();
  ctx.arc(startX + 16, startY + pillHeight / 2, 5.5, 0, Math.PI * 2);
  ctx.fill();

  // Label text
  ctx.fillStyle = "#ece6df";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, startX + 30, startY + pillHeight / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }));
  sprite.scale.set(size * 13.0, size * 2.8, 1);
  sprite.renderOrder = 30;
  return sprite;
}

function line(points: THREE.Vector3[], color: string, opacity: number, dash = 0) {
  const opts = { color, opacity, transparent: opacity < 1, depthWrite: false };
  const material = dash
    ? new THREE.LineDashedMaterial({ ...opts, dashSize: dash, gapSize: dash * 0.7 })
    : new THREE.LineBasicMaterial(opts);
  const result = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material);
  if (dash) result.computeLineDistances();
  return result;
}

/**
 * Enhanced warm-neutral terrain with hillshade, 16-30% luminance, and readable contour lines
 */
function createTerrain(span: number, datum: number, station: THREE.Vector3) {
  const world = new THREE.Group();
  const width = span * 1.65;
  const riverAt = (x: number) => -0.3 + 0.11 * Math.sin(x * 9) + 0.12 * x;
  const riverDistance = (x: number, z: number) => Math.abs(z - riverAt(x));

  const height = (x: number, z: number) => {
    const ridge = Math.sin(x * 12 + Math.cos(z * 7)) * Math.cos(z * 11);
    const folds = (0.5 + ridge / 2) ** 2.2;
    const river = Math.min(1, riverDistance(x, z) / 0.05);
    const surface = datum - span * (0.01 + (1 - river) * 0.065 + (1 - folds) * river * 0.045);
    const stationDistance = Math.hypot(x - station.x / span, z - station.z / span);
    return THREE.MathUtils.lerp(
      station.y - span * 0.002,
      surface,
      THREE.MathUtils.smoothstep(stationDistance, 0.018, 0.075)
    );
  };

  const segments = 140;
  const geometry = new THREE.PlaneGeometry(width, width, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const vertices = geometry.attributes.position;
  const colors = new Float32Array(vertices.count * 3);

  // Warm-neutral desaturated terrain (derived from #ece6df token, ~16% to 28% luminance)
  const low = new THREE.Color("#27252c"); // ~16% luminance
  const high = new THREE.Color("#4a4550"); // ~28% luminance
  const bank = new THREE.Color("#322f38");
  const contourColor = new THREE.Color("#5f5866");
  const color = new THREE.Color();

  const contourInterval = span * 0.012; // Contour line spacing

  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i) / span;
    const z = vertices.getZ(i) / span;
    const y = height(x, z);
    vertices.setY(i, y);

    const normH = Math.min(1, Math.max(0, (y - datum) / (span * 0.055) + 0.6));
    color.copy(low).lerp(high, normH);

    if (riverDistance(x, z) < 0.047) {
      color.lerp(bank, 0.6);
    }

    // Elevation contour line effect
    const contourDist = Math.abs((y % contourInterval) - contourInterval / 2);
    if (contourDist < contourInterval * 0.08) {
      color.lerp(contourColor, 0.55);
    }

    color.toArray(colors, i * 3);
  }

  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const ground = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.85,
      metalness: 0.05,
    })
  );
  ground.receiveShadow = true;
  world.add(ground);

  // River channel
  const water = new THREE.PlaneGeometry(width, 1, 120, 1);
  water.rotateX(-Math.PI / 2);
  const waterVertices = water.attributes.position;
  for (let i = 0; i < waterVertices.count; i++) {
    const x = waterVertices.getX(i) / span;
    waterVertices.setY(i, datum - span * 0.052);
    waterVertices.setZ(i, (riverAt(x) + Math.sign(waterVertices.getZ(i)) * 0.024) * span);
  }
  water.computeVertexNormals();
  world.add(
    new THREE.Mesh(
      water,
      new THREE.MeshStandardMaterial({ color: "#191822", roughness: 0.35, metalness: 0.1 })
    )
  );

  return { world, height };
}

/**
 * UAV 3D marker (2x larger) with distinct role geometry:
 * - RELAY: diamond (octahedron)
 * - BACKUP_RELAY: hollow diamond ring
 * - SURVEYOR: circle / quadcopter disc
 * - RTB: triangle
 */
function createUavMarker(role: UAVRole, color: string, failed: boolean, size: number) {
  const craft = new THREE.Group();
  const markerScale = size * 1.35; // ~2x larger presence than initial

  const shell = new THREE.MeshStandardMaterial({ color: "#16171d", metalness: 0.5, roughness: 0.5 });
  const arm = new THREE.MeshStandardMaterial({ color: "#363842", metalness: 0.4, roughness: 0.4 });
  const accent = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.45 });
  const disc = new THREE.MeshBasicMaterial({
    color: "#ece6df",
    transparent: true,
    opacity: failed ? 0.06 : 0.25,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const box = (w: number, h: number, d: number, material: THREE.Material) =>
    new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);

  // Base quadcopter chassis
  craft.add(box(1.2, 0.35, 1.5, shell));
  const canopy = box(0.85, 0.2, 0.9, accent);
  canopy.position.set(0, 0.22, -0.1);
  craft.add(canopy);

  for (const direction of [-1, 1]) {
    const spar = box(0.15, 0.13, 3.5, arm);
    spar.rotation.y = (direction * Math.PI) / 4;
    craft.add(spar);
    for (const side of [-1, 1]) {
      const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.24, 12), accent);
      motor.position.set(side * 1.2, 0.05, direction * side * 1.2);
      craft.add(motor);
      const rotor = new THREE.Mesh(new THREE.CircleGeometry(0.72, 24), disc);
      rotor.rotation.x = -Math.PI / 2;
      rotor.position.copy(motor.position).y += 0.15;
      craft.add(rotor);
    }
  }

  // Role Shape Glyphs on roof of vehicle
  if (role === "RELAY") {
    // Solid Diamond (Octahedron)
    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.75),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6 })
    );
    diamond.position.y = 0.85;
    craft.add(diamond);
  } else if (role === "BACKUP_RELAY") {
    // Hollow Diamond (Ring rotated 45 deg)
    const hollowDiamond = new THREE.Mesh(
      new THREE.RingGeometry(0.65, 0.85, 4),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
    );
    hollowDiamond.rotation.x = -Math.PI / 2;
    hollowDiamond.position.y = 0.85;
    craft.add(hollowDiamond);
  } else if (role === "RTB") {
    // Triangle
    const triangle = new THREE.Mesh(
      new THREE.CircleGeometry(0.8, 3),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
    );
    triangle.rotation.x = -Math.PI / 2;
    triangle.position.y = 0.85;
    craft.add(triangle);
  } else {
    // SURVEYOR: Circular beacon halo
    const circleHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.75, 24),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
    );
    circleHalo.rotation.x = -Math.PI / 2;
    circleHalo.position.y = 0.85;
    craft.add(circleHalo);
  }

  craft.scale.setScalar(markerScale);
  craft.rotation.z = failed ? 0.35 : 0;
  return craft;
}

export default function TacticalMap3D(props: Props) {
  const {
    swarmState,
    selectedUavId,
    selectedPoiId,
    onSelectUav,
    onSelectPoi,
    onSelectLink,
    history,
    incident = null,
    className,
  } = props;

  const mount = useRef<HTMLDivElement>(null);
  const rendererActions = useRef<{
    reset: () => void;
    top: () => void;
    follow: () => void;
  } | null>(null);

  const [layers, setLayers] = useState({
    links: true,
    trails: true,
    waypoints: true,
    geofence: true,
    coverage: true,
  });
  const [legendOpen, setLegendOpen] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [hoveredEntity, setHoveredEntity] = useState<string | null>(null);

  const current = useRef({ props, layers, hoveredEntity });
  useEffect(() => {
    current.current = { props, layers, hoveredEntity };
  }, [props, layers, hoveredEntity]);

  const fenceKey = JSON.stringify(swarmState.geofence ?? null);
  const session = swarmState.metrics.session_id;

  // Selected UAV path or primary Lifeline for HUD display
  const selectedUav = selectedUavId ? swarmState.uavs[selectedUavId] : null;
  const pathHud = useMemo(() => {
    const fmt = (id: string) => (id === "__gcs__" || id === "GCS" ? "GCS" : id.toUpperCase());
    if (selectedUav) {
      if (selectedUav.path_to_gcs.length <= 1) {
        return { label: "ROUTE", text: `${fmt(selectedUav.id)} [DISCONNECTED]` };
      }
      const hops = Math.max(0, selectedUav.path_to_gcs.length - 1);
      return {
        label: "ROUTE",
        text: `${selectedUav.path_to_gcs.map(fmt).join(" → ")} · ${hops} hop${hops === 1 ? "" : "s"}`,
      };
    }
    let bestPath: string[] = [];
    for (const u of Object.values(swarmState.uavs)) {
      if (u.path_to_gcs.length > bestPath.length) {
        bestPath = u.path_to_gcs;
      }
    }
    if (!bestPath.length) return null;
    const hops = Math.max(0, bestPath.length - 1);
    return {
      label: "LIFELINE",
      text: `${bestPath.map(fmt).join(" → ")} · ${hops} hop${hops === 1 ? "" : "s"}`,
    };
  }, [selectedUav, swarmState.uavs]);

  useEffect(() => {
    const node = mount.current;
    if (!node) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
      queueMicrotask(() => setUnavailable(false));
    } catch {
      queueMicrotask(() => setUnavailable(true));
      return;
    }

    const fence = JSON.parse(fenceKey) as Geofence | null;
    const initialPoints = [
      current.current.props.swarmState.gcs.position,
      ...Object.values(current.current.props.swarmState.pois).map((p) => p.position),
      ...Object.values(current.current.props.swarmState.uavs).map((u) => u.position),
    ];
    const low = fence?.min ?? ([0, 1, 2].map((axis) => Math.min(0, ...initialPoints.map((p) => p[axis]))) as Position);
    const high = fence?.max ?? ([0, 1, 2].map((axis) => Math.max(1, ...initialPoints.map((p) => p[axis]))) as Position);
    const span = Math.max(high[0] - low[0], high[1] - low[1], 40);
    const originX = (low[0] + high[0]) / 2;
    const originY = (low[1] + high[1]) / 2;
    const project = ([x, y, alt]: Position) => new THREE.Vector3(x - originX, alt, originY - y);
    const size = span * 0.011;

    renderer.setPixelRatio(Math.min(1.75, devicePixelRatio));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.style.display = "block";
    renderer.domElement.setAttribute("aria-label", "Tactical 3D Swarm Map");
    node.append(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#09090d");
    scene.fog = new THREE.FogExp2("#09090d", 0.32 / span);

    // Hillshade-style lighting (low ambient + single directional light)
    scene.add(new THREE.HemisphereLight("#ece6df", "#101014", 1.2));
    const sun = new THREE.DirectionalLight("#ece6df", 2.3);
    sun.position.set(-span * 0.8, span * 1.2, span * 0.5);
    scene.add(sun);

    // Terrain & ground relief
    const { world: terrainWorld, height: terrainHeight } = createTerrain(
      span,
      low[2],
      project(current.current.props.swarmState.gcs.position)
    );
    scene.add(terrainWorld);

    // Hairline radial-falloff 100m ground reference grid
    const floorY = low[2] - 0.15;
    const boxMinX = low[0] - originX;
    const boxMaxX = high[0] - originX;
    const boxMinZ = originY - high[1];
    const boxMaxZ = originY - low[1];
    const gridLinesGroup = new THREE.Group();

    // 100m grid lines clipped to bounding box floor
    const gridStep = 100;
    const gridMat = new THREE.LineBasicMaterial({
      color: "#ece6df",
      transparent: true,
      opacity: 0.07, // 6-8% opacity
      depthWrite: false,
    });

    for (let x = Math.ceil(boxMinX / gridStep) * gridStep; x <= boxMaxX; x += gridStep) {
      const g = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(x, floorY, boxMinZ),
        new THREE.Vector3(x, floorY, boxMaxZ),
      ]);
      gridLinesGroup.add(new THREE.Line(g, gridMat));
    }
    for (let z = Math.ceil(boxMinZ / gridStep) * gridStep; z <= boxMaxZ; z += gridStep) {
      const g = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(boxMinX, floorY, z),
        new THREE.Vector3(boxMaxX, floorY, z),
      ]);
      gridLinesGroup.add(new THREE.Line(g, gridMat));
    }
    scene.add(gridLinesGroup);

    // Low-opacity bounding box wireframe
    let fenceGroup: THREE.Object3D | null = null;
    if (fence) {
      const dims = [high[0] - low[0], high[2] - low[2], high[1] - low[1]] as const;
      const box = new THREE.BoxGeometry(...dims);
      const border = new THREE.LineSegments(
        new THREE.EdgesGeometry(box),
        new THREE.LineBasicMaterial({
          color: "rgba(236, 230, 223, 0.10)",
          transparent: true,
          opacity: 0.10,
        })
      );
      box.dispose();
      border.position.y = (low[2] + high[2]) / 2;
      fenceGroup = border;
      scene.add(border);
    }

    const camera = new THREE.PerspectiveCamera(42, 1, span * 0.002, span * 14);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.minDistance = span * 0.05;
    controls.maxDistance = span * 4;
    controls.maxPolarAngle = Math.PI * 0.49;

    // Default pitch ~50 degrees, auto-fit so fleet fills ~60% of stage
    const reset = () => {
      const activeState = current.current.props.swarmState;
      const allPts = [
        activeState.gcs.position,
        ...Object.values(activeState.pois).map((p) => p.position),
        ...Object.values(activeState.uavs).map((u) => u.position),
      ];
      const minX = Math.min(...allPts.map((p) => p[0]));
      const maxX = Math.max(...allPts.map((p) => p[0]));
      const minY = Math.min(...allPts.map((p) => p[1]));
      const maxY = Math.max(...allPts.map((p) => p[1]));
      const minZ = Math.min(...allPts.map((p) => p[2]));
      const maxZ = Math.max(...allPts.map((p) => p[2]));

      const fleetSpan = Math.max(maxX - minX, maxY - minY, 60);
      const fleetCenterX = (minX + maxX) / 2 - originX;
      const fleetCenterY = (minZ + maxZ) / 2;
      const fleetCenterZ = originY - (minY + maxY) / 2;

      // Fit bounds so fleet fills ~60% of viewport at ~50 degree tilt
      const targetDist = (fleetSpan * 1.05) / (2 * Math.tan(((camera.fov / 2) * Math.PI) / 180));
      const elevationAngle = (50 * Math.PI) / 180;
      const azimuthAngle = (45 * Math.PI) / 180;

      controls.target.set(fleetCenterX, fleetCenterY, fleetCenterZ);
      camera.position.set(
        fleetCenterX + targetDist * Math.cos(elevationAngle) * Math.sin(azimuthAngle),
        fleetCenterY + targetDist * Math.sin(elevationAngle),
        fleetCenterZ + targetDist * Math.cos(elevationAngle) * Math.cos(azimuthAngle)
      );
      controls.update();
    };

    const top = () => {
      controls.target.set(0, low[2], 0);
      camera.position.set(0, low[2] + span * Math.max(1.4, 1.4 / camera.aspect), span * 0.0001);
      controls.update();
    };

    const follow = () => {
      const uId = current.current.props.selectedUavId;
      if (!uId) return reset();
      const u = current.current.props.swarmState.uavs[uId];
      if (!u) return reset();
      const targetPos = project(u.position);
      controls.target.copy(targetPos);
      camera.position.set(targetPos.x + size * 18, targetPos.y + size * 14, targetPos.z + size * 18);
      controls.update();
    };

    rendererActions.current = { reset, top, follow };

    const resize = () => {
      camera.aspect = Math.max(1, node.clientWidth) / Math.max(1, node.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(node.clientWidth, node.clientHeight);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(node);
    resize();
    reset();

    const objects = new Map<string, { group: THREE.Group; signature: string }>();
    const overlays = new THREE.Group();
    scene.add(overlays);

    // Instanced packet particles
    const maxPackets = 120;
    const packetGeometry = new THREE.SphereGeometry(size * 0.12, 8, 8);
    const packetMaterial = new THREE.MeshBasicMaterial({ color: "#ece6df" });
    const packetMesh = new THREE.InstancedMesh(packetGeometry, packetMaterial, maxPackets);
    packetMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(packetMesh);

    // Shockwave ring for failure moments
    const shockwaveRing = new THREE.Mesh(
      new THREE.RingGeometry(size * 0.5, size * 0.7, 36),
      new THREE.MeshBasicMaterial({
        color: "#fb8761",
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
      })
    );
    shockwaveRing.rotation.x = -Math.PI / 2;
    scene.add(shockwaveRing);

    let shockwaveTime = 0;
    let shockwaveActive = false;
    const shockwavePos = new THREE.Vector3();

    let cameraEasingTarget: THREE.Vector3 | null = null;
    let lastHandledIncidentSeq: number | string | null = null;
    let wasIncidentActive = false;
    let userInteractedDuringIncident = false;

    let lastInteractionTime = performance.now();
    const handleUserInteraction = () => {
      lastInteractionTime = performance.now();
      cameraEasingTarget = null;
      if (wasIncidentActive) userInteractedDuringIncident = true;
    };
    node.addEventListener("pointerdown", handleUserInteraction);
    node.addEventListener("wheel", handleUserInteraction, { passive: true });

    function marker(key: string, signature: string, build: () => THREE.Group) {
      const existing = objects.get(key);
      if (existing?.signature === signature) return existing.group;
      if (existing) {
        scene.remove(existing.group);
        dispose(existing.group);
      }
      const group = build();
      objects.set(key, { group, signature });
      scene.add(group);
      return group;
    }

    function update(view: typeof current.current) {
      const { swarmState: state, selectedUavId, selectedPoiId, history } = view.props;
      const shown = new Set<string>();

      if (fenceGroup) fenceGroup.visible = view.layers.geofence;

      // 1. GCS station
      const station = marker("gcs", "", () => {
        const group = new THREE.Group();
        const base = new THREE.Mesh(
          new THREE.CylinderGeometry(size * 1.6, size * 1.9, size * 0.35, 6),
          new THREE.MeshStandardMaterial({ color: "#252730", roughness: 0.8 })
        );
        group.add(base);
        const mast = new THREE.Mesh(
          new THREE.CylinderGeometry(size * 0.09, size * 0.17, size * 2.3, 5),
          new THREE.MeshStandardMaterial({ color: "#8d8892", metalness: 0.4 })
        );
        mast.position.y = size * 1.15;
        group.add(mast);
        const dish = new THREE.Mesh(
          new THREE.SphereGeometry(size * 0.7, 18, 12, 0, Math.PI * 2, 0, 1.05),
          new THREE.MeshStandardMaterial({ color: "#ece6df", side: THREE.DoubleSide })
        );
        dish.rotation.z = -0.65;
        dish.position.y = size * 2.1;
        group.add(dish);
        const tag = createLabelSprite("GCS", STATUS_COLORS.healthy, size);
        tag.position.y = size * 4.0;
        group.add(tag);
        return group;
      });
      shown.add("gcs");
      station.position.copy(project(state.gcs.position));

      dispose(overlays);
      overlays.clear();

      const selected = selectedUavId ? state.uavs[selectedUavId] : undefined;
      const path = selected?.path_to_gcs ?? [];
      const root = (id: string) => (id === "__gcs__" || id === "GCS" ? state.gcs.id : id);
      const highlightedEdges = new Set(
        path.slice(1).map((id, i) => edgeKey(root(path[i]), root(id)))
      );
      const landmarks = new Map<string, Position>([[state.gcs.id, state.gcs.position]]);

      // Find the furthest connected UAV to compute the primary Lifeline route
      let furthestUavId: string | null = null;
      let maxHops = 0;
      for (const u of Object.values(state.uavs)) {
        if (u.path_to_gcs.length > maxHops) {
          maxHops = u.path_to_gcs.length;
          furthestUavId = u.id;
        }
      }
      const lifelinePath = furthestUavId ? state.uavs[furthestUavId]?.path_to_gcs ?? [] : [];
      const lifelineNodeIds = new Set(lifelinePath.map(root));
      const lifelineEdgeOrder = new Map<string, number>();
      lifelinePath.slice(1).forEach((id, i) => {
        lifelineEdgeOrder.set(edgeKey(root(lifelinePath[i]), root(id)), i);
      });
      const lifelineEdges = new Set(lifelineEdgeOrder.keys());

      const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const isIncidentActive = !!view.props.incident?.active;
      const isFaultActive = isIncidentActive && !view.props.incident?.recovered;
      const isRecoveryBeat = isIncidentActive && !!view.props.incident?.recovered;
      const recoveryDrawProgress =
        isRecoveryBeat && view.props.incident?.recoveredAt != null
          ? prefersReducedMotion
            ? 1
            : Math.min(1, Math.max(0.05, (state.timestamp - view.props.incident.recoveredAt) / 1.0))
          : 1;

      if (wasIncidentActive && !isIncidentActive && !userInteractedDuringIncident && !prefersReducedMotion) {
        reset();
      }
      if (!isIncidentActive) userInteractedDuringIncident = false;
      wasIncidentActive = isIncidentActive;

      // Check for failure incident to trigger shockwave & camera ease
      const lastIncident = state.events.findLast(
        (e) =>
          e.event_type === "UAV_FAILURE_INJECTED" ||
          e.event_type === "LINK_OUTAGE"
      );
      if (lastIncident && lastIncident.seq !== lastHandledIncidentSeq) {
        lastHandledIncidentSeq = lastIncident.seq ?? `${lastIncident.timestamp}/${lastIncident.title}`;
        const targetId = lastIncident.source;
        const targetUav = targetId ? state.uavs[targetId] : null;
        if (targetUav && !prefersReducedMotion) {
          shockwavePos.copy(project(targetUav.position));
          shockwaveActive = true;
          shockwaveTime = 0;
          cameraEasingTarget = shockwavePos.clone();
        }
      }

      // 2. UAV fleet: 2x larger markers with distinct role shapes
      for (const uav of Object.values(state.uavs)) {
        landmarks.set(uav.id, uav.position);
        const key = `uav/${uav.id}`;
        shown.add(key);

        const isSelected = uav.id === selectedUavId;
        const isHovered = uav.id === view.hoveredEntity;
        const isRelay = uav.role === "RELAY" || uav.role === "BACKUP_RELAY";
        const isDisconnected = uav.path_to_gcs.length <= 1 && uav.role !== "FAILED";
        const isFailedUav = uav.role === "FAILED";
        const roleVisual = ROLE_STATUS_MAP[uav.role as UAVRole] ?? ROLE_STATUS_MAP.SURVEYOR;
        const color = roleVisual.color;

        // Label rule: GCS, lifeline nodes, relays, selected, hovered, and "no path" during incident
        const shouldShowLabel =
          isSelected || isHovered || isRelay || lifelineNodeIds.has(uav.id) || (isIncidentActive && isDisconnected);
        const labelText =
          isIncidentActive && isDisconnected
            ? `${uav.id.toUpperCase()} · no path`
            : uav.id.toUpperCase();
        const labelDotColor = isIncidentActive && isDisconnected ? STATUS_COLORS.outage : color;
        const dimOpacity =
          isFailedUav && isRecoveryBeat
            ? 0.35
            : isFaultActive && !isFailedUav && !isDisconnected && !isSelected
            ? 0.35
            : 1.0;

        const group = marker(
          key,
          `${uav.role}/${isSelected}/${isHovered}/${color}/${shouldShowLabel}/${labelText}/${dimOpacity}`,
          () => {
            const figure = new THREE.Group();
            const craft = createUavMarker(uav.role as UAVRole, color, isFailedUav, size);
            if (dimOpacity < 1) {
              craft.traverse((child) => {
                if ((child as THREE.Mesh).isMesh) {
                  const mat = ((child as THREE.Mesh).material as THREE.Material).clone();
                  mat.transparent = true;
                  mat.opacity = dimOpacity;
                  (child as THREE.Mesh).material = mat;
                }
              });
            }
            figure.add(craft);

            if (shouldShowLabel) {
              const tag = createLabelSprite(labelText, labelDotColor, size * (isSelected ? 1.08 : 0.85));
              tag.position.y = size * 2.8;
              figure.add(tag);
            }

            // Orange accent ring on selected vehicle
            if (isSelected) {
              const ring = new THREE.Mesh(
                new THREE.RingGeometry(size * 1.8, size * 2.05, 36),
                new THREE.MeshBasicMaterial({ color: STATUS_COLORS.hot, side: THREE.DoubleSide })
              );
              ring.rotation.x = -Math.PI / 2;
              figure.add(ring);
            }

            figure.userData.uav = uav.id;
            return figure;
          }
        );

        const uavPos = project(uav.position);
        group.position.copy(uavPos);
        const [vx, vy] = uav.velocity;
        if (Math.hypot(vx, vy) > 0.1) group.rotation.y = Math.atan2(-vx, vy);

        // Altitude drop lines
        const groundHeight = terrainHeight(uavPos.x / span, uavPos.z / span);
        overlays.add(
          line(
            [uavPos, new THREE.Vector3(uavPos.x, groundHeight, uavPos.z)],
            "rgba(236,230,223,0.18)",
            0.35,
            size * 0.4
          )
        );

        // Soft contact shadow disc
        const shadowDisc = new THREE.Mesh(
          new THREE.CircleGeometry(size * 1.4, 18),
          new THREE.MeshBasicMaterial({
            color: "#050508",
            transparent: true,
            opacity: 0.5,
            depthWrite: false,
          })
        );
        shadowDisc.rotation.x = -Math.PI / 2;
        shadowDisc.position.set(uavPos.x, groundHeight + 0.15, uavPos.z);
        overlays.add(shadowDisc);

        // Waypoints planned ribbon
        if (view.layers.waypoints && uav.role !== "FAILED") {
          const target = project(uav.target_position);
          if (target.distanceToSquared(group.position) > 1) {
            overlays.add(
              line([group.position, target], color, isSelected ? 0.95 : 0.35, size * 0.55)
            );
          }
        }

        // Flight trails
        if (view.layers.trails) {
          const samples = history
            .slice(-140)
            .flatMap((frame) =>
              frame.timestamp <= state.timestamp && frame.uavs[uav.id]
                ? [project(frame.uavs[uav.id].position)]
                : []
            );
          if (samples.length) {
            overlays.add(line([...samples, group.position], color, isSelected ? 0.9 : 0.3));
          }
        }
      }

      // 3. PoIs & Neutral Survey Coverage Layer
      for (const poi of Object.values(state.pois)) {
        const key = `poi/${poi.id}`;
        shown.add(key);
        const isSelected = poi.id === selectedPoiId;
        const isHovered = poi.id === view.hoveredEntity;
        const isCompleted = poi.status === "COMPLETED";

        const color = isCompleted
          ? STATUS_COLORS.healthy
          : poi.emergency
            ? STATUS_COLORS.outage
            : STATUS_COLORS.relay;

        // PoI label shown only if selected or hovered
        const shouldShowLabel = isSelected || isHovered || poi.emergency;

        const group = marker(key, `${color}/${isSelected}/${shouldShowLabel}`, () => {
          const figure = new THREE.Group();
          const beacon = new THREE.Mesh(
            new THREE.OctahedronGeometry(size * 0.8),
            new THREE.MeshStandardMaterial({
              color,
              emissive: color,
              emissiveIntensity: 0.45,
              roughness: 0.3,
            })
          );
          figure.add(beacon);

          if (isSelected) {
            const ring = new THREE.Mesh(
              new THREE.RingGeometry(size * 1.4, size * 1.6, 36),
              new THREE.MeshBasicMaterial({ color: "#fb8761", side: THREE.DoubleSide })
            );
            ring.rotation.x = -Math.PI / 2;
            figure.add(ring);
          }

          if (shouldShowLabel) {
            const tag = createLabelSprite(
              poi.id.toUpperCase() + (isCompleted ? " ✓" : ""),
              color,
              size * 0.82
            );
            tag.position.y = size * 1.8;
            figure.add(tag);
          }

          figure.userData.poi = poi.id;
          return figure;
        });

        const poiPos = project(poi.position);
        group.position.copy(poiPos);
        const poiGround = terrainHeight(poiPos.x / span, poiPos.z / span);
        overlays.add(
          line([poiPos, new THREE.Vector3(poiPos.x, poiGround, poiPos.z)], color, 0.4, size * 0.5)
        );

        // Coverage Layer: Real data driven footprint tiles draped on terrain
        if (view.layers.coverage && isCompleted) {
          const geo = new THREE.CircleGeometry(size * 4.5, 24);
          const posAttr = geo.attributes.position;
          for (let vi = 0; vi < posAttr.count; vi++) {
            const lx = posAttr.getX(vi);
            const ly = posAttr.getY(vi);
            const wx = (poiPos.x + lx) / span;
            const wz = (poiPos.z - ly) / span;
            const localY = terrainHeight(wx, wz) - poiGround + 0.08;
            posAttr.setZ(vi, localY);
          }
          geo.computeVertexNormals();
          const footprint = new THREE.Mesh(
            geo,
            new THREE.MeshBasicMaterial({
              color: "#ece6df",
              transparent: true,
              opacity: 0.18,
              depthWrite: false,
            })
          );
          footprint.rotation.x = -Math.PI / 2;
          footprint.position.set(poiPos.x, poiGround, poiPos.z);
          overlays.add(footprint);
        }
      }

      // Cleanup defunct objects
      for (const [key, entry] of objects) {
        if (shown.has(key)) continue;
        scene.remove(entry.group);
        dispose(entry.group);
        objects.delete(key);
      }

      // 4. Mesh Links & Primary Lifeline
      if (view.layers.links) {
        let packetIdx = 0;
        const dummy = new THREE.Object3D();
        const prefersReducedMotion =
          typeof window !== "undefined" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;

        for (const lk of state.links) {
          const a = root(lk.uav_a);
          const b = root(lk.uav_b);
          const posA = landmarks.get(a);
          const posB = landmarks.get(b);
          if (!posA || !posB) continue;

          const pA = project(posA);
          const pB = project(posB);
          const edgeId = edgeKey(a, b);

          const isSelectedPath = highlightedEdges.has(edgeId);
          const isLifeline = !selectedUavId && lifelineEdges.has(edgeId);

          const isOutage = !lk.active || lk.pdr === 0;
          const isDegraded = !isOutage && lk.pdr < 75;

          // Link styling:
          // - Selected UAV's route: accent color (#fb8761) and bright
          // - Default Lifeline: luminous relay token color (#fcfdbf)
          // - All other links: ~30% opacity
          let linkColor: string = STATUS_COLORS.healthy;
          let linkOpacity = isFaultActive ? 0.14 : 0.30;

          if (isSelectedPath) {
            linkColor = STATUS_COLORS.hot; // Accent color replaces lifeline on selection
            linkOpacity = 1.0;
          } else if (isLifeline) {
            const hopIdx = lifelineEdgeOrder.get(edgeId) ?? 0;
            const totalHops = Math.max(1, lifelineEdgeOrder.size);
            const hopVisible = !isRecoveryBeat || hopIdx / totalHops <= recoveryDrawProgress;
            linkColor = STATUS_COLORS.relay; // Luminous relay token line
            linkOpacity = hopVisible ? 0.95 : 0.08;
          } else if (isOutage) {
            linkColor = STATUS_COLORS.outage;
            linkOpacity = isFaultActive ? 0.95 : 0.75;
          } else if (isDegraded) {
            linkColor = STATUS_COLORS.degraded;
            linkOpacity = 0.55;
          }

          const dash = isDegraded ? size * 0.75 : 0;
          const edge = line([pA, pB], linkColor, linkOpacity, dash);
          edge.userData.link = lk;
          overlays.add(edge);

          // Soft wide under-stroke at ~25% opacity for Lifeline or Selected route (not CSS glow)
          if ((isLifeline && linkOpacity > 0.5) || isSelectedPath) {
            const dir = new THREE.Vector3().subVectors(pB, pA);
            const len = dir.length();
            if (len > 0.01) {
              const underStroke = new THREE.Mesh(
                new THREE.CylinderGeometry(size * 0.42, size * 0.42, len, 8, 1, true),
                new THREE.MeshBasicMaterial({
                  color: linkColor,
                  transparent: true,
                  opacity: 0.25,
                  depthWrite: false,
                  side: THREE.DoubleSide,
                })
              );
              underStroke.position.copy(pA).addScaledVector(dir, 0.5);
              underStroke.quaternion.setFromUnitVectors(
                new THREE.Vector3(0, 1, 0),
                dir.clone().normalize()
              );
              overlays.add(underStroke);
            }
          }

          // Outage midpoint 'X' marker
          if (isOutage) {
            const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
            const xSize = size * 0.7;
            const x1 = line(
              [
                new THREE.Vector3(mid.x - xSize, mid.y - xSize, mid.z),
                new THREE.Vector3(mid.x + xSize, mid.y + xSize, mid.z),
              ],
              STATUS_COLORS.outage,
              0.9
            );
            const x2 = line(
              [
                new THREE.Vector3(mid.x - xSize, mid.y + xSize, mid.z),
                new THREE.Vector3(mid.x + xSize, mid.y - xSize, mid.z),
              ],
              STATUS_COLORS.outage,
              0.9
            );
            overlays.add(x1);
            overlays.add(x2);
          } else if (!prefersReducedMotion && packetIdx < maxPackets) {
            // Traffic packets
            const speedFactor = Math.max(0.2, lk.pdr / 100);
            const tOffset = ((performance.now() * 0.001 * speedFactor) % 1.0);
            const packetPos = new THREE.Vector3().lerpVectors(pA, pB, tOffset);
            dummy.position.copy(packetPos);
            dummy.scale.setScalar(isSelectedPath || isLifeline ? 1.6 : 1.0);
            dummy.updateMatrix();
            packetMesh.setMatrixAt(packetIdx++, dummy.matrix);
          }
        }

        // Hide unused packets
        for (let i = packetIdx; i < maxPackets; i++) {
          dummy.position.set(0, -9999, 0);
          dummy.updateMatrix();
          packetMesh.setMatrixAt(i, dummy.matrix);
        }
        packetMesh.instanceMatrix.needsUpdate = true;
      } else {
        packetMesh.count = 0;
      }
    }

    const ray = new THREE.Raycaster();
    ray.params.Line = { threshold: size * 0.75 };
    let down = new THREE.Vector2();

    const pointerDown = (event: PointerEvent) => {
      down = new THREE.Vector2(event.clientX, event.clientY);
    };

    const pointerMove = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(
        new THREE.Vector2(
          ((event.clientX - rect.left) / rect.width) * 2 - 1,
          1 - ((event.clientY - rect.top) / rect.height) * 2
        ),
        camera
      );
      const markers = [...objects.values()]
        .map((e) => e.group)
        .filter((g) => g.userData.uav || g.userData.poi);
      const hit = ray.intersectObjects(markers, true)[0];
      let obj: THREE.Object3D | undefined = hit?.object;
      while (obj) {
        if (obj.userData.uav) {
          setHoveredEntity(obj.userData.uav);
          return;
        }
        if (obj.userData.poi) {
          setHoveredEntity(obj.userData.poi);
          return;
        }
        obj = obj.parent ?? undefined;
      }
      setHoveredEntity(null);
    };

    const pointerUp = (event: PointerEvent) => {
      if (event.button !== 0 || down.distanceTo(new THREE.Vector2(event.clientX, event.clientY)) > 6) {
        return;
      }
      const rect = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(
        new THREE.Vector2(
          ((event.clientX - rect.left) / rect.width) * 2 - 1,
          1 - ((event.clientY - rect.top) / rect.height) * 2
        ),
        camera
      );

      const callbacks = current.current.props;
      const markers = [...objects.values()]
        .map((entry) => entry.group)
        .filter((group) => group.userData.uav || group.userData.poi);

      const hit = ray.intersectObjects(markers, true)[0];
      let object: THREE.Object3D | undefined = hit?.object;

      while (object) {
        if (object.userData.uav) {
          callbacks.onSelectUav(object.userData.uav);
          return;
        }
        if (object.userData.poi) {
          callbacks.onSelectPoi(object.userData.poi);
          return;
        }
        object = object.parent ?? undefined;
      }

      const edge = ray.intersectObjects(
        overlays.children.filter((obj) => obj.userData.link),
        false
      )[0];
      if (edge) {
        callbacks.onSelectLink(edge.object.userData.link);
        return;
      }

      callbacks.onSelectUav(null);
      callbacks.onSelectPoi(null);
    };

    renderer.domElement.addEventListener("pointerdown", pointerDown);
    renderer.domElement.addEventListener("pointermove", pointerMove);
    renderer.domElement.addEventListener("pointerup", pointerUp);

    let previous: typeof current.current | null = null;

    renderer.setAnimationLoop(() => {
      const now = performance.now();
      const view = current.current;

      if (previous !== view) {
        update(view);
        previous = view;
      }

      // Idle slow auto-orbit after 10s without input
      const isIdle = now - lastInteractionTime > 10000;
      if (isIdle && !cameraEasingTarget && !(controls as unknown as { state?: number }).state) {
        controls.autoRotate = true;
        controls.autoRotateSpeed = 0.4;
      } else {
        controls.autoRotate = false;
      }

      // Camera easing toward affected asset on failure
      if (cameraEasingTarget) {
        controls.target.lerp(cameraEasingTarget, 0.05);
        if (controls.target.distanceTo(cameraEasingTarget) < 1.0) {
          cameraEasingTarget = null;
        }
      }

      // Expanding shockwave ring animation
      if (shockwaveActive) {
        shockwaveTime += 0.035;
        const currentRadius = size * (0.8 + shockwaveTime * 12);
        shockwaveRing.position.copy(shockwavePos);
        shockwaveRing.scale.set(currentRadius, currentRadius, 1);
        (shockwaveRing.material as THREE.MeshBasicMaterial).opacity = Math.max(
          0,
          1.0 - shockwaveTime * 1.5
        );
        if (shockwaveTime > 1.0) {
          shockwaveActive = false;
          (shockwaveRing.material as THREE.MeshBasicMaterial).opacity = 0;
        }
      }

      controls.update();
      renderer.render(scene, camera);
    });

    return () => {
      node.removeEventListener("pointerdown", handleUserInteraction);
      node.removeEventListener("wheel", handleUserInteraction);
      renderer.domElement.removeEventListener("pointerdown", pointerDown);
      renderer.domElement.removeEventListener("pointermove", pointerMove);
      renderer.domElement.removeEventListener("pointerup", pointerUp);
      rendererActions.current = null;
      renderer.setAnimationLoop(null);
      observer.disconnect();
      controls.dispose();
      dispose(scene);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [fenceKey, session]);

  return (
    <div className={`relative isolate h-full w-full overflow-hidden bg-bg ${className ?? ""}`}>
      {/* 3D Canvas Mount (Edge-to-edge) */}
      <div ref={mount} className="absolute inset-0" />

      {unavailable && (
        <div className="absolute inset-0 grid place-items-center bg-bg p-8 text-center text-dim z-10">
          WebGL is unavailable in this environment.
        </div>
      )}

      {/* TOP-LEFT HUD: Collapsible Status Legend */}
      <div className="absolute top-3 left-3 z-10 flex flex-col items-start gap-1 select-none">
        <button
          onClick={() => setLegendOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-[2px] border border-rule bg-bg/90 backdrop-blur-xs px-2 py-1 text-xs text-dim hover:text-fg cursor-pointer transition-colors shadow-xs"
        >
          <span className="font-mono text-[10px] uppercase tracking-wider">Legend</span>
          {legendOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
        </button>

        {legendOpen && (
          <div className="mt-1 rounded-[3px] border border-rule bg-bg/95 backdrop-blur-md p-2.5 shadow-2xl flex flex-col gap-1.5 text-xs">
            <span className="text-[10px] font-mono uppercase text-dim/70 tracking-wider">
              Fleet Roles & Shapes
            </span>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1">
              <Chip label="Surveyor (Circle)" color={STATUS_COLORS.surveyor} shape="circle" />
              <Chip label="Relay (Diamond)" color={STATUS_COLORS.relay} shape="diamond" />
              <Chip label="Backup (Hollow)" color={STATUS_COLORS.backupRelay} shape="square" />
              <Chip label="Emergency (Tri)" color={STATUS_COLORS.outage} shape="triangle" />
              <Chip label="RTB (Triangle)" color={STATUS_COLORS.rtb} shape="ring" />
              <Chip label="Loss (Failed)" color={STATUS_COLORS.failed} shape="triangle" />
            </div>

            <span className="text-[10px] font-mono uppercase text-dim/70 tracking-wider mt-1.5 pt-1.5 border-t border-rule">
              RF Lifeline & Links
            </span>
            <div className="flex flex-col gap-1 text-xs text-dim font-mono">
              <div className="flex items-center gap-2">
                <span className="h-1 w-4" style={{ backgroundColor: STATUS_COLORS.relay }} />
                <span>Primary Swarm Lifeline</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-1 w-4 bg-hot" />
                <span>Selected UAV Path</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-0.5 w-4 opacity-60" style={{ backgroundColor: STATUS_COLORS.healthy }} />
                <span>Standard Link (30% opacity)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-0.5 w-4" style={{ backgroundColor: STATUS_COLORS.outage }} />
                <span>Outage Link (× marker)</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* TOP-RIGHT HUD: Layer Toggles */}
      <div className="absolute top-3 right-3 z-10 flex items-center gap-1 rounded-[3px] border border-rule bg-bg/90 backdrop-blur-xs p-0.5 select-none shadow-xs">
        <IconButton
          icon={<Radio size={14} />}
          label="Toggle RF Links"
          tooltip={layers.links ? "Hide RF links" : "Show RF links"}
          variant={layers.links ? "solid" : "ghost"}
          size="sm"
          onClick={() => setLayers((prev) => ({ ...prev, links: !prev.links }))}
        />
        <IconButton
          icon={<Route size={14} />}
          label="Toggle Flight Trails"
          tooltip={layers.trails ? "Hide flight trails" : "Show flight trails"}
          variant={layers.trails ? "solid" : "ghost"}
          size="sm"
          onClick={() => setLayers((prev) => ({ ...prev, trails: !prev.trails }))}
        />
        <IconButton
          icon={<Target size={14} />}
          label="Toggle Planned Waypoints"
          tooltip={layers.waypoints ? "Hide waypoints" : "Show waypoints"}
          variant={layers.waypoints ? "solid" : "ghost"}
          size="sm"
          onClick={() => setLayers((prev) => ({ ...prev, waypoints: !prev.waypoints }))}
        />
        <IconButton
          icon={<MapPin size={14} />}
          label="Toggle Survey Footprint"
          tooltip={layers.coverage ? "Hide survey footprint" : "Show survey footprint"}
          variant={layers.coverage ? "solid" : "ghost"}
          size="sm"
          onClick={() => setLayers((prev) => ({ ...prev, coverage: !prev.coverage }))}
        />
        <IconButton
          icon={<Box size={14} />}
          label="Toggle Geofence"
          tooltip={layers.geofence ? "Hide geofence" : "Show geofence"}
          variant={layers.geofence ? "solid" : "ghost"}
          size="sm"
          onClick={() => setLayers((prev) => ({ ...prev, geofence: !prev.geofence }))}
        />
      </div>

      {/* BOTTOM-LEFT HUD: Compass, Scale Bar & Camera Presets */}
      <div className="absolute bottom-3 left-3 z-10 flex items-center gap-2 select-none">
        {/* Scale bar & North marker */}
        <div className="flex items-center gap-2 rounded-[2px] border border-rule bg-bg/90 backdrop-blur-xs px-2 py-1 shadow-xs font-mono text-[10px] text-dim">
          <div className="flex items-center gap-1">
            <Compass size={13} className="text-fg" />
            <span className="font-bold text-fg">N</span>
          </div>
          <span className="text-rule">|</span>
          <div className="flex items-center gap-1">
            <span className="h-1.5 w-6 border-b-2 border-l-2 border-r-2 border-dim inline-block" />
            <span>100m</span>
          </div>
        </div>

        {/* Camera Presets */}
        <div className="flex items-center gap-1 rounded-[3px] border border-rule bg-bg/90 backdrop-blur-xs p-0.5 shadow-xs">
          <button
            onClick={() => rendererActions.current?.reset()}
            className="px-2 py-0.5 text-[11px] font-mono uppercase text-dim hover:text-fg hover:bg-white/5 rounded-[2px] transition-colors"
            title="Auto-fit elevated view (~50°)"
          >
            Reset
          </button>
          <button
            onClick={() => rendererActions.current?.top()}
            className="px-2 py-0.5 text-[11px] font-mono uppercase text-dim hover:text-fg hover:bg-white/5 rounded-[2px] transition-colors"
            title="Straight-down Top View"
          >
            Top
          </button>
          <button
            onClick={() => rendererActions.current?.follow()}
            className="px-2 py-0.5 text-[11px] font-mono uppercase text-dim hover:text-fg hover:bg-white/5 rounded-[2px] transition-colors"
            title="Follow Selected UAV"
          >
            Follow
          </button>
        </div>
      </div>

      {/* BOTTOM-RIGHT HUD: Lifeline or Selected UAV Route */}
      {pathHud && (
        <div className="absolute bottom-3 right-3 z-10 select-none">
          <div className="inline-flex items-center gap-2 rounded-[2px] border border-rule bg-bg/90 backdrop-blur-xs px-2.5 py-1 text-xs font-mono shadow-xs">
            <span className="text-xs uppercase text-dim tracking-wider">{pathHud.label}</span>
            <span className="text-fg font-semibold">{pathHud.text}</span>
          </div>
        </div>
      )}
    </div>
  );
}
