"use client";

import React, { useRef, useEffect, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { SwarmState, LinkMetrics } from "@/types/swarm";
import { ZoomIn, ZoomOut, RotateCcw, Route, Radio, Orbit, Map as MapIcon, Maximize2, Minimize2, Navigation } from "lucide-react";

interface TacticalMapProps {
  swarmState: SwarmState;
  selectedUavId: string | null;
  onSelectUav: (id: string | null) => void;
  onSelectLink?: (link: LinkMetrics) => void;
  className?: string;
}

const ROLE_COLORS: Record<string, string> = {
  RELAY: "#f59e0b",
  SURVEYOR: "#06b6d4",
  BACKUP_RELAY: "#a855f7",
  EMERGENCY: "#ef4444",
  RTB: "#fb923c",
  FAILED: "#dc2626",
  IDLE: "#64748b",
};

// world (m) -> scene (units)
const S = 0.05, CX = 1100, CY = 1100;
const sx = (x: number) => (x - CX) * S;
const sz = (y: number) => (y - CY) * S;
const sy = (z: number) => Math.max(5.0, (z || 35) * S + 3.8);

// Clamps ray from start towards target to strictly remain inside visible terrain bounds
function clampToMapBounds(
  startX: number,
  startY: number,
  targetX: number,
  targetY: number,
  minX = 120,
  maxX = 2100,
  minY = 120,
  maxY = 2100
): [number, number] {
  if (targetX >= minX && targetX <= maxX && targetY >= minY && targetY <= maxY) {
    return [targetX, targetY];
  }
  const dx = targetX - startX;
  const dy = targetY - startY;
  let t = 1.0;

  if (dx > 0 && startX + dx * t > maxX) t = Math.min(t, (maxX - startX) / dx);
  if (dx < 0 && startX + dx * t < minX) t = Math.min(t, (minX - startX) / dx);
  if (dy > 0 && startY + dy * t > maxY) t = Math.min(t, (maxY - startY) / dy);
  if (dy < 0 && startY + dy * t < minY) t = Math.min(t, (minY - startY) / dy);

  t = Math.max(0, Math.min(1.0, t));
  return [startX + dx * t, startY + dy * t];
}

function hash2(x: number, y: number): number {
  const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return h - Math.floor(h);
}
function vnoise(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number): number {
  return vnoise(x * 0.008, y * 0.008) * 0.55 + vnoise(x * 0.025, y * 0.025) * 0.3 + vnoise(x * 0.09, y * 0.09) * 0.15;
}

function makeLabelSprite(text: string, sub: string, color: string): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 96;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(2,6,16,0.78)";
  g.beginPath(); g.roundRect(2, 6, 252, 78, 12); g.fill();
  g.strokeStyle = color; g.lineWidth = 3; g.stroke();
  g.fillStyle = "#f1f5f9"; g.font = "bold 30px monospace"; g.fillText(text, 18, 42);
  g.fillStyle = color; g.font = "22px monospace"; g.fillText(sub, 18, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(14, 5.2, 1);
  return sp;
}

export default function TacticalMap3D({
  swarmState,
  selectedUavId,
  onSelectUav,
  onSelectLink,
  className
}: TacticalMapProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef(swarmState); stateRef.current = swarmState;
  const selRef = useRef(selectedUavId); selRef.current = selectedUavId;
  const selectCb = useRef({ onSelectUav, onSelectLink }); selectCb.current = { onSelectUav, onSelectLink };
  const [showFlightPaths, setShowFlightPaths] = useState(true);
  const [showTrails, setShowTrails] = useState(true);
  const [showLinks, setShowLinks] = useState(true);
  const [autoOrbit, setAutoOrbit] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const flagsRef = useRef({ showFlightPaths: true, showTrails: true, showLinks: true, autoOrbit: false });
  flagsRef.current = { showFlightPaths, showTrails, showLinks, autoOrbit };
  const controlsRef = useRef<OrbitControls | null>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const W = mount.clientWidth || 900, H = mount.clientHeight || 600;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(W, H);
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#060a13");
    scene.fog = new THREE.Fog("#060a13", 220, 520);

    const camera = new THREE.PerspectiveCamera(52, W / H, 0.5, 2000);
    camera.position.set(95, 105, 150);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 30;
    controls.maxDistance = 420;
    controls.target.set(0, 0, 0);
    controls.autoRotateSpeed = 0.7;
    controlsRef.current = controls;

    // lights
    scene.add(new THREE.HemisphereLight(0x8fb8dd, 0x0b0f16, 0.85));
    const sun = new THREE.DirectionalLight(0xfff1d6, 1.6);
    sun.position.set(-90, 140, 60);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -120; sun.shadow.camera.right = 120;
    sun.shadow.camera.top = 120; sun.shadow.camera.bottom = -120;
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x22d3ee, 0.35);
    rim.position.set(120, 40, -100);
    scene.add(rim);

    // terrain
    const TER = 150, SEG = 110;
    const tg = new THREE.PlaneGeometry(TER, TER, SEG, SEG);
    tg.rotateX(-Math.PI / 2);
    const pos = tg.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cA = new THREE.Color("#12202e"), cB = new THREE.Color("#4a4132"), cC = new THREE.Color("#1c3038"), cR = new THREE.Color("#5a4a38");
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vz = pos.getZ(i);
      const wx = vx / S + CX, wy = vz / S + CY;
      const e = fbm(wx, wy);
      const h = (e - 0.5) * 9;
      pos.setY(i, h);
      const rub = vnoise(wx * 0.02, wy * 0.02);
      if (e > 0.62) tmp.copy(cB);
      else if (rub > 0.62) tmp.copy(cR);
      else tmp.copy(cA).lerp(cC, e);
      colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
    }
    tg.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    tg.computeVertexNormals();
    const terrain = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.05 }));
    terrain.receiveShadow = true;
    scene.add(terrain);

    // river ribbon
    const riverPts = [[-300, 2100], [400, 1750], [950, 1500], [1500, 1700], [2100, 2050], [2600, 2300]].map(([x, y]) => new THREE.Vector3(sx(x), 0.35, sz(y)));
    const river = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(riverPts), 60, 1.6, 6, false),
      new THREE.MeshStandardMaterial({ color: "#1d5f8a", roughness: 0.25, metalness: 0.4, emissive: "#0a2a3f", emissiveIntensity: 0.5 })
    );
    scene.add(river);

    // geofence walls
    const gfPts: [number, number][] = [[-400, -400], [2600, -400], [2600, 2600], [-400, 2600]];
    const gfGeo = new THREE.BufferGeometry().setFromPoints(gfPts.map(([x, y]) => new THREE.Vector3(sx(x), 0.4, sz(y))).concat([new THREE.Vector3(sx(-400), 0.4, sz(-400))]));
    scene.add(new THREE.Line(gfGeo, new THREE.LineBasicMaterial({ color: "#ef4444", transparent: true, opacity: 0.7 })));



    // GCS tower
    const gcs = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.8, 1, 12), new THREE.MeshStandardMaterial({ color: "#065f46" }));
    base.position.y = 0.5; gcs.add(base);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 7, 8), new THREE.MeshStandardMaterial({ color: "#a7f3d0" }));
    mast.position.y = 4; mast.castShadow = true; gcs.add(mast);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#34d399", emissive: "#065f46", emissiveIntensity: 0.6 }));
    dish.position.y = 7.4; gcs.add(dish);
    const radarGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 7.2, 0), new THREE.Vector3(14, 7.2, 0)]);
    const radar = new THREE.Line(radarGeo, new THREE.LineBasicMaterial({ color: "#34d399", transparent: true, opacity: 0.8 }));
    gcs.add(radar);
    const ring1 = new THREE.Mesh(new THREE.RingGeometry(8, 8.5, 48), new THREE.MeshBasicMaterial({ color: "#10b981", transparent: true, opacity: 0.35, side: THREE.DoubleSide }));
    ring1.rotation.x = -Math.PI / 2; ring1.position.y = 0.3; gcs.add(ring1);
    const ring2 = ring1.clone(); ring2.scale.setScalar(1.8); ring2.material = ring1.material.clone(); (ring2.material as THREE.Material & { opacity: number }).opacity = 0.18; gcs.add(ring2);
    scene.add(gcs);

    // interference zone
    const izone = new THREE.Mesh(new THREE.RingGeometry(14, 17.5, 64), new THREE.MeshBasicMaterial({ color: "#ef4444", transparent: true, opacity: 0.0, side: THREE.DoubleSide }));
    izone.rotation.x = -Math.PI / 2;
    izone.position.set(sx(1100), 0.4, sz(900));
    const ifill = new THREE.Mesh(new THREE.CircleGeometry(17.5, 48), new THREE.MeshBasicMaterial({ color: "#ef4444", transparent: true, opacity: 0.0, side: THREE.DoubleSide }));
    ifill.rotation.x = -Math.PI / 2; ifill.position.copy(izone.position);
    scene.add(izone, ifill);

    // dynamic maps
    const uavGroups = new Map<string, THREE.Group>();
    const rotorRefs = new Map<string, THREE.Mesh[]>();
    const labelSprites = new Map<string, THREE.Sprite>();
    const trailLines = new Map<string, THREE.Line>();
    const trailPts = new Map<string, THREE.Vector3[]>();
    const destLines = new Map<string, THREE.Line>();
    const sagLines = new Map<string, THREE.Line>();
    const waypointBeacons = new Map<string, THREE.Group>();
    const poiMeshes = new Map<string, THREE.Group>();
    const poiBuildings = new Map<string, THREE.Group>();
    const linkGroup = new THREE.Group();
    scene.add(linkGroup);
    const packetMeshes: { mesh: THREE.Mesh; a: string; b: string; off: number }[] = [];
    const smokePts: { p: THREE.Vector3; v: THREE.Vector3; life: number; max: number; mesh: THREE.Mesh }[] = [];

    const poiMat = (status: string, prio: number) =>
      new THREE.MeshStandardMaterial({
        color: status === "COMPLETED" ? "#10b981" : prio >= 0.9 ? "#ef4444" : "#3b82f6",
        emissive: status === "COMPLETED" ? "#065f46" : prio >= 0.9 ? "#7f1d1d" : "#1e3a8a",
        emissiveIntensity: 0.9, roughness: 0.3,
      });

    function getOrCreateUAV(id: string, role: string): THREE.Group {
      let g = uavGroups.get(id);
      if (g) return g;
      g = new THREE.Group();
      const col = new THREE.Color(ROLE_COLORS[role] ?? "#94a3b8");
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.35, 1.5), new THREE.MeshStandardMaterial({ color: "#0f172a", roughness: 0.5, metalness: 0.5 }));
      body.castShadow = true;
      g.add(body);
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshBasicMaterial({ color: col }));
      nose.position.set(0, 0.1, -0.8); g.add(nose);
      const armMat = new THREE.MeshStandardMaterial({ color: "#94a3b8", roughness: 0.6 });
      const rotors: THREE.Mesh[] = [];
      [[-0.8, -0.9], [0.8, -0.9], [-0.8, 0.9], [0.8, 0.9]].forEach(([ax, az]) => {
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.7, 6), armMat);
        arm.rotation.z = Math.PI / 2; arm.rotation.y = az > 0 ? 0.5 : -0.5;
        arm.position.set(ax / 2, 0.05, az / 2);
        g.add(arm);
        const disc = new THREE.Mesh(new THREE.CircleGeometry(0.55, 20), new THREE.MeshBasicMaterial({ color: "#e2e8f0", transparent: true, opacity: 0.35, side: THREE.DoubleSide }));
        disc.rotation.x = -Math.PI / 2; disc.position.set(ax, 0.22, az);
        g.add(disc); rotors.push(disc);
        const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.25, 8), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.5 }));
        motor.position.set(ax, 0.1, az); g.add(motor);
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.7, 32), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2; ring.visible = false;
      ring.name = "selring"; g.add(ring);

      // Adaptation Halo (Section 4.3): colored by gain gauge scale
      const haloMat = new THREE.MeshBasicMaterial({ color: "#22c55e", transparent: true, opacity: 0.65, side: THREE.DoubleSide });
      const halo = new THREE.Mesh(new THREE.RingGeometry(1.7, 2.1, 32), haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = -0.55;
      halo.name = "adaptationHalo";
      g.add(halo);

      rotorRefs.set(id, rotors);
      uavGroups.set(id, g);
      scene.add(g);
      return g;
    }

    const ray = new THREE.Raycaster();
    const mouseV = new THREE.Vector2();
    let downAt = 0;
    const dom = renderer.domElement;
    dom.addEventListener("pointerdown", () => { downAt = Date.now(); });
    dom.addEventListener("click", (e) => {
      if (Date.now() - downAt > 250) return; // was orbit drag
      const r = dom.getBoundingClientRect();
      mouseV.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(mouseV, camera);
      ray.params.Line = { threshold: 1.2 } as unknown as THREE.Raycaster["params"] extends never ? never : { threshold: number };
      const hits = ray.intersectObjects([...uavGroups.values()], true);
      if (hits.length) {
        let o: THREE.Object3D | null = hits[0].object;
        while (o && !uavGroups.has(o as unknown as string)) {
          // walk up to group with registered id
          let found: string | null = null;
          uavGroups.forEach((g, id) => { if (g === o || g.children.includes(o as THREE.Object3D)) found = id; });
          if (found) { selectCb.current.onSelectUav(selRef.current === found ? null : found); return; }
          o = o.parent;
        }
        // fallback: nearest group
        let best: string | null = null, bd = 1e9;
        uavGroups.forEach((g, id) => {
          const d = ray.ray.distanceToPoint(g.position);
          if (d < bd) { bd = d; best = id; }
        });
        if (best && bd < 3) { selectCb.current.onSelectUav(selRef.current === best ? null : best); return; }
      }
      // link inspect
      const lhits = ray.intersectObjects(linkGroup.children, false);
      if (lhits.length && selectCb.current.onSelectLink) {
        const idx = linkGroup.children.indexOf(lhits[0].object);
        const links = stateRef.current.links.filter(l => l.active);
        if (links[idx]) selectCb.current.onSelectLink(links[idx]);
        return;
      }
      selectCb.current.onSelectUav(null);
    });

    const clock = new THREE.Clock();
    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta());
      const t = clock.elapsedTime;
      const st = stateRef.current;
      const sel = selRef.current;
      const flags = flagsRef.current;
      controls.autoRotate = flags.autoOrbit;
      controls.update();

      // Dynamically detect coordinate scale of active telemetry:
      // Backend scenarios use compact coordinates (0..550m), while the 3D terrain
      // spans world coordinates (-400..2600m) with playable area (120..2100m).
      // We remap compact coordinates so that GCS sits at the mission launch pad,
      // and relays, drones, and disaster POIs spread edge-to-edge across the entire map!
      let maxCoord = Math.max(st.gcs.position[0], st.gcs.position[1]);
      for (const u of Object.values(st.uavs)) {
        if (u.position[0] > maxCoord) maxCoord = u.position[0];
        if (u.position[1] > maxCoord) maxCoord = u.position[1];
      }
      for (const p of Object.values(st.pois)) {
        if (p.position[0] > maxCoord) maxCoord = p.position[0];
        if (p.position[1] > maxCoord) maxCoord = p.position[1];
      }
      const isCompact = maxCoord > 0 && maxCoord <= 650;
      const rx = (x: number) => (isCompact ? 220 + x * 3.7 : x);
      const ry = (y: number) => (isCompact ? 180 + y * 4.2 : y);

      // GCS
      gcs.position.set(sx(rx(st.gcs.position[0])), 0, sz(ry(st.gcs.position[1])));
      radar.rotation.y = -t * 1.6;

      // interference visibility (scenario t>=235)
      const iz = st.timestamp >= 235 ? 1 : 0;
      (izone.material as THREE.MeshBasicMaterial).opacity += ((iz ? 0.75 : 0) - (izone.material as THREE.MeshBasicMaterial).opacity) * 0.05;
      (ifill.material as THREE.MeshBasicMaterial).opacity += ((iz ? 0.1 + Math.sin(t * 3) * 0.03 : 0) - (ifill.material as THREE.MeshBasicMaterial).opacity) * 0.05;
      izone.scale.setScalar(1 + Math.sin(t * 3) * 0.02);

      // UAVs
      Object.values(st.uavs).forEach(u => {
        const isSelected = sel === u.id;
        const g = getOrCreateUAV(u.id, u.role);
        const col = new THREE.Color(ROLE_COLORS[u.role] ?? "#94a3b8");
        g.position.set(sx(rx(u.position[0])), sy(u.position[2]), sz(ry(u.position[1])));
        if (u.role !== "FAILED" && (u.velocity[0] || u.velocity[1])) {
          g.rotation.y = Math.atan2(u.velocity[0], u.velocity[1]) + Math.PI;
        }
        if (u.role === "FAILED" && g.position.y > 0.4) g.position.y = Math.max(0.4, g.position.y - dt * 1.2);
        // tilt with motion
        const spd = Math.hypot(u.velocity[0], u.velocity[1]);
        g.rotation.x = THREE.MathUtils.lerp(g.rotation.x, Math.min(0.3, spd * 0.012), 0.1);
        // rotors
        (rotorRefs.get(u.id) ?? []).forEach((r, i) => { r.rotation.z += dt * (30 + i * 3); });
        // selection ring
        const ring = g.getObjectByName("selring") as THREE.Mesh | undefined;
        if (ring) {
          ring.visible = sel === u.id || u.role === "RELAY";
          (ring.material as THREE.MeshBasicMaterial).color.set(sel === u.id ? "#38bdf8" : col);
          ring.rotation.z = t * 0.8;
        }

        // Adaptation Halo (Section 4.3)
        const halo = g.getObjectByName("adaptationHalo") as THREE.Mesh | undefined;
        if (halo) {
          const gain = u.param_estimate?.gain;
          if (gain !== undefined) {
            let haloCol = "#22c55e"; // Green: nominal 0.9 - 1.1
            if (gain < 0.75 || gain > 1.3) haloCol = "#ef4444"; // Red: severe loss/load
            else if (gain < 0.9 || gain > 1.1) haloCol = "#f59e0b"; // Amber: moderate perturbation
            (halo.material as THREE.MeshBasicMaterial).color.set(haloCol);
            (halo.material as THREE.MeshBasicMaterial).opacity = 0.8;
            halo.visible = true;
          } else if (u.latent_z) {
            // Adapting (filling history buffer)
            (halo.material as THREE.MeshBasicMaterial).color.set("#06b6d4");
            (halo.material as THREE.MeshBasicMaterial).opacity = 0.4 + Math.sin(t * 4) * 0.2;
            halo.visible = true;
          } else {
            halo.visible = false;
          }
          halo.rotation.z = -t * 0.5;
        }

        // crash smoke
        if (u.role === "FAILED" && Math.random() < 0.25 && smokePts.length < 120) {
          const sm = new THREE.Mesh(new THREE.SphereGeometry(0.5, 6, 6), new THREE.MeshBasicMaterial({ color: Math.random() < 0.3 ? "#f97316" : "#64748b", transparent: true, opacity: 0.7 }));
          sm.position.copy(g.position);
          scene.add(sm);
          smokePts.push({ p: sm.position, v: new THREE.Vector3((Math.random() - 0.5), 1.5 + Math.random(), (Math.random() - 0.5)), life: 0, max: 2, mesh: sm });
        }
        // Actual Trajectory Ribbon (Section 4.3: Orange ribbon)
        if (flags.showTrails && u.role !== "FAILED") {
          if (!trailPts.has(u.id)) trailPts.set(u.id, []);
          const arr = trailPts.get(u.id)!;
          const last = arr[arr.length - 1];
          const cur = g.position.clone();
          if (!last || last.distanceTo(cur) > 1.2) { arr.push(cur); if (arr.length > 50) arr.shift(); }
          let line = trailLines.get(u.id);
          const actualCol = isSelected ? "#fb923c" : "#f97316";
          if (arr.length > 1) {
            const gg = new THREE.BufferGeometry().setFromPoints(arr);
            if (!line) { line = new THREE.Line(gg, new THREE.LineBasicMaterial({ color: actualCol, transparent: true, opacity: 0.75 })); trailLines.set(u.id, line); scene.add(line); }
            else { line.geometry.dispose(); line.geometry = gg; (line.material as THREE.LineBasicMaterial).color.set(actualCol); }
            line.visible = true;
          }
        } else {
          const line = trailLines.get(u.id);
          if (line) line.visible = false;
        }

        // Planned Trajectory Ribbon: Ensure ALL drones have a flight path reaching far across the map
        const curX = rx(u.position[0]);
        const curY = ry(u.position[1]);
        const curZ = u.position[2] || 40;

        const targetRaw = u.target_position || u.position;
        let tgtX = rx(targetRaw[0]);
        let tgtY = ry(targetRaw[1]);
        let tgtZ = targetRaw[2] || curZ;

        let dx = tgtX - curX;
        let dy = tgtY - curY;
        let dz = tgtZ - curZ;
        let distToTarget = Math.hypot(dx, dy, dz);

        // If target is too close to drone or near source point, project outward towards assigned POI or distant field
        if (distToTarget < 30.0) {
          const assignedPoi = u.current_task && st.pois[u.current_task] ? st.pois[u.current_task] : null;
          if (assignedPoi) {
            tgtX = rx(assignedPoi.position[0]);
            tgtY = ry(assignedPoi.position[1]);
            tgtZ = assignedPoi.position[2] || curZ;
            dx = tgtX - curX;
            dy = tgtY - curY;
            dz = tgtZ - curZ;
            distToTarget = Math.hypot(dx, dy, dz);
          }
        }

        // If still hovering or at source point (e.g. Relays, Standby or GCS perimeter),
        // fan out forward across the disaster surveillance sectors (far from GCS source point)
        if (distToTarget < 30.0) {
          const uavNum = parseInt(u.id.replace(/\D/g, ""), 10) || 0;
          const poiList = Object.values(st.pois);
          if (poiList.length > 0) {
            const targetPoi = poiList[uavNum % poiList.length];
            tgtX = rx(targetPoi.position[0]);
            tgtY = ry(targetPoi.position[1]);
            tgtZ = targetPoi.position[2] || curZ;
            dx = tgtX - curX;
            dy = tgtY - curY;
            dz = tgtZ - curZ;
            distToTarget = Math.hypot(dx, dy, dz);
          }
          if (distToTarget < 30.0) {
            const angle = 0.25 + (uavNum * 0.22);
            tgtX = curX + Math.cos(angle) * 1600;
            tgtY = curY + Math.sin(angle) * 1600;
            dx = tgtX - curX;
            dy = tgtY - curY;
            distToTarget = Math.hypot(dx, dy);
          }
        }

        const isAlive = u.role !== "FAILED";
        const plannedRibbonCol = isSelected ? "#38bdf8" : (ROLE_COLORS[u.role] ?? "#06b6d4");

        // Make ALL drone paths extend FAR away from the source point across the field
        let farX = tgtX;
        let farY = tgtY;
        if (distToTarget < 400) {
          const extDist = Math.max(900, distToTarget * 2.5);
          const dirScale = distToTarget > 0.05 ? extDist / distToTarget : 1;
          farX = curX + dx * dirScale;
          farY = curY + dy * dirScale;
        }

        const [farTargetX, farTargetY] = clampToMapBounds(
          curX,
          curY,
          farX,
          farY,
          120,
          2100,
          120,
          2100
        );
        const farTargetZ = Math.max(30, Math.min(110, tgtZ));

        if (flags.showFlightPaths && isAlive) {
          const startPt = g.position.clone();
          const endPt = new THREE.Vector3(sx(farTargetX), sy(farTargetZ) + 0.6, sz(farTargetY));
          const lineGeo = new THREE.BufferGeometry().setFromPoints([startPt, endPt]);

          let dLine = destLines.get(u.id);
          if (!dLine) {
            const lineMat = new THREE.LineDashedMaterial({
              color: plannedRibbonCol,
              dashSize: 1.8,
              gapSize: 1.0,
              transparent: true,
              opacity: isSelected ? 0.95 : 0.70,
              depthWrite: false
            });
            dLine = new THREE.Line(lineGeo, lineMat);
            dLine.computeLineDistances();
            destLines.set(u.id, dLine);
            scene.add(dLine);
          } else {
            dLine.geometry.dispose();
            dLine.geometry = lineGeo;
            dLine.computeLineDistances();
            (dLine.material as THREE.LineDashedMaterial).color.set(plannedRibbonCol);
            (dLine.material as THREE.LineDashedMaterial).opacity = isSelected ? 0.95 : 0.70;
            dLine.visible = true;
          }

          // Target Waypoint Beacon on terrain (at far extended destination)
          let beacon = waypointBeacons.get(u.id);
          if (!beacon) {
            beacon = new THREE.Group();
            const ringGeo = new THREE.RingGeometry(1.4, 1.8, 28);
            const ringMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75, side: THREE.DoubleSide });
            const ring = new THREE.Mesh(ringGeo, ringMat);
            ring.rotation.x = -Math.PI / 2;
            ring.name = "ring";
            beacon.add(ring);

            const diamondGeo = new THREE.OctahedronGeometry(0.7);
            const diamondMat = new THREE.MeshBasicMaterial({ color: col, wireframe: true, transparent: true, opacity: 0.85 });
            const diamond = new THREE.Mesh(diamondGeo, diamondMat);
            diamond.name = "diamond";
            beacon.add(diamond);

            waypointBeacons.set(u.id, beacon);
            scene.add(beacon);
          }
          beacon.position.set(sx(farTargetX), 0.35, sz(farTargetY));
          beacon.visible = true;

          const rMesh = beacon.getObjectByName("ring") as THREE.Mesh;
          if (rMesh) {
            const pulse = 1 + Math.sin(t * 3.5 + Number(u.id.replace(/\D/g, "") || 0)) * 0.25;
            rMesh.scale.set(pulse, pulse, 1);
            (rMesh.material as THREE.MeshBasicMaterial).color.set(isSelected ? "#38bdf8" : col);
          }
          const dMesh = beacon.getObjectByName("diamond") as THREE.Mesh;
          if (dMesh) {
            dMesh.rotation.y = t * 1.8;
            dMesh.position.y = sy(farTargetZ) + 0.6 + Math.sin(t * 2.5) * 0.2;
            (dMesh.material as THREE.MeshBasicMaterial).color.set(isSelected ? "#38bdf8" : col);
          }
        } else {
          const dLine = destLines.get(u.id);
          if (dLine) dLine.visible = false;
          const beacon = waypointBeacons.get(u.id);
          if (beacon) beacon.visible = false;
        }

        // Sag Marker (Section 4.3): short vertical line to target altitude
        const targetAltY = sy(farTargetZ) + 0.6;
        const currentAltY = g.position.y;
        const sag = targetAltY - currentAltY;
        const hasSag = u.role !== "FAILED" && Math.abs(sag) > 0.25;

        let sLine = sagLines.get(u.id);
        if (hasSag) {
          const sagGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(g.position.x, currentAltY, g.position.z),
            new THREE.Vector3(g.position.x, targetAltY, g.position.z)
          ]);
          const sagCol = sag > 0.8 ? "#ef4444" : "#f59e0b"; // Red if sagging > 0.8m, Amber otherwise
          if (!sLine) {
            sLine = new THREE.Line(
              sagGeo,
              new THREE.LineBasicMaterial({ color: sagCol, transparent: true, opacity: 0.9 })
            );
            sagLines.set(u.id, sLine);
            scene.add(sLine);
          } else {
            sLine.geometry.dispose();
            sLine.geometry = sagGeo;
            (sLine.material as THREE.LineBasicMaterial).color.set(sagCol);
            sLine.visible = true;
          }
        } else if (sLine) {
          sLine.visible = false;
        }

        // labels (refresh text when role changes)
        const key = `${u.id}-${u.role}`;
        let sp = labelSprites.get(u.id);
        if (!sp || (sp.userData.key !== key)) {
          if (sp) { scene.remove(sp); (sp.material as THREE.SpriteMaterial).map?.dispose(); (sp.material as THREE.SpriteMaterial).dispose(); }
          sp = makeLabelSprite(u.id.toUpperCase(), `${u.role} ${u.battery.toFixed(0)}%`, ROLE_COLORS[u.role] ?? "#94a3b8");
          sp.userData.key = key;
          labelSprites.set(u.id, sp);
          scene.add(sp);
        }
        sp.position.copy(g.position).add(new THREE.Vector3(0, 3.4, 0));
      });

      // PoIs and disaster building ruins
      Object.values(st.pois).forEach((p, idx) => {
        let grp = poiMeshes.get(p.id);
        if (!grp) {
          grp = new THREE.Group();
          const oct = new THREE.Mesh(new THREE.OctahedronGeometry(p.id.includes("EMERGENCY") ? 1.6 : 1.1), poiMat(p.status, p.priority));
          oct.castShadow = true;
          grp.add(oct);
          const beamGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -sy(p.position[2]), 0)]);
          grp.add(new THREE.Line(beamGeo, new THREE.LineBasicMaterial({ color: "#64748b", transparent: true, opacity: 0.5 })));
          poiMeshes.set(p.id, grp);
          scene.add(grp);

          // Damaged building cluster at this POI disaster location
          const bg = new THREE.Group();
          const n = 3 + (idx % 3);
          for (let k = 0; k < n; k++) {
            const ox = (hash2(idx * 7 + k, 3) - 0.5) * 8, oz = (hash2(idx * 7 + k, 9) - 0.5) * 8;
            const w = 2.2 + hash2(idx, k) * 3, d = 2.2 + hash2(k, idx) * 3, h = 1.8 + hash2(idx + k, idx - k) * 4.5;
            const dmg = Math.min(1, p.priority * 0.7 + hash2(k * 3, idx) * 0.5);
            const mat = new THREE.MeshStandardMaterial({ color: dmg > 0.55 ? "#4b3d31" : "#2b3644", roughness: 0.9 });
            const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
            m.position.set(ox, h / 2, oz);
            m.castShadow = m.receiveShadow = true;
            bg.add(m);
          }
          poiBuildings.set(p.id, bg);
          scene.add(bg);
        }
        grp.position.set(sx(rx(p.position[0])), sy(p.position[2]) + 1, sz(ry(p.position[1])));
        const b = poiBuildings.get(p.id);
        if (b) b.position.set(sx(rx(p.position[0])), 0, sz(ry(p.position[1])));

        const oct = grp.children[0] as THREE.Mesh;
        (oct.material as THREE.MeshStandardMaterial).copy(poiMat(p.status, p.priority));
        oct.rotation.y = t * (p.status === "COMPLETED" ? 0.4 : 1.4);
        oct.position.y = Math.sin(t * 2 + p.position[0]) * 0.25;
        const s = p.status === "COMPLETED" ? 0.8 : 1 + Math.sin(t * 4) * 0.12;
        oct.scale.setScalar(s);
      });

      // links rebuild (cheap: ~50 lines, rebuild each ~300ms)
      (animate as unknown as { _acc?: number })._acc = (((animate as unknown as { _acc?: number })._acc ?? 0) + dt);
      if ((animate as unknown as { _acc: number })._acc > 0.3) {
        (animate as unknown as { _acc?: number })._acc = 0;
        while (linkGroup.children.length) {
          const c = linkGroup.children.pop()!;
          (c as THREE.Line).geometry?.dispose();
          linkGroup.remove(c);
        }
        packetMeshes.forEach(p => scene.remove(p.mesh));
        packetMeshes.length = 0;
        if (flags.showLinks) {
          const posOf = (id: string): THREE.Vector3 | null => {
            if (id === st.gcs.id) return new THREE.Vector3(sx(rx(st.gcs.position[0])), sy(st.gcs.position[2]), sz(ry(st.gcs.position[1])));
            const u = st.uavs[id];
            return u ? new THREE.Vector3(sx(rx(u.position[0])), sy(u.position[2]), sz(ry(u.position[1]))) : null;
          };
          st.links.filter(l => l.active).forEach((l, i) => {
            const A = posOf(l.uav_a), B = posOf(l.uav_b);
            if (!A || !B) return;
            const mid = A.clone().add(B).multiplyScalar(0.5); mid.y += A.distanceTo(B) * 0.12;
            const curve = new THREE.QuadraticBezierCurve3(A, mid, B);
            const col = l.pdr >= 0.9 ? "#22c55e" : l.pdr >= 0.7 ? "#eab308" : "#ef4444";
            const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(20)), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.55 }));
            linkGroup.add(line);
            const nP = l.pdr > 0.9 ? 2 : 1;
            for (let k = 0; k < nP; k++) {
              const pm = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), new THREE.MeshBasicMaterial({ color: "#ffffff" }));
              scene.add(pm);
              packetMeshes.push({ mesh: pm, a: l.uav_a, b: l.uav_b, off: (i * 0.37 + k * 0.5) % 1 });
            }
          });
        }
      }
      // packets travel
      const posOf2 = (id: string): THREE.Vector3 | null => {
        if (id === st.gcs.id) return new THREE.Vector3(sx(rx(st.gcs.position[0])), sy(st.gcs.position[2]), sz(ry(st.gcs.position[1])));
        const u = st.uavs[id];
        return u ? new THREE.Vector3(sx(rx(u.position[0])), sy(u.position[2]), sz(ry(u.position[1]))) : null;
      };
      packetMeshes.forEach(p => {
        const A = posOf2(p.a), B = posOf2(p.b);
        if (!A || !B) { p.mesh.visible = false; return; }
        p.mesh.visible = flags.showLinks;
        const ph = (t * 0.35 + p.off) % 1;
        p.mesh.position.lerpVectors(A, B, ph);
        p.mesh.position.y += Math.sin(ph * Math.PI) * A.distanceTo(B) * 0.12;
      });

      // smoke lifecycle
      for (let i = smokePts.length - 1; i >= 0; i--) {
        const s = smokePts[i];
        s.life += dt;
        s.p.addScaledVector(s.v, dt);
        (s.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.7 * (1 - s.life / s.max));
        s.mesh.scale.setScalar(1 + s.life * 1.4);
        if (s.life >= s.max) { scene.remove(s.mesh); s.mesh.geometry.dispose(); (s.mesh.material as THREE.Material).dispose(); smokePts.splice(i, 1); }
      }

      renderer.render(scene, camera);
    };
    animate();

    const onResize = () => {
      const w = mount.clientWidth || 900, h = mount.clientHeight || 600;
      if (w === 0 || h === 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      destLines.forEach(l => {
        l.geometry?.dispose();
        (l.material as THREE.Material)?.dispose();
      });
      destLines.clear();
      sagLines.forEach(l => {
        l.geometry?.dispose();
        (l.material as THREE.Material)?.dispose();
      });
      sagLines.clear();
      waypointBeacons.forEach(b => {
        b.traverse(c => {
          const m = c as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
          if (m.material) (m.material as THREE.Material).dispose();
        });
      });
      waypointBeacons.clear();
      poiBuildings.forEach(b => {
        b.traverse(c => {
          const m = c as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
          if (m.material) (m.material as THREE.Material).dispose();
        });
      });
      poiBuildings.clear();
      controls.dispose();
      renderer.dispose();
      mount.removeChild(renderer.domElement);
      scene.traverse(o => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = (m as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach(x => x.dispose());
        else if (mat) mat.dispose();
      });
    };
  }, []);

  return (
    <div
      className={
        isFullscreen
          ? "fixed inset-3 z-50 bg-slate-950 rounded-2xl overflow-hidden border border-cyan-500/60 shadow-[0_0_50px_rgba(0,0,0,0.9)] flex flex-col"
          : `${className || "relative w-full h-[540px] sm:h-[600px] lg:h-full min-h-[520px] lg:min-h-[640px]"} bg-slate-950 rounded-xl overflow-hidden border border-slate-800 shadow-2xl relative flex flex-col`
      }
    >
      <div className="absolute top-3 left-4 z-10 flex items-center gap-3 bg-slate-900/85 backdrop-blur-md px-3 py-1.5 rounded-lg border border-slate-700/60 text-xs pointer-events-none">
        <span className="flex items-center gap-1.5 text-cyan-400"><span className="w-2.5 h-2.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#06b6d4]"></span>Surveyor</span>
        <span className="flex items-center gap-1.5 text-amber-400"><span className="w-2.5 h-2.5 rounded-full bg-amber-400 shadow-[0_0_8px_#f59e0b]"></span>Relay</span>
        <span className="flex items-center gap-1.5 text-purple-400"><span className="w-2.5 h-2.5 rounded-full bg-purple-400 shadow-[0_0_8px_#a855f7]"></span>Backup</span>
        <span className="flex items-center gap-1.5 text-red-400"><span className="w-2.5 h-2.5 rounded-full bg-red-500 shadow-[0_0_8px_#ef4444]"></span>Failed</span>
      </div>

      <div className="absolute top-3 right-4 z-10 flex gap-1.5">
        <div className="flex bg-slate-900/85 backdrop-blur-md p-1 rounded-lg border border-slate-700/60 text-slate-300">
          <button onClick={() => setShowFlightPaths(v => !v)} title="Toggle destination flight paths" className={`p-1.5 rounded transition ${showFlightPaths ? "text-cyan-400 bg-slate-800" : "hover:bg-slate-800"}`}><Navigation size={15} /></button>
          <button onClick={() => setShowTrails(v => !v)} title="Toggle trails" className={`p-1.5 rounded transition ${showTrails ? "text-cyan-400 bg-slate-800" : "hover:bg-slate-800"}`}><Route size={15} /></button>
          <button onClick={() => setShowLinks(v => !v)} title="Toggle links" className={`p-1.5 rounded transition ${showLinks ? "text-cyan-400 bg-slate-800" : "hover:bg-slate-800"}`}><Radio size={15} /></button>
          <button onClick={() => setAutoOrbit(v => !v)} title="Auto-orbit camera" className={`p-1.5 rounded transition ${autoOrbit ? "text-cyan-400 bg-slate-800" : "hover:bg-slate-800"}`}><Orbit size={15} /></button>
        </div>
        <div className="flex flex-col bg-slate-900/85 backdrop-blur-md p-1 rounded-lg border border-slate-700/60 text-slate-300">
          <button onClick={() => setIsFullscreen(v => !v)} title={isFullscreen ? "Exit fullscreen" : "Expand full view"} className="p-1.5 hover:bg-slate-800 rounded hover:text-cyan-400 transition">
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          <button onClick={() => { cameraPreset("iso"); }} title="3D view" className="p-1.5 hover:bg-slate-800 rounded hover:text-cyan-400 transition"><ZoomIn size={15} /></button>
          <button onClick={() => { cameraPreset("top"); }} title="Top-down view" className="p-1.5 hover:bg-slate-800 rounded hover:text-cyan-400 transition"><MapIcon size={15} /></button>
          <button onClick={() => { cameraPreset("iso"); }} title="Reset view" className="p-1.5 hover:bg-slate-800 rounded hover:text-cyan-400 transition"><RotateCcw size={15} /></button>
        </div>
      </div>

      <div ref={mountRef} className="w-full h-full flex-1 cursor-grab active:cursor-grabbing" style={{ width: "100%", height: "100%" }} />


      <div className="absolute bottom-2 left-4 z-10 text-[11px] font-mono text-slate-400 flex items-center gap-4 bg-slate-900/70 px-2.5 py-1 rounded-md border border-slate-800 pointer-events-none">
        <span>DRAG orbit · WHEEL zoom · R-DRAG pan · CLICK UAV/link</span>
        <span className="text-slate-500">t={swarmState.timestamp.toFixed(1)}s</span>
      </div>
      {selectedUavId && swarmState.uavs[selectedUavId] && (() => {
        const u = swarmState.uavs[selectedUavId];
        const tx = u.target_position?.[0] ?? u.position[0];
        const ty = u.target_position?.[1] ?? u.position[1];
        const tz = u.target_position?.[2] ?? u.position[2];
        const dist = Math.hypot(tx - u.position[0], ty - u.position[1], tz - u.position[2]);
        return (
          <div className="absolute bottom-2 right-3 z-10 text-[11px] font-mono bg-slate-900/90 px-3 py-1.5 rounded-md border border-cyan-700/60 text-cyan-300 pointer-events-none">
            {selectedUavId.toUpperCase()} · {u.role} · ALT {u.position[2].toFixed(0)}m · BAT {u.battery.toFixed(0)}% · PDR {(u.end_to_end_pdr * 100).toFixed(0)}%{dist > 4 ? ` · DEST: ${dist.toFixed(0)}m` : " · ON TARGET"}
          </div>
        );
      })()}
    </div>
  );

  function cameraPreset(which: "iso" | "top") {
    const c = controlsRef.current;
    if (!c) return;
    if (which === "top") { c.object.position.set(0, 260, 0.1); }
    else { c.object.position.set(95, 105, 150); }
    c.target.set(0, 0, 0);
  }
}

// keep tree-shaken import referenced for lint
void ZoomOut;
