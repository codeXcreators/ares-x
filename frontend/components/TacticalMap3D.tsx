"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Camera, Layers3, LocateFixed, Radio, Route } from "lucide-react";
import type { Geofence, LinkMetrics, Position, SwarmState, UAVRole } from "@/types/swarm";

type Props = {
  swarmState: SwarmState;
  selectedUavId: string | null;
  selectedPoiId: string | null;
  onSelectUav: (id: string | null) => void;
  onSelectPoi: (id: string | null) => void;
  onSelectLink: (link: LinkMetrics) => void;
  history: readonly SwarmState[];
  className?: string;
};

const ROLE: Record<UAVRole, string> = {
  SURVEYOR: "#72ecff", RELAY: "#ffce70", BACKUP_RELAY: "#c6a6ff",
  RTB: "#ffa169", FAILED: "#ff666f", EMERGENCY: "#f9a8d4", IDLE: "#cbd5e1",
};
const edgeKey = (a: string, b: string) => [a, b].sort().join("/");

function dispose(object: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  object.traverse(child => {
    if ("geometry" in child) geometries.add(child.geometry as THREE.BufferGeometry);
    if ("material" in child) {
      const entries = Array.isArray(child.material) ? child.material : [child.material];
      entries.forEach(material => materials.add(material as THREE.Material));
    }
  });
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => {
    if ("map" in material && material.map instanceof THREE.Texture) material.map.dispose();
    material.dispose();
  });
}

function label(text: string, color: string, size: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 384;
  canvas.height = 72;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.Object3D();
  ctx.font = "600 26px monospace";
  const width = Math.min(canvas.width - 4, ctx.measureText(text).width + 30);
  const start = (canvas.width - width) / 2;
  ctx.fillStyle = "#101c22";
  ctx.fillRect(start, 8, width, 52);
  ctx.fillStyle = color;
  ctx.fillRect(start, 8, 4, 52);
  ctx.fillStyle = "#effaff";
  ctx.textAlign = "center";
  ctx.fillText(text, canvas.width / 2, 44, width - 18);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }));
  sprite.scale.set(size * 12, size * 2.25, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function line(points: THREE.Vector3[], color: string, opacity: number, dash = 0) {
  const opts = { color, opacity, transparent: opacity < 1, depthWrite: false };
  const material = dash
    ? new THREE.LineDashedMaterial({ ...opts, dashSize: dash, gapSize: dash * 0.65 })
    : new THREE.LineBasicMaterial(opts);
  const result = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material);
  if (dash) result.computeLineDistances();
  return result;
}

