"use client";

import React, { useEffect, useRef, useState, useMemo } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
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

export const LOD_CONFIG = {
  glyphThresholdPx: 48,
  fullThresholdPx: 72,
  minHoldMs: 400,
  crossFadeMs: 150,
  clusterRadiusPx: 20,
  clusterFanOutMs: 2000,
  overlapRejectRatio: 0.6,
} as const;

type Props = {
  swarmState: SwarmState;
  selectedUavId: string | null;
  selectedPoiId: string | null;
  onSelectUav: (id: string | null) => void;
  onSelectPoi: (id: string | null) => void;
  onSelectLink: (link: LinkMetrics) => void;
  history: readonly SwarmState[];
  incident?: IncidentAnalysis | null;
  paused?: boolean;
  className?: string;
};

// Module-level shared material & texture caches (zero per-frame allocations)
const lineBasicCache = new Map<string, THREE.LineBasicMaterial>();
const lineDashedCache = new Map<string, THREE.LineDashedMaterial>();
const labelTextureCache = new Map<string, THREE.CanvasTexture>();
const glyphTextureCache = new Map<string, THREE.CanvasTexture>();
const uavTemplateCache = new Map<string, { bodyGeo: THREE.BufferGeometry; accentGeo: THREE.BufferGeometry }>();

function getLineMaterial(color: string, opacity: number, dash = 0): THREE.LineBasicMaterial | THREE.LineDashedMaterial {
  const opKey = opacity.toFixed(2);
  if (dash > 0) {
    const key = `${color}/${opKey}/${dash.toFixed(2)}`;
    let mat = lineDashedCache.get(key);
    if (!mat) {
      mat = new THREE.LineDashedMaterial({
        color,
        opacity,
        transparent: opacity < 1,
        depthWrite: false,
        dashSize: dash,
        gapSize: dash * 0.7,
      });
      lineDashedCache.set(key, mat);
    }
    return mat;
  }
  const key = `${color}/${opKey}`;
  let mat = lineBasicCache.get(key);
  if (!mat) {
    mat = new THREE.LineBasicMaterial({
      color,
      opacity,
      transparent: opacity < 1,
      depthWrite: false,
    });
    lineBasicCache.set(key, mat);
  }
  return mat;
}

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

function createFlatGlyphSprite(
  kind: "GCS" | UAVRole,
  color: string,
  failed: boolean
) {
  const key = `${kind}/${color}/${failed}`;
  let texture = glyphTextureCache.get(key);
  if (!texture) {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.translate(32, 32);
      ctx.lineWidth = 4;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;

      if (failed || kind === "FAILED") {
        ctx.strokeStyle = STATUS_COLORS.failed;
        ctx.lineCap = "round";
        ctx.lineWidth = 5.5;
        ctx.beginPath();
        ctx.moveTo(-14, -14);
        ctx.lineTo(14, 14);
        ctx.moveTo(14, -14);
        ctx.lineTo(-14, 14);
        ctx.stroke();
      } else if (kind === "GCS") {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI / 3) * i - Math.PI / 2;
          const x = Math.cos(a) * 18;
          const y = Math.sin(a) * 18;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fillStyle = "rgba(9, 9, 13, 0.9)";
        ctx.fill();
        ctx.stroke();
      } else if (kind === "RELAY") {
        ctx.beginPath();
        ctx.moveTo(0, -17);
        ctx.lineTo(17, 0);
        ctx.lineTo(0, 17);
        ctx.lineTo(-17, 0);
        ctx.closePath();
        ctx.fill();
      } else if (kind === "BACKUP_RELAY") {
        ctx.beginPath();
        ctx.moveTo(0, -16);
        ctx.lineTo(16, 0);
        ctx.lineTo(0, 16);
        ctx.lineTo(-16, 0);
        ctx.closePath();
        ctx.fillStyle = "rgba(9, 9, 13, 0.9)";
        ctx.fill();
        ctx.stroke();
      } else if (kind === "RTB" || kind === "EMERGENCY") {
        ctx.beginPath();
        ctx.moveTo(0, -16);
        ctx.lineTo(15, 13);
        ctx.lineTo(-15, 13);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, 13, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    glyphTextureCache.set(key, texture);
  }

  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true })
  );
  sprite.renderOrder = 20;
  return sprite;
}

/**
 * Minimal dark chip label (12px mono, ~80% opacity, hairline border) with cached CanvasTexture
 */
function createLabelSprite(text: string, dotColor: string, size: number) {
  const key = `${text}/${dotColor}`;
  let texture = labelTextureCache.get(key);
  if (!texture) {
    const canvas = document.createElement("canvas");
    canvas.width = 340;
    canvas.height = 72;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const fontSize = 26;
      ctx.font = `600 ${fontSize}px "Geist Mono", monospace`;
      const textWidth = ctx.measureText(text).width;
      const paddingX = 20;
      const pillWidth = Math.min(canvas.width - 8, textWidth + paddingX * 2 + 18);
      const pillHeight = 44;
      const startX = (canvas.width - pillWidth) / 2;
      const startY = (canvas.height - pillHeight) / 2;

      ctx.fillStyle = "rgba(9, 9, 13, 0.80)";
      ctx.beginPath();
      ctx.roundRect(startX, startY, pillWidth, pillHeight, 3);
      ctx.fill();

      ctx.strokeStyle = "rgba(236, 230, 223, 0.18)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = dotColor;
      ctx.beginPath();
      ctx.arc(startX + 16, startY + pillHeight / 2, 5.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ece6df";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(text, startX + 30, startY + pillHeight / 2);
    }
    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    labelTextureCache.set(key, texture);
  }
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true })
  );
  sprite.scale.set(size * 13.0, size * 2.8, 1);
  sprite.renderOrder = 30;
  return sprite;
}