function terrain(span: number, datum: number, station: THREE.Vector3) {
  const world = new THREE.Group();
  const width = span * 1.65;
  const riverAt = (x: number) => -0.30 + 0.11 * Math.sin(x * 9) + 0.12 * x;
  const riverDistance = (x: number, z: number) => Math.abs(z - riverAt(x));
  const height = (x: number, z: number) => {
    const ridge = Math.sin(x * 12 + Math.cos(z * 7)) * Math.cos(z * 11);
    const folds = (0.5 + ridge / 2) ** 2.3;
    const river = Math.min(1, riverDistance(x, z) / 0.05);
    const surface = datum - span * (0.01 + (1 - river) * 0.065 + (1 - folds) * river * 0.047);
    const stationDistance = Math.hypot(x - station.x / span, z - station.z / span);
    return THREE.MathUtils.lerp(station.y - span * 0.002, surface, THREE.MathUtils.smoothstep(stationDistance, 0.018, 0.075));
  };
  const geometry = new THREE.PlaneGeometry(width, width, 160, 160);
  geometry.rotateX(-Math.PI / 2);
  const vertices = geometry.attributes.position;
  const colors = new Float32Array(vertices.count * 3);
  const low = new THREE.Color("#53634a"), high = new THREE.Color("#9b9071");
  const bank = new THREE.Color("#967a57"), color = new THREE.Color();
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i) / span, z = vertices.getZ(i) / span;
    const y = height(x, z);
    vertices.setY(i, y);
    const grain = Math.sin(x * 381 + z * 203) * Math.cos(z * 337);
    color.copy(low).lerp(high, Math.min(1, Math.max(0, (y - datum) / (span * 0.055) + 0.72 + grain * 0.13)));
    if (riverDistance(x, z) < 0.047) color.lerp(bank, 0.75);
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const ground = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  ground.receiveShadow = true;
  world.add(ground);

  const water = new THREE.PlaneGeometry(width, 1, 150, 1);
  water.rotateX(-Math.PI / 2);
  const waterVertices = water.attributes.position;
  for (let i = 0; i < waterVertices.count; i++) {
    const x = waterVertices.getX(i) / span;
    waterVertices.setY(i, datum - span * 0.052);
    waterVertices.setZ(i, (riverAt(x) + Math.sign(waterVertices.getZ(i)) * 0.024) * span);
  }
  water.computeVertexNormals();
  world.add(new THREE.Mesh(water, new THREE.MeshStandardMaterial({ color: "#246a79", roughness: 0.29, metalness: 0.24 })));

  const treeGeometry = new THREE.ConeGeometry(span * 0.007, span * 0.020, 6);
  const trees = new THREE.InstancedMesh(treeGeometry, new THREE.MeshStandardMaterial({ color: "#263f36", roughness: 1 }), 520);
  const matrix = new THREE.Matrix4();
  const noise = (i: number) => {
    const n = Math.sin(i * 127.1 + 41.5) * 43758.5453;
    return n - Math.floor(n);
  };
  let index = 0;
  for (let i = 0; i < 900 && index < trees.count; i++) {
    const x = (noise(i * 3) - 0.5) * 1.55;
    const z = (noise(i * 3 + 1) - 0.5) * 1.55;
    if (riverDistance(x, z) < 0.060 || Math.hypot(x - station.x / span, z - station.z / span) < 0.04
      || Math.sin(x * 22) + Math.cos(z * 27) < -0.65) continue;
    const scale = 0.45 + noise(i * 3 + 2) * 0.9;
    matrix.makeScale(scale, scale, scale);
    matrix.setPosition(x * span, height(x, z) + span * 0.008 * scale, z * span);
    trees.setMatrixAt(index++, matrix);
  }
  trees.count = index;
  world.add(trees);
  return world;
}

function quadcopter(color: string, failed: boolean, size: number) {
  const craft = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({ color: "#25323d", metalness: 0.45, roughness: 0.48 });
  const arm = new THREE.MeshStandardMaterial({ color: "#bac7cb", metalness: 0.3, roughness: 0.46 });
  const accent = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.48 });
  const disc = new THREE.MeshBasicMaterial({ color: "#b5d4db", transparent: true, opacity: failed ? 0.16 : 0.30, depthWrite: false, side: THREE.DoubleSide });
  const box = (w: number, h: number, d: number, material: THREE.Material) =>
    new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  craft.add(box(1.15, 0.35, 1.45, shell));
  const canopy = box(0.83, 0.16, 0.85, accent);
  canopy.position.set(0, 0.2, -0.10);
  craft.add(canopy);
  for (const direction of [-1, 1]) {
    const spar = box(0.14, 0.13, 3.4, arm);
    spar.rotation.y = direction * Math.PI / 4;
    craft.add(spar);
    for (const side of [-1, 1]) {
      const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.22, 12), accent);
      motor.position.set(side * 1.15, 0.04, direction * side * 1.15);
      craft.add(motor);
      const rotor = new THREE.Mesh(new THREE.CircleGeometry(0.67, 24), disc);
      rotor.rotation.x = -Math.PI / 2;
      rotor.position.copy(motor.position).y += 0.14;
      craft.add(rotor);
    }
  }
  craft.scale.setScalar(size);
  craft.rotation.z = failed ? 0.33 : 0;
  return craft;
}