function line(points: THREE.Vector3[], color: string, opacity: number, dash = 0) {
  const material = getLineMaterial(color, opacity, dash);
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
const sharedShellMat = new THREE.MeshStandardMaterial({ color: "#22242c", metalness: 0.45, roughness: 0.5 });
const sharedShellDimMat = new THREE.MeshStandardMaterial({
  color: "#22242c",
  metalness: 0.45,
  roughness: 0.5,
  transparent: true,
  opacity: 0.35,
});
const sharedAccentMatCache = new Map<string, THREE.MeshStandardMaterial>();
function getSharedAccentMat(color: string, opacity = 1) {
  const key = `${color}/${opacity.toFixed(2)}`;
  let mat = sharedAccentMatCache.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.5,
      transparent: opacity < 1,
      opacity,
    });
    sharedAccentMatCache.set(key, mat);
  }
  return mat;
}

function prepForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (nonIndexed.getAttribute("uv")) nonIndexed.deleteAttribute("uv");
  if (!nonIndexed.getAttribute("normal")) nonIndexed.computeVertexNormals();
  return nonIndexed;
}

function createUavMarker(role: UAVRole, color: string, failed: boolean, size: number, opacity = 1) {
  const craft = new THREE.Group();
  const markerScale = size * 1.35;
  const tplKey = `${role}`;
  let tpl = uavTemplateCache.get(tplKey);

  if (!tpl) {
    const bodyGeos: THREE.BufferGeometry[] = [];
    const hull = new THREE.BoxGeometry(1.2, 0.35, 1.5);
    bodyGeos.push(prepForMerge(hull));
    for (const direction of [-1, 1]) {
      const spar = new THREE.BoxGeometry(0.15, 0.13, 3.5);
      spar.rotateY((direction * Math.PI) / 4);
      bodyGeos.push(prepForMerge(spar));
      for (const side of [-1, 1]) {
        const motor = new THREE.CylinderGeometry(0.26, 0.28, 0.24, 10);
        motor.translate(side * 1.2, 0.05, direction * side * 1.2);
        bodyGeos.push(prepForMerge(motor));
      }
    }
    const bodyGeo = mergeGeometries(bodyGeos, false);

    const accentGeos: THREE.BufferGeometry[] = [];
    const canopy = new THREE.BoxGeometry(0.85, 0.2, 0.9);
    canopy.translate(0, 0.22, -0.1);
    accentGeos.push(prepForMerge(canopy));

    if (role === "RELAY") {
      const d = new THREE.OctahedronGeometry(0.75);
      d.translate(0, 0.85, 0);
      accentGeos.push(prepForMerge(d));
    } else if (role === "BACKUP_RELAY") {
      const r = new THREE.RingGeometry(0.65, 0.85, 4);
      r.rotateX(-Math.PI / 2);
      r.translate(0, 0.85, 0);
      accentGeos.push(prepForMerge(r));
    } else if (role === "RTB") {
      const t = new THREE.CircleGeometry(0.8, 3);
      t.rotateX(-Math.PI / 2);
      t.translate(0, 0.85, 0);
      accentGeos.push(prepForMerge(t));
    } else {
      const c = new THREE.RingGeometry(0.5, 0.75, 18);
      c.rotateX(-Math.PI / 2);
      c.translate(0, 0.85, 0);
      accentGeos.push(prepForMerge(c));
    }
    const accentGeo = mergeGeometries(accentGeos, false);
    tpl = { bodyGeo, accentGeo };
    uavTemplateCache.set(tplKey, tpl);
  }

  // 2 draw calls total per FULL UAV, sharing merged geometries and cached materials
  craft.add(new THREE.Mesh(tpl.bodyGeo, opacity < 1 ? sharedShellDimMat : sharedShellMat));
  craft.add(new THREE.Mesh(tpl.accentGeo, getSharedAccentMat(color, opacity)));

  craft.scale.setScalar(markerScale);
  craft.rotation.z = failed ? 0.35 : 0;
  return craft;
}