export default function TacticalMap3D(props: Props) {
  const { swarmState, className } = props;
  const mount = useRef<HTMLDivElement>(null);
  const rendererActions = useRef<{ reset: () => void; overhead: () => void; screenshot: () => void } | null>(null);
  const [layers, setLayers] = useState({ links: true, trails: true, waypoints: true });
  const [unavailable, setUnavailable] = useState(false);
  const current = useRef({ props, layers });
  useEffect(() => { current.current = { props, layers }; }, [props, layers]);
  const fenceKey = JSON.stringify(swarmState.geofence ?? null);
  const session = swarmState.metrics.session_id;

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
    const points = [current.current.props.swarmState.gcs.position,
      ...Object.values(current.current.props.swarmState.pois).map(p => p.position),
      ...Object.values(current.current.props.swarmState.uavs).map(u => u.position)];
    const low = fence?.min ?? ([0, 1, 2].map(axis => Math.min(0, ...points.map(p => p[axis]))) as Position);
    const high = fence?.max ?? ([0, 1, 2].map(axis => Math.max(1, ...points.map(p => p[axis]))) as Position);
    const span = Math.max(high[0] - low[0], high[1] - low[1], 40);
    const originX = (low[0] + high[0]) / 2;
    const originY = (low[1] + high[1]) / 2;
    const project = ([x, y, alt]: Position) => new THREE.Vector3(x - originX, alt, originY - y);
    const size = span * 0.011;
    renderer.setPixelRatio(Math.min(1.75, devicePixelRatio));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.style.display = "block";
    renderer.domElement.setAttribute("aria-label", "Three-dimensional swarm map");
    node.append(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#15242d");
    scene.fog = new THREE.FogExp2("#293f45", 0.28 / span);
    scene.add(new THREE.HemisphereLight("#d5ecff", "#827858", 2.25));
    const sun = new THREE.DirectionalLight("#ffe0a2", 2.6);
    sun.position.set(-span, span * 0.7, span * 0.55);
    scene.add(sun);
    scene.add(terrain(span, low[2], project(current.current.props.swarmState.gcs.position)));
    if (fence) {
      const dims = [high[0] - low[0], high[2] - low[2], high[1] - low[1]] as const;
      const box = new THREE.BoxGeometry(...dims);
      const border = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({
        color: "#edb46c", opacity: 0.52, transparent: true,
      }));
      box.dispose();
      border.position.y = (low[2] + high[2]) / 2;
      scene.add(border);
    }
    const camera = new THREE.PerspectiveCamera(42, 1, span * 0.002, span * 13);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.minDistance = span * 0.05;
    controls.maxDistance = span * 4;
    controls.maxPolarAngle = Math.PI * 0.49;
    const reset = () => {
      const aspectScale = Math.max(1, 1.27 / camera.aspect);
      const altitude = (low[2] + high[2]) / 2;
      const extent = Math.max(span, high[2] - low[2]);
      controls.target.set(0, altitude, 0);
      camera.position.set(extent * 0.68 * aspectScale, altitude + extent * 0.75 * aspectScale, extent * 0.92 * aspectScale);
      controls.update();
    };
    const resize = () => {
      camera.aspect = Math.max(1, node.clientWidth) / Math.max(1, node.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(node.clientWidth, node.clientHeight);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    resize();
    reset();
    rendererActions.current = {
      reset,
      overhead() {
        controls.target.set(0, low[2], 0);
        camera.position.set(0, low[2] + span * Math.max(1.55, 1.55 / camera.aspect), span * 0.0001);
        controls.update();
      },
      screenshot() {
        renderer.render(scene, camera);
        const a = document.createElement("a");
        a.href = renderer.domElement.toDataURL("image/png");
        a.download = `ares-${current.current.props.swarmState.scenario}-${current.current.props.swarmState.timestamp}s.png`;
        a.click();
      },
    };
    const objects = new Map<string, { group: THREE.Group; signature: string }>();
    const overlays = new THREE.Group();
    scene.add(overlays);
    function marker(key: string, signature: string, build: () => THREE.Group) {
      const existing = objects.get(key);
      if (existing?.signature === signature) return existing.group;
      if (existing) { scene.remove(existing.group); dispose(existing.group); }
      const group = build();
      objects.set(key, { group, signature });
      scene.add(group);
      return group;
    }
    function update(view: typeof current.current) {
      const { swarmState: state, selectedUavId, selectedPoiId, history } = view.props;
      const shown = new Set<string>();
      const station = marker("gcs", "", () => {
        const group = new THREE.Group();
        const base = new THREE.Mesh(new THREE.CylinderGeometry(size * 1.65, size * 1.9, size * 0.30, 6),
          new THREE.MeshStandardMaterial({ color: "#9aaba4", roughness: 0.74 }));
        group.add(base);
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.09, size * 0.18, size * 2.4, 5),
          new THREE.MeshStandardMaterial({ color: "#ceece1", metalness: 0.35 }));
        mast.position.y = size * 1.2;
        group.add(mast);
        const dish = new THREE.Mesh(new THREE.SphereGeometry(size * 0.68, 20, 12, 0, Math.PI * 2, 0, 1.04),
          new THREE.MeshStandardMaterial({ color: "#c3e9d9", side: THREE.DoubleSide }));
        dish.rotation.z = -0.65;
        dish.position.y = size * 2.2;
        group.add(dish);
        const tag = label("GCS", "#8cf6bf", size);
        tag.position.y = size * 4.1;
        group.add(tag);
        return group;
      });
      shown.add("gcs");
      station.position.copy(project(state.gcs.position));

      dispose(overlays);
      overlays.clear();
      const selected = selectedUavId ? state.uavs[selectedUavId] : undefined;
      const path = selected?.path_to_gcs ?? [];
      const root = (id: string) => id === "__gcs__" || id === "GCS" ? state.gcs.id : id;
      const highlighted = new Set(path.slice(1).map((id, i) => edgeKey(root(path[i]), root(id))));
      const landmarks = new Map<string, Position>([[state.gcs.id, state.gcs.position]]);
      for (const uav of Object.values(state.uavs)) {
        landmarks.set(uav.id, uav.position);
        const key = `uav/${uav.id}`;
        shown.add(key);
        const selected = uav.id === selectedUavId;
        const color = ROLE[uav.role] ?? ROLE.IDLE;
        const connected = uav.path_to_gcs.length > 1;
        const group = marker(key, `${uav.role}/${selected}/${connected}`, () => {
          const figure = new THREE.Group();
          figure.add(quadcopter(color, uav.role === "FAILED", size * 0.67));
          const tag = label(uav.id.toUpperCase(), color, size * (selected ? 1.12 : 0.86));
          tag.position.y = size * 2.4;
          figure.add(tag);
          if (selected || !connected) {
            const ring = new THREE.Mesh(new THREE.RingGeometry(size * 1.5, size * 1.64, 36),
              new THREE.MeshBasicMaterial({ color: selected ? "#f3fbff" : "#ff7659", side: THREE.DoubleSide }));
            ring.rotation.x = -Math.PI / 2;
            figure.add(ring);
          }
          figure.userData.uav = uav.id;
          return figure;
        });
        group.position.copy(project(uav.position));
        const [vx, vy] = uav.velocity;
        if (Math.hypot(vx, vy) > 0.10) group.rotation.y = Math.atan2(-vx, vy);
        if (view.layers.waypoints && uav.role !== "FAILED") {
          const target = project(uav.target_position);
          if (target.distanceToSquared(group.position) > 1) {
            overlays.add(line([group.position, target], color, selected || uav.role === "RTB" ? 0.95 : 0.52, size * 0.60));
          }
        }
        if (view.layers.trails) {
          const samples = history.slice(-160).flatMap(frame =>
            frame.timestamp <= state.timestamp && frame.uavs[uav.id] ? [project(frame.uavs[uav.id].position)] : []);
          if (samples.length) overlays.add(line([...samples, group.position], color, selected ? 0.95 : 0.48));
        }
      }
      for (const poi of Object.values(state.pois)) {
        const key = `poi/${poi.id}`;
        shown.add(key);
        const color = poi.status === "COMPLETED" ? "#77efae" : poi.emergency ? "#ff8ca7" : "#a2cbff";
        const group = marker(key, `${color}/${poi.id === selectedPoiId}`, () => {
          const figure = new THREE.Group();
          const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(size * 0.84),
            new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.48, roughness: 0.3 }));
          figure.add(beacon);
          if (poi.id === selectedPoiId) {
            const ring = new THREE.Mesh(new THREE.RingGeometry(size * 1.35, size * 1.5, 36),
              new THREE.MeshBasicMaterial({ color: "#f3fbff", side: THREE.DoubleSide }));
            ring.rotation.x = -Math.PI / 2;
            figure.add(ring);
          }
          const tag = label(poi.id.toUpperCase() + (poi.status === "COMPLETED" ? " ✓" : ""), color, size * 0.85);
          tag.position.y = size * 1.75;
          figure.add(tag);
          figure.userData.poi = poi.id;
          return figure;
        });
        group.position.copy(project(poi.position));
        overlays.add(line([group.position, project([poi.position[0], poi.position[1], low[2]])], color, 0.63, size * 0.55));
      }
      for (const [key, entry] of objects) {
        if (shown.has(key)) continue;
        scene.remove(entry.group);
        dispose(entry.group);
        objects.delete(key);
      }
      if (view.layers.links) {
        for (const link of state.links) {
          const a = root(link.uav_a), b = root(link.uav_b);
          const posA = landmarks.get(a), posB = landmarks.get(b);
          if (!posA || !posB) continue;
          const onPath = highlighted.has(edgeKey(a, b));
          const color = !link.active ? "#ff6979" : onPath ? "#eeff9d" : link.status === "DEGRADED" ? "#ffc475" : "#82dcee";
          const edge = line([project(posA), project(posB)], color, onPath || !link.active ? 0.97 : 0.47,
            !link.active || link.status === "DEGRADED" ? size * 0.7 : 0);
          edge.userData.link = link;
          overlays.add(edge);
        }
      }
    }
    const ray = new THREE.Raycaster();
    ray.params.Line = { threshold: size * 0.60 };
    let down = new THREE.Vector2();
    const pointerDown = (event: PointerEvent) => { down = new THREE.Vector2(event.clientX, event.clientY); };
    const pointerUp = (event: PointerEvent) => {
      if (event.button !== 0 || down.distanceTo(new THREE.Vector2(event.clientX, event.clientY)) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1,
        1 - (event.clientY - rect.top) / rect.height * 2), camera);
      const callbacks = current.current.props;
      const markers = [...objects.values()].map(entry => entry.group).filter(group => group.userData.uav || group.userData.poi);
      const hit = ray.intersectObjects(markers, true)[0];
      let object: THREE.Object3D | undefined = hit?.object;
      while (object) {
        if (object.userData.uav) { callbacks.onSelectUav(object.userData.uav); return; }
        if (object.userData.poi) { callbacks.onSelectPoi(object.userData.poi); return; }
        object = object.parent ?? undefined;
      }
      const edge = ray.intersectObjects(overlays.children.filter(object => object.userData.link), false)[0];
      if (edge) callbacks.onSelectLink(edge.object.userData.link);
    };
    renderer.domElement.addEventListener("pointerdown", pointerDown);
    renderer.domElement.addEventListener("pointerup", pointerUp);
    let previous: typeof current.current | null = null;
    renderer.setAnimationLoop(() => {
      const view = current.current;
      if (previous !== view) { update(view); previous = view; }
      controls.update();
      renderer.render(scene, camera);
    });
    return () => {
      rendererActions.current = null;
      renderer.setAnimationLoop(null);
      observer.disconnect();
      controls.dispose();
      dispose(scene);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [fenceKey, session]);

  const button = "inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#102027]/90 px-2.5 py-2 text-xs text-slate-100 hover:bg-[#29424c] disabled:opacity-50";
  return (
    <div className={`relative isolate overflow-hidden rounded-xl border border-[#30464d] bg-[#15242d] ${className ?? "min-h-[560px]"}`}>
      <div ref={mount} className="absolute inset-0" />
      {unavailable && <p className="absolute inset-0 grid place-items-center bg-[#15242d] p-8 text-center text-slate-200">WebGL is unavailable. Fleet and network telemetry are available in their panels.</p>}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 bg-gradient-to-b from-[#07141c]/85 to-transparent p-4 pb-10">
        <div>
          <div className="text-[10px] font-mono font-semibold uppercase tracking-[.23em] text-teal-200">Tactical map</div>
          <div className="mt-1 text-lg font-semibold text-white">Mission airspace</div>
          <div className="mt-1 text-xs text-slate-300">Local coordinates · metres</div>
        </div>
        <div className="pointer-events-auto flex flex-wrap justify-end gap-1.5">
          <button type="button" className={button} onClick={() => rendererActions.current?.reset()} disabled={unavailable}><LocateFixed size={14} /> Fit</button>
          <button type="button" className={button} onClick={() => rendererActions.current?.overhead()} disabled={unavailable}><Layers3 size={14} /> Overhead</button>
          <button type="button" className={button} onClick={() => rendererActions.current?.screenshot()} disabled={unavailable} aria-label="Export map PNG"><Camera size={14} /></button>
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-2 bg-gradient-to-t from-[#07141c]/95 to-transparent p-4 pt-10">
        <div className="flex flex-wrap gap-1.5">
          {([["links", "RF links", Radio], ["trails", "Trails", Route], ["waypoints", "Waypoints", LocateFixed]] as const).map(([key, name, Icon]) =>
            <button type="button" key={key} className={`${button} ${layers[key] ? "text-teal-200" : "opacity-55"}`} aria-pressed={layers[key]}
              onClick={() => setLayers(prev => ({ ...prev, [key]: !prev[key] }))}><Icon size={14} />{name}</button>)}
        </div>
        <span className="rounded bg-[#0a1920]/80 px-2 py-1 text-xs text-slate-200">Illustrative terrain · drag to orbit · scroll to zoom</span>
      </div>
    </div>
  );
}