function TacticalMap3D(props: Props) {
  const {
    swarmState,
    selectedUavId,
    selectedPoiId,
    onSelectUav,
    onSelectPoi,
    onSelectLink,
    history,
    incident = null,
    paused = false,
    className,
  } = props;

  const [debugFlags] = useState(() => {
    if (typeof window === "undefined") return { perf: false, lod: false };
    const sp = new URLSearchParams(window.location.search);
    return { perf: sp.get("perf") === "1", lod: sp.get("lod") === "1" };
  });
  const [perfReadout, setPerfReadout] = useState<{
    fps: number;
    avgMs: number;
    calls: number;
    geos: number;
    tex: number;
    dpr: number;
  } | null>(null);
  const [lodReadout, setLodReadout] = useState<{ full: number; glyph: number; details: string[] } | null>(null);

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
    const baseDpr = Math.min(1.25, window.devicePixelRatio || 1);
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: (window.devicePixelRatio || 1) <= 1.25,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(baseDpr);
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

    const lineResolution = new THREE.Vector2(Math.max(1, node.clientWidth), Math.max(1, node.clientHeight));

    const line2 = (points: THREE.Vector3[], color: string, linewidth: number, opacity: number) => {
      const positions = points.flatMap((p) => [p.x, p.y, p.z]);
      const geo = new LineGeometry();
      geo.setPositions(positions);
      const mat = new LineMaterial({
        color,
        linewidth,
        transparent: opacity < 1,
        opacity,
        depthWrite: false,
        resolution: lineResolution,
      });
      const mesh = new Line2(geo, mat);
      mesh.computeLineDistances();
      return mesh;
    };

    const resize = () => {
      const w = Math.max(1, node.clientWidth);
      const h = Math.max(1, node.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      lineResolution.set(w, h);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(node);
    resize();
    reset();

    const objects = new Map<string, { group: THREE.Group; signature: string }>();
    const overlays = new THREE.Group();
    scene.add(overlays);

    type LodEntry = {
      id: string;
      group: THREE.Group;
      body: THREE.Group;
      glyph: THREE.Sprite;
      isSelected: boolean;
      isHovered: boolean;
      isRelay: boolean;
      isLifeline: boolean;
      priority: number;
      role: UAVRole;
    };
    type LabelEntry = { id: string; sprite: THREE.Sprite; group: THREE.Group; priority: number };
    let lodEntries: LodEntry[] = [];
    let labelEntries: LabelEntry[] = [];

    // Persistent overlay pools (zero per-tick clear/dispose!)
    type LinkPoolEntry = {
      line: THREE.Line;
      under: Line2;
      core: Line2;
      x1: THREE.Line;
      x2: THREE.Line;
      lastKey: string;
    };
    const linkPool = new Map<string, LinkPoolEntry>();
    const uavOverlayPool = new Map<string, { stem: THREE.Line; trail: THREE.Line; waypoint: THREE.Line }>();
    const poiOverlayPool = new Map<string, { stem: THREE.Line; fill: THREE.Mesh; outline: THREE.LineLoop }>();

    const updateSeg = (obj: THREE.Line, a: THREE.Vector3, b: THREE.Vector3) => {
      const attr = obj.geometry.attributes.position as THREE.BufferAttribute;
      if (
        Math.abs(attr.getX(0) - a.x) < 0.01 &&
        Math.abs(attr.getY(0) - a.y) < 0.01 &&
        Math.abs(attr.getZ(0) - a.z) < 0.01 &&
        Math.abs(attr.getX(1) - b.x) < 0.01 &&
        Math.abs(attr.getY(1) - b.y) < 0.01 &&
        Math.abs(attr.getZ(1) - b.z) < 0.01
      ) {
        return;
      }
      attr.setXYZ(0, a.x, a.y, a.z);
      attr.setXYZ(1, b.x, b.y, b.z);
      attr.needsUpdate = true;
    };

    const updateLine2Pos = (obj: Line2, a: THREE.Vector3, b: THREE.Vector3) => {
      obj.geometry.setPositions([a.x, a.y, a.z, b.x, b.y, b.z]);
      obj.computeLineDistances();
    };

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
      lodEntries = [];
      labelEntries = [];

      // 1. GCS station (flat hexagon glyph at normal zoom, 3D dish at close zoom)
      const station = marker("gcs", "gcs-lod", () => {
        const group = new THREE.Group();
        const body = new THREE.Group();
        const base = new THREE.Mesh(
          new THREE.CylinderGeometry(size * 1.6, size * 1.9, size * 0.35, 6),
          new THREE.MeshStandardMaterial({ color: "#252730", roughness: 0.8 })
        );
        body.add(base);
        const mast = new THREE.Mesh(
          new THREE.CylinderGeometry(size * 0.09, size * 0.17, size * 2.3, 5),
          new THREE.MeshStandardMaterial({ color: "#8d8892", metalness: 0.4 })
        );
        mast.position.y = size * 1.15;
        body.add(mast);
        const dish = new THREE.Mesh(
          new THREE.SphereGeometry(size * 0.7, 18, 12, 0, Math.PI * 2, 0, 1.05),
          new THREE.MeshStandardMaterial({ color: "#ece6df", side: THREE.DoubleSide })
        );
        dish.rotation.z = -0.65;
        dish.position.y = size * 2.1;
        body.add(dish);
        group.add(body);

        const glyph = createFlatGlyphSprite("GCS", STATUS_COLORS.healthy, false);
        group.add(glyph);

        const tag = createLabelSprite("GCS", STATUS_COLORS.healthy, size);
        tag.position.y = size * 3.6;
        group.add(tag);

        group.userData.body = body;
        group.userData.glyph = glyph;
        group.userData.tag = tag;
        return group;
      });
      shown.add("gcs");
      station.position.copy(project(state.gcs.position));
      if (station.userData.body && station.userData.glyph) {
        lodEntries.push({
          id: state.gcs.id,
          group: station,
          body: station.userData.body,
          glyph: station.userData.glyph,
          isSelected: false,
          isHovered: false,
          isRelay: false,
          isLifeline: true,
          priority: 80,
          role: "SURVEYOR",
        });
      }
      if (station.userData.tag) {
        labelEntries.push({ id: state.gcs.id, sprite: station.userData.tag, group: station, priority: 80 });
      }

      // Note: overlays use persistent pools (no overlays.clear() / dispose(overlays) per tick!)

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

      const _scratchA = new THREE.Vector3();
      const _scratchB = new THREE.Vector3();

      // 2. UAV fleet: merged 3D body (FULL) + flat glyph sprite (GLYPH), hover handled by visibility only
      const activeUavOverlayIds = new Set<string>();
      for (const uav of Object.values(state.uavs)) {
        landmarks.set(uav.id, uav.position);
        const key = `uav/${uav.id}`;
        shown.add(key);
        activeUavOverlayIds.add(uav.id);

        const isSelected = uav.id === selectedUavId;
        const isHovered = uav.id === view.hoveredEntity;
        const isRelay = uav.role === "RELAY" || uav.role === "BACKUP_RELAY";
        const isDisconnected = uav.path_to_gcs.length <= 1 && uav.role !== "FAILED";
        const isFailedUav = uav.role === "FAILED";
        const roleVisual = ROLE_STATUS_MAP[uav.role as UAVRole] ?? ROLE_STATUS_MAP.SURVEYOR;
        const color = roleVisual.color;
        const isLifelineNode = lifelineNodeIds.has(uav.id);

        const labelText =
          isIncidentActive && isDisconnected
            ? `${uav.id.toUpperCase()} · no path`
            : uav.id.toUpperCase();
        const labelDotColor = isIncidentActive && isDisconnected ? STATUS_COLORS.outage : color;
        const dimOpacity =
          isFailedUav && isRecoveryBeat
            ? 0.35
            : isFaultActive && !isFailedUav && !isDisconnected && !isSelected && !isLifelineNode
              ? 0.35
              : 1.0;

        const showAccentRing = isSelected || (isFailedUav && isFaultActive);

        // Hover is NOT in signature: handled by toggling hover ring & label visibility!
        const group = marker(key, `${uav.role}/${color}/${labelText}/${dimOpacity}`, () => {
          const figure = new THREE.Group();
          const body = createUavMarker(uav.role as UAVRole, color, isFailedUav, size, dimOpacity);
          const glyph = createFlatGlyphSprite(uav.role as UAVRole, color, isFailedUav);
          (glyph.material as THREE.SpriteMaterial).opacity = dimOpacity;
          figure.add(body);
          figure.add(glyph);

          const tag = createLabelSprite(labelText, labelDotColor, size);
          tag.position.y = size * 2.8;
          figure.add(tag);

          const ring = new THREE.Mesh(
            new THREE.RingGeometry(size * 1.8, size * 2.05, 36),
            new THREE.MeshBasicMaterial({ color: STATUS_COLORS.hot, side: THREE.DoubleSide })
          );
          ring.rotation.x = -Math.PI / 2;
          ring.visible = false;
          figure.add(ring);

          figure.userData.uav = uav.id;
          figure.userData.body = body;
          figure.userData.glyph = glyph;
          figure.userData.tag = tag;
          figure.userData.ring = ring;
          return figure;
        });

        if (group.userData.ring) {
          group.userData.ring.visible = showAccentRing || isHovered;
        }

        const uavPos = project(uav.position);
        group.position.copy(uavPos);
        const [vx, vy] = uav.velocity;
        if (Math.hypot(vx, vy) > 0.1) group.rotation.y = Math.atan2(-vx, vy);

        if (group.userData.body && group.userData.glyph) {
          lodEntries.push({
            id: uav.id,
            group,
            body: group.userData.body,
            glyph: group.userData.glyph,
            isSelected,
            isHovered,
            isRelay,
            isLifeline: isLifelineNode,
            priority: isSelected ? 100 : isHovered ? 90 : isFailedUav ? 75 : isDisconnected ? 70 : isLifelineNode ? 60 : isRelay ? 50 : 30,
            role: uav.role as UAVRole,
          });
        }
        if (group.userData.tag) {
          const priority = isSelected ? 100 : isHovered ? 90 : isFailedUav ? 75 : isDisconnected ? 70 : isLifelineNode ? 60 : isRelay ? 50 : 20;
          labelEntries.push({ id: uav.id, sprite: group.userData.tag, group, priority });
        }

        let uOv = uavOverlayPool.get(uav.id);
        if (!uOv) {
          const stem = line([uavPos, uavPos], STATUS_COLORS.fg, 0.22);
          const waypoint = line([uavPos, uavPos], color, 0.35, size * 0.55);
          const trail = line([uavPos, uavPos], color, 0.3);
          overlays.add(stem, waypoint, trail);
          uOv = { stem, waypoint, trail };
          uavOverlayPool.set(uav.id, uOv);
        }

        const groundHeight = terrainHeight(uavPos.x / span, uavPos.z / span);
        uOv.stem.material = getLineMaterial(STATUS_COLORS.fg, isFaultActive && dimOpacity < 1 ? 0.10 : 0.22);
        updateSeg(uOv.stem, uavPos, _scratchB.set(uavPos.x, groundHeight, uavPos.z));

        if (view.layers.waypoints && uav.role !== "FAILED") {
          const target = project(uav.target_position);
          if (target.distanceToSquared(group.position) > 1) {
            uOv.waypoint.visible = true;
            uOv.waypoint.material = getLineMaterial(color, isSelected ? 0.95 : 0.35, size * 0.55);
            updateSeg(uOv.waypoint, group.position, target);
            uOv.waypoint.computeLineDistances();
          } else {
            uOv.waypoint.visible = false;
          }
        } else {
          uOv.waypoint.visible = false;
        }

        if (view.layers.trails) {
          const samples = history
            .slice(-80)
            .flatMap((frame) =>
              frame.timestamp <= state.timestamp && frame.uavs[uav.id]
                ? [project(frame.uavs[uav.id].position)]
                : []
            );
          if (samples.length) {
            uOv.trail.visible = true;
            uOv.trail.material = getLineMaterial(color, isSelected ? 0.9 : 0.3);
            uOv.trail.geometry.setFromPoints([...samples, group.position]);
          } else {
            uOv.trail.visible = false;
          }
        } else {
          uOv.trail.visible = false;
        }
      }

      for (const [uid, uOv] of uavOverlayPool) {
        if (!activeUavOverlayIds.has(uid)) {
          overlays.remove(uOv.stem, uOv.waypoint, uOv.trail);
          uOv.stem.geometry.dispose();
          uOv.waypoint.geometry.dispose();
          uOv.trail.geometry.dispose();
          uavOverlayPool.delete(uid);
        }
      }

      // 3. PoIs & Clean Survey Footprints (pooled)
      const activePoiIds = new Set<string>();
      for (const poi of Object.values(state.pois)) {
        const key = `poi/${poi.id}`;
        shown.add(key);
        activePoiIds.add(poi.id);
        const isSelected = poi.id === selectedPoiId;
        const isHovered = poi.id === view.hoveredEntity;
        const isCompleted = poi.status === "COMPLETED";

        const color = isCompleted
          ? STATUS_COLORS.healthy
          : poi.emergency
            ? STATUS_COLORS.outage
            : STATUS_COLORS.relay;

        const shouldShowLabel = isSelected || isHovered || poi.emergency;

        const group = marker(key, `${color}/${isSelected}`, () => {
          const figure = new THREE.Group();
          const beacon = new THREE.Mesh(
            new THREE.OctahedronGeometry(size * 0.8),
            getSharedAccentMat(color, 1)
          );
          figure.add(beacon);

          const ring = new THREE.Mesh(
            new THREE.RingGeometry(size * 1.4, size * 1.6, 36),
            new THREE.MeshBasicMaterial({ color: STATUS_COLORS.hot, side: THREE.DoubleSide })
          );
          ring.rotation.x = -Math.PI / 2;
          ring.visible = isSelected;
          figure.add(ring);

          const tag = createLabelSprite(
            poi.id.toUpperCase() + (isCompleted ? " ✓" : ""),
            color,
            size * 0.82
          );
          tag.position.y = size * 1.8;
          figure.add(tag);

          figure.userData.poi = poi.id;
          figure.userData.ring = ring;
          figure.userData.tag = tag;
          return figure;
        });

        if (group.userData.ring) group.userData.ring.visible = isSelected || isHovered;
        if (group.userData.tag) {
          if (shouldShowLabel) {
            labelEntries.push({
              id: `poi/${poi.id}`,
              sprite: group.userData.tag,
              group,
              priority: isSelected ? 95 : isHovered ? 88 : 65,
            });
          } else {
            group.userData.tag.visible = false;
          }
        }

        const poiPos = project(poi.position);
        group.position.copy(poiPos);
        const poiGround = terrainHeight(poiPos.x / span, poiPos.z / span);

        let pOv = poiOverlayPool.get(poi.id);
        if (!pOv) {
          const stem = line([poiPos, poiPos], color, 0.4, size * 0.5);
          const radius = size * 4.0;
          const fill = new THREE.Mesh(
            new THREE.CircleGeometry(radius, 32),
            new THREE.MeshBasicMaterial({
              color: STATUS_COLORS.fg,
              transparent: true,
              opacity: 0.1,
              depthWrite: false,
              polygonOffset: true,
              polygonOffsetFactor: -2,
              polygonOffsetUnits: -2,
            })
          );
          fill.rotation.x = -Math.PI / 2;

          const ringPts: THREE.Vector3[] = [];
          for (let ri = 0; ri < 32; ri++) {
            const ang = (ri / 32) * Math.PI * 2;
            ringPts.push(new THREE.Vector3(Math.cos(ang) * radius, 0, Math.sin(ang) * radius));
          }
          const outline = new THREE.LineLoop(
            new THREE.BufferGeometry().setFromPoints(ringPts),
            getLineMaterial(STATUS_COLORS.fg, 0.42)
          );
          overlays.add(stem, fill, outline);
          pOv = { stem, fill, outline };
          poiOverlayPool.set(poi.id, pOv);
        }

        updateSeg(pOv.stem, poiPos, _scratchB.set(poiPos.x, poiGround, poiPos.z));
        pOv.stem.material = getLineMaterial(color, 0.4, size * 0.5);

        if (view.layers.coverage) {
          pOv.fill.visible = true;
          pOv.outline.visible = true;
          pOv.fill.position.set(poiPos.x, poiGround + 0.28, poiPos.z);
          pOv.outline.position.set(poiPos.x, poiGround + 0.30, poiPos.z);
          const fMat = pOv.fill.material as THREE.MeshBasicMaterial;
          fMat.color.set(isCompleted ? STATUS_COLORS.fg : STATUS_COLORS.dim);
          fMat.opacity = isCompleted ? 0.10 : 0.03;
          pOv.outline.material = getLineMaterial(
            isCompleted ? STATUS_COLORS.fg : STATUS_COLORS.dim,
            isCompleted ? 0.42 : 0.15
          );
        } else {
          pOv.fill.visible = false;
          pOv.outline.visible = false;
        }
      }

      for (const [pid, pOv] of poiOverlayPool) {
        if (!activePoiIds.has(pid)) {
          overlays.remove(pOv.stem, pOv.fill, pOv.outline);
          pOv.stem.geometry.dispose();
          pOv.fill.geometry.dispose();
          (pOv.fill.material as THREE.Material).dispose();
          pOv.outline.geometry.dispose();
          poiOverlayPool.delete(pid);
        }
      }

      // Cleanup defunct entity markers
      for (const [key, entry] of objects) {
        if (shown.has(key)) continue;
        scene.remove(entry.group);
        dispose(entry.group);
        objects.delete(key);
      }

      // 4. Mesh Links & Primary Lifeline (Persistent Link Pool — zero per-tick rebuilds)
      const activeLinkKeys = new Set<string>();
      if (view.layers.links) {
        let packetIdx = 0;
        const dummy = new THREE.Object3D();
        const nowPerf = performance.now();

        for (const lk of state.links) {
          const a = root(lk.uav_a);
          const b = root(lk.uav_b);
          const posA = landmarks.get(a);
          const posB = landmarks.get(b);
          if (!posA || !posB) continue;

          const pA = project(posA);
          const pB = project(posB);
          const edgeId = edgeKey(a, b);
          activeLinkKeys.add(edgeId);

          const isSelectedPath = highlightedEdges.has(edgeId);
          const isLifeline = !selectedUavId && lifelineEdges.has(edgeId);
          const isOutage = !lk.active || lk.pdr === 0;
          const isDegraded = !isOutage && lk.pdr < 75;

          let linkColor: string = STATUS_COLORS.healthy;
          let linkOpacity = isFaultActive ? 0.14 : 0.26;

          if (isSelectedPath) {
            linkColor = STATUS_COLORS.hot;
            linkOpacity = 1.0;
          } else if (isLifeline) {
            const hopIdx = lifelineEdgeOrder.get(edgeId) ?? 0;
            const totalHops = Math.max(1, lifelineEdgeOrder.size);
            const hopVisible = !isRecoveryBeat || hopIdx / totalHops <= recoveryDrawProgress;
            linkColor = STATUS_COLORS.relay;
            linkOpacity = hopVisible ? 0.95 : 0.08;
          } else if (isOutage) {
            linkColor = STATUS_COLORS.outage;
            linkOpacity = isFaultActive ? 0.95 : 0.75;
          } else if (isDegraded) {
            linkColor = STATUS_COLORS.degraded;
            linkOpacity = 0.55;
          }

          let lPool = linkPool.get(edgeId);
          if (!lPool) {
            const baseLine = line([pA, pB], linkColor, linkOpacity);
            const under = line2([pA, pB], linkColor, 9, 0.25);
            const core = line2([pA, pB], linkColor, 2.5, linkOpacity);
            const x1 = line([pA, pB], STATUS_COLORS.outage, 0.9);
            const x2 = line([pA, pB], STATUS_COLORS.outage, 0.9);
            overlays.add(baseLine, under, core, x1, x2);
            lPool = { line: baseLine, under, core, x1, x2, lastKey: "" };
            linkPool.set(edgeId, lPool);
          }

          const isHeroRoute = (isLifeline && linkOpacity > 0.5) || isSelectedPath;
          const stateSig = `${isHeroRoute}/${linkColor}/${linkOpacity.toFixed(2)}/${isDegraded}`;

          if (isHeroRoute) {
            lPool.line.visible = false;
            lPool.under.visible = true;
            lPool.core.visible = true;
            lPool.core.userData.link = lk;
            updateLine2Pos(lPool.under, pA, pB);
            updateLine2Pos(lPool.core, pA, pB);
            if (lPool.lastKey !== stateSig) {
              lPool.under.material.color.set(linkColor);
              lPool.core.material.color.set(linkColor);
              lPool.core.material.opacity = linkOpacity;
            }
          } else {
            lPool.under.visible = false;
            lPool.core.visible = false;
            lPool.line.visible = true;
            lPool.line.userData.link = lk;
            updateSeg(lPool.line, pA, pB);
            const dash = isDegraded ? size * 0.75 : 0;
            if (lPool.lastKey !== stateSig) {
              lPool.line.material = getLineMaterial(linkColor, linkOpacity, dash);
              if (dash) lPool.line.computeLineDistances();
            }
          }
          lPool.lastKey = stateSig;

          if (isOutage) {
            lPool.x1.visible = true;
            lPool.x2.visible = true;
            const mx = (pA.x + pB.x) * 0.5;
            const my = (pA.y + pB.y) * 0.5;
            const mz = (pA.z + pB.z) * 0.5;
            const xSize = size * 0.7;
            updateSeg(lPool.x1, _scratchA.set(mx - xSize, my - xSize, mz), _scratchB.set(mx + xSize, my + xSize, mz));
            updateSeg(lPool.x2, _scratchA.set(mx - xSize, my + xSize, mz), _scratchB.set(mx + xSize, my - xSize, mz));
          } else {
            lPool.x1.visible = false;
            lPool.x2.visible = false;
            if (isHeroRoute && packetIdx < maxPackets) {
              const speedFactor = Math.max(0.2, lk.pdr / 100);
              const tOffset = prefersReducedMotion ? 0.5 : (nowPerf * 0.001 * speedFactor) % 1.0;
              dummy.position.lerpVectors(pA, pB, tOffset);
              dummy.scale.setScalar(1.5);
              dummy.updateMatrix();
              packetMesh.setMatrixAt(packetIdx++, dummy.matrix);
            }
          }
        }
        packetMesh.count = packetIdx;
        packetMesh.instanceMatrix.needsUpdate = true;
      } else {
        packetMesh.count = 0;
      }

      for (const [eid, lPool] of linkPool) {
        if (!activeLinkKeys.has(eid) || !view.layers.links) {
          if (!activeLinkKeys.has(eid)) {
            overlays.remove(lPool.line, lPool.under, lPool.core, lPool.x1, lPool.x2);
            lPool.line.geometry.dispose();
            lPool.under.geometry.dispose();
            lPool.under.material.dispose();
            lPool.core.geometry.dispose();
            lPool.core.material.dispose();
            lPool.x1.geometry.dispose();
            lPool.x2.geometry.dispose();
            linkPool.delete(eid);
          } else {
            lPool.line.visible = false;
            lPool.under.visible = false;
            lPool.core.visible = false;
            lPool.x1.visible = false;
            lPool.x2.visible = false;
          }
        }
      }
    }

    const ray = new THREE.Raycaster();
    ray.params.Line = { threshold: size * 0.75 };
    let down = new THREE.Vector2();
    let fanOutUntil = 0;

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
          const clickedId = object.userData.uav as string;
          if (callbacks.selectedUavId === clickedId) {
            fanOutUntil = performance.now() + LOD_CONFIG.clusterFanOutMs;
          } else {
            callbacks.onSelectUav(clickedId);
          }
          return;
        }
        if (object.userData.poi) {
          callbacks.onSelectPoi(object.userData.poi);
          return;
        }
        object = object.parent ?? undefined;
      }

      const edge = ray.intersectObjects(
        overlays.children.filter((obj) => obj.userData.link && obj.visible),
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

    // On-demand + paused + adaptive DPR state
    let previous: typeof current.current | null = null;
    let isIntersecting = true;
    let needsRender = true;
    let currentDpr = baseDpr;
    let fastSince = 0;

    const io = new IntersectionObserver(
      (entries) => {
        isIntersecting = entries[0]?.isIntersecting ?? true;
        if (isIntersecting) needsRender = true;
      },
      { threshold: 0.05 }
    );
    io.observe(node);

    const onControlsChange = () => {
      needsRender = true;
    };
    controls.addEventListener("change", onControlsChange);

    const onVisibilityChange = () => {
      if (!document.hidden) needsRender = true;
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    // Per-UAV Screen-Space LOD state + reused scratchpad vectors (zero allocations in loop)
    const lodStateMap = new Map<string, { mode: "FULL" | "GLYPH"; lastSwitchMs: number; fade: number }>();
    const screenPts = new Map<string, { x: number; y: number }>();
    const _projVec = new THREE.Vector3();
    const _worldAnchor = new THREE.Vector3();
    const placedBoxes: Array<{ l: number; r: number; t: number; b: number }> = [];
    let lastDebugUpdateMs = 0;
    let lastLoopMs = performance.now();

    renderer.setAnimationLoop(() => {
      const now = performance.now();
      const dtLoop = Math.min(100, Math.max(1, now - lastLoopMs));
      lastLoopMs = now;
      const view = current.current;

      if (document.hidden || !isIntersecting || view.props.paused) {
        return;
      }

      const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const stateChanged = previous !== view;
      if (stateChanged) {
        update(view);
        previous = view;
        needsRender = true;
      }

      // Stop auto-orbit after 60s of idle
      const idleMs = now - lastInteractionTime;
      const canOrbit = idleMs > 10000 && idleMs < 60000;
      if (canOrbit && !cameraEasingTarget && !(controls as unknown as { state?: number }).state && !prefersReducedMotion) {
        controls.autoRotate = true;
        controls.autoRotateSpeed = 0.4;
        needsRender = true;
      } else {
        controls.autoRotate = false;
      }

      if (cameraEasingTarget) {
        controls.target.lerp(cameraEasingTarget, 0.05);
        needsRender = true;
        if (controls.target.distanceTo(cameraEasingTarget) < 1.0) {
          cameraEasingTarget = null;
        }
      }

      if (shockwaveActive) {
        shockwaveTime += 0.035;
        const currentRadius = size * (0.8 + shockwaveTime * 12);
        shockwaveRing.position.copy(shockwavePos);
        shockwaveRing.scale.set(currentRadius, currentRadius, 1);
        (shockwaveRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1.0 - shockwaveTime * 1.5);
        needsRender = true;
        if (shockwaveTime > 1.0) {
          shockwaveActive = false;
          (shockwaveRing.material as THREE.MeshBasicMaterial).opacity = 0;
        }
      }

      // Keep animating when lifeline packets are flowing
      if (!prefersReducedMotion && view.props.swarmState.links.length > 0 && view.layers.links) {
        needsRender = true;
      }

      if (!needsRender) return;
      needsRender = false;

      // 1. Project all markers to screen pixels (reused vectors, zero allocations)
      const vw = Math.max(1, node.clientWidth);
      const vh = Math.max(1, node.clientHeight);
      screenPts.clear();
      for (const entry of lodEntries) {
        _projVec.copy(entry.group.position).project(camera);
        if (_projVec.z <= 1) {
          screenPts.set(entry.id, {
            x: (_projVec.x * 0.5 + 0.5) * vw,
            y: (-_projVec.y * 0.5 + 0.5) * vh,
          });
        }
      }

      // 2. Always render original 3D drone & GCS bodies (no flat glyph swap)
      const fullCount = lodEntries.filter((e) => e.id !== view.props.swarmState.gcs.id).length;
      const glyphCount = 0;
      const lodDebugLines: string[] = [];
      for (const entry of lodEntries) {
        entry.body.visible = true;
        entry.glyph.visible = false;
      }

      // 3. Constant screen-size labels + 2D screen-space overlap declutter
      placedBoxes.length = 0;
      const sortedLabels = [...labelEntries].sort((a, b) => b.priority - a.priority);
      for (const item of sortedLabels) {
        const entryMeta = lodEntries.find((e) => e.id === item.id);
        if (entryMeta) {
          const showLabel = entryMeta.isSelected || entryMeta.isHovered || entryMeta.isLifeline || entryMeta.isRelay;
          if (!showLabel && item.id !== view.props.swarmState.gcs.id) {
            item.sprite.visible = false;
            continue;
          }
        }

        _worldAnchor.copy(item.group.position).add(item.sprite.position);
        const dist = camera.position.distanceTo(_worldAnchor);
        const hWorld = dist * 0.019;
        item.sprite.scale.set(hWorld * (340 / 72), hWorld, 1);

        _projVec.copy(_worldAnchor).project(camera);
        if (_projVec.z > 1) {
          item.sprite.visible = false;
          continue;
        }
        const sx = (_projVec.x * 0.5 + 0.5) * vw;
        const sy = (-_projVec.y * 0.5 + 0.5) * vh;
        const halfW = 54;
        const halfH = 14;
        const box = { l: sx - halfW, r: sx + halfW, t: sy - halfH, b: sy + halfH };
        const overlaps = placedBoxes.some(
          (p) => !(box.r < p.l || box.l > p.r || box.b < p.t || box.t > p.b)
        );
        if (overlaps) {
          item.sprite.visible = false;
        } else {
          item.sprite.visible = true;
          placedBoxes.push(box);
        }
      }

      controls.update();
      const t0 = performance.now();
      renderer.render(scene, camera);
      const dtFrame = performance.now() - t0;

      const w = window as unknown as {
        __aresPerf?: {
          frameTimes: number[];
          avgMs: number;
          calls: number;
          geometries: number;
          textures: number;
        };
      };
      if (!w.__aresPerf) {
        w.__aresPerf = { frameTimes: [], avgMs: 0, calls: 0, geometries: 0, textures: 0 };
      }
      w.__aresPerf.frameTimes.push(dtFrame);
      if (w.__aresPerf.frameTimes.length > 30) w.__aresPerf.frameTimes.shift();
      const avgMs = w.__aresPerf.frameTimes.reduce((s, v) => s + v, 0) / w.__aresPerf.frameTimes.length;
      w.__aresPerf.avgMs = avgMs;
      w.__aresPerf.calls = renderer.info.render.calls;
      w.__aresPerf.geometries = renderer.info.memory.geometries;
      w.__aresPerf.textures = renderer.info.memory.textures;

      // Adaptive resolution
      if (w.__aresPerf.frameTimes.length >= 30) {
        if (avgMs > 20 && currentDpr > 1.0) {
          currentDpr = Math.max(1.0, currentDpr - 0.125);
          renderer.setPixelRatio(currentDpr);
          fastSince = 0;
        } else if (avgMs < 12 && currentDpr < baseDpr) {
          if (!fastSince) fastSince = now;
          if (now - fastSince > 2000) {
            currentDpr = Math.min(baseDpr, currentDpr + 0.125);
            renderer.setPixelRatio(currentDpr);
            fastSince = now;
          }
        } else {
          fastSince = 0;
        }
      }

      if ((debugFlags.perf || debugFlags.lod) && now - lastDebugUpdateMs > 250) {
        lastDebugUpdateMs = now;
        if (debugFlags.perf) {
          setPerfReadout({
            fps: Math.round(1000 / Math.max(1, dtLoop)),
            avgMs: Number(avgMs.toFixed(2)),
            calls: renderer.info.render.calls,
            geos: renderer.info.memory.geometries,
            tex: renderer.info.memory.textures,
            dpr: Number(currentDpr.toFixed(2)),
          });
        }
        if (debugFlags.lod) {
          setLodReadout({ full: fullCount, glyph: glyphCount, details: lodDebugLines.slice(0, 5) });
        }
      }
    });

    return () => {
      node.removeEventListener("pointerdown", handleUserInteraction);
      node.removeEventListener("wheel", handleUserInteraction);
      renderer.domElement.removeEventListener("pointerdown", pointerDown);
      renderer.domElement.removeEventListener("pointermove", pointerMove);
      renderer.domElement.removeEventListener("pointerup", pointerUp);
      controls.removeEventListener("change", onControlsChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      io.disconnect();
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

      {/* ?perf=1 & ?lod=1 Debug HUDs */}
      {(perfReadout || lodReadout) && (
        <div className="absolute top-12 left-3 z-20 rounded-[2px] border border-rule bg-bg/90 px-2.5 py-1.5 text-xs font-mono text-fg space-y-1 pointer-events-none">
          {perfReadout && (
            <div>
              {perfReadout.fps} FPS · {perfReadout.avgMs}ms · {perfReadout.calls} calls · {perfReadout.geos} geos · {perfReadout.tex} tex · DPR {perfReadout.dpr}
            </div>
          )}
          {lodReadout && (
            <div className="text-dim">
              LOD: {lodReadout.full} FULL / {lodReadout.glyph} GLYPH
              {lodReadout.details.length > 0 && (
                <div className="mt-0.5">{lodReadout.details.join(" | ")}</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default React.memo(TacticalMap3D, (prev, next) => {
  return (
    prev.swarmState === next.swarmState &&
    prev.selectedUavId === next.selectedUavId &&
    prev.selectedPoiId === next.selectedPoiId &&
    prev.history.length === next.history.length &&
    prev.incident?.active === next.incident?.active &&
    prev.incident?.recovered === next.incident?.recovered &&
    prev.incident?.recoveredAt === next.incident?.recoveredAt &&
    prev.paused === next.paused
  );
});
