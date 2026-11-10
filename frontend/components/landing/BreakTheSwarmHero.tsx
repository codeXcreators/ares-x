"use client";

import React, { useRef, useMemo, useEffect, useState } from "react";
import * as THREE from "three";
import { swarmStore, useSwarmStore } from "./store/swarmStore";
import { Odometer, Decode } from "./type";

interface NodeDef {
  t: "g" | "r" | "s" | "b";
  home: THREE.Vector3;
  pos: THREE.Vector3;
  mesh: THREE.Mesh;
  alive: boolean;
  target: THREE.Vector3 | null;
  seed: number;
}

const R = 4.3;
const stops: [number, [number, number, number]][] = [
  [0, [0.23, 0.06, 0.44]],
  [0.35, [0.71, 0.21, 0.48]],
  [0.7, [0.98, 0.53, 0.38]],
  [1, [0.99, 0.99, 0.75]],
];

function heat(q: number, out: [number, number, number]) {
  const clamped = Math.max(0, Math.min(1, q));
  for (let i = 0; i < 3; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (clamped <= b[0]) {
      const t = (clamped - a[0]) / (b[0] - a[0]);
      out[0] = a[1][0] + (b[1][0] - a[1][0]) * t;
      out[1] = a[1][1] + (b[1][1] - a[1][1]) * t;
      out[2] = a[1][2] + (b[1][2] - a[1][2]) * t;
      return;
    }
  }
  out[0] = 0.99;
  out[1] = 0.99;
  out[2] = 0.75;
}

function V(x: number, y: number, z: number) {
  return new THREE.Vector3(x, y, z);
}

const defs: [string, number, number, number][] = [
  ["g", -8, 0, 0.2],
  ["r", -4.6, 0.8, 0.8],
  ["r", -1.6, 1.3, -0.5],
  ["r", 1.4, 0.7, 0.6],
  ["r", 4.0, 0.5, -0.4],
  ["s", 6.4, 1.2, -2.2],
  ["s", 8.4, 0.3, 1.8],
  ["s", 7.2, 2.0, -0.2],
  ["s", 9.0, -0.6, -1.2],
  ["s", 5.8, -0.9, 2.6],
  ["b", -2.2, -2.6, 2.0],
  ["b", 0.8, -2.8, -2.5],
  ["b", 3.0, -2.6, 1.8],
];

export default function BreakTheSwarmHero() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const headlineRef = useRef<HTMLHeadingElement>(null);

  // Read swarm state reactively from tiny store
  const isBroken = useSwarmStore((s) => s.broken);
  const surveyorsLinked = useSwarmStore((s) => s.surveyorsLinked);
  const totalSurveyors = useSwarmStore((s) => s.totalSurveyors);
  const relaysFlying = useSwarmStore((s) => s.relaysFlying);
  const totalRelays = useSwarmStore((s) => s.totalRelays);
  const backupsAvailable = useSwarmStore((s) => s.backupsAvailable);
  const totalBackups = useSwarmStore((s) => s.totalBackups);
  const lastRepairTime = useSwarmStore((s) => s.lastRepairTime);
  const repairJustCompleted = useSwarmStore((s) => s.repairJustCompleted);

  const [hintOff, setHintOff] = useState(false);
  const resetFnRef = useRef<() => void>(() => {});

  // Dynamic Headline Tearing & Snapping State
  const [headlineTear, setHeadlineTear] = useState(false);
  const [headlineHealedFlash, setHeadlineHealedFlash] = useState(false);

  useEffect(() => {
    if (isBroken) {
      setHeadlineTear(true);
      setHeadlineHealedFlash(false);
    } else if (headlineTear) {
      // Repaired! Quick snap overshoot & flash cream
      setHeadlineTear(false);
      setHeadlineHealedFlash(true);
      const timer = setTimeout(() => {
        setHeadlineHealedFlash(false);
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [isBroken, headlineTear]);

  // Desktop Pointer Weight tracking for headline (wght 560 to 900 within ~140px)
  useEffect(() => {
    const headingEl = headlineRef.current;
    if (!headingEl) return;
    const rm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isTouch = window.matchMedia("(pointer: coarse)").matches;
    if (rm || isTouch) return;

    let rafId: number;
    let mouseX = -1000;
    let mouseY = -1000;

    const onPointerMove = (e: MouseEvent) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
    };

    const updateWeights = () => {
      rafId = requestAnimationFrame(updateWeights);
      const charSpans = headingEl.querySelectorAll<HTMLSpanElement>(".hero-char");
      charSpans.forEach((span) => {
        const rect = span.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dist = Math.hypot(mouseX - cx, mouseY - cy);
        // within ~140px, wght scales up to 900, falls back to 560
        const radius = 140;
        let wght = 560;
        if (dist < radius) {
          const factor = 1 - dist / radius;
          wght = Math.round(560 + factor * 340);
        }
        span.style.fontVariationSettings = `'wght' ${wght}`;
      });
    };

    window.addEventListener("pointermove", onPointerMove);
    rafId = requestAnimationFrame(updateWeights);

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      cancelAnimationFrame(rafId);
    };
  }, []);

  // Three.js Scene Setup (Lower ~60% shift via lookAt & camera offset)
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;

    const ren = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
    ren.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    const rm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Nodes
    const nodes: NodeDef[] = defs.map((d, i) => {
      const geo =
        d[0] === "g"
          ? new THREE.BoxGeometry(0.7, 0.4, 0.7)
          : d[0] === "b"
          ? new THREE.OctahedronGeometry(0.34)
          : new THREE.SphereGeometry(d[0] === "r" ? 0.26 : 0.17, 18, 14);

      const mat =
        d[0] === "b"
          ? new THREE.MeshBasicMaterial({ color: 0xece6df, wireframe: true })
          : new THREE.MeshBasicMaterial({ color: d[0] === "r" ? 0xfb8761 : 0xfcfdbf });

      const m = new THREE.Mesh(geo, mat);
      scene.add(m);
      const home = V(d[1], d[2], d[3]);
      m.position.copy(home);
      return {
        t: d[0] as "g" | "r" | "s" | "b",
        home,
        pos: m.position,
        mesh: m,
        alive: true,
        target: null,
        seed: i * 1.7,
      };
    });

    // Edges LineSegments
    const maxE = (nodes.length * (nodes.length - 1)) / 2;
    const eg = new THREE.BufferGeometry();
    const ep = new Float32Array(maxE * 6);
    const ec = new Float32Array(maxE * 6);
    eg.setAttribute("position", new THREE.BufferAttribute(ep, 3));
    eg.setAttribute("color", new THREE.BufferAttribute(ec, 3));
    const el = new THREE.LineSegments(
      eg,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 })
    );
    el.frustumCulled = false;
    scene.add(el);

    // Wrecks
    const wreck = new THREE.Group();
    scene.add(wreck);
    const wm = new THREE.LineBasicMaterial({ color: 0xfb8761, transparent: true, opacity: 0.7 });

    function addWreck(p: THREE.Vector3) {
      const g = new THREE.BufferGeometry().setFromPoints([
        V(-0.3, 0, -0.3),
        V(0.3, 0, 0.3),
        V(-0.3, 0, 0.3),
        V(0.3, 0, -0.3),
      ]);
      const l = new THREE.LineSegments(g, wm);
      l.position.set(p.x, -3.1, p.z);
      wreck.add(l);
      const s = new THREE.Mesh(
        new THREE.SphereGeometry(0.06),
        new THREE.MeshBasicMaterial({ color: 0xfb8761 })
      );
      s.position.set(p.x, p.y, p.z);
      wreck.add(s);
    }

    // Floor grid
    const gm = new THREE.LineBasicMaterial({ color: 0xece6df, transparent: true, opacity: 0.07 });
    for (let i = -12; i <= 12; i += 2) {
      scene.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([V(i, -3.1, -7), V(i, -3.1, 7)]),
          gm
        )
      );
      if (Math.abs(i) <= 6) {
        scene.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([V(-12, -3.1, i), V(12, -3.1, i)]),
            gm
          )
        );
      }
    }

    let T = 0;
    let mx = 0;
    let my = 0;
    let clicked = false;
    let lastAct = 0;
    let broken = false;
    let breakT = 0;
    let lastRep: number | null = null;
    const tmp: [number, number, number] = [0, 0, 0];

    function isNodeActiveInNetwork(n: NodeDef): boolean {
      if (!n.alive) return false;
      if (n.t === "b") {
        // Backups on standby or still taking off from the floor do NOT establish RF links
        if (!n.target) return false;
        // Backup only activates its RF transceiver once it has arrived near its designated post
        return n.pos.distanceTo(n.target) < 0.75;
      }
      return true;
    }

    function graph() {
      const adj: number[][] = nodes.map(() => []);
      const edges: [number, number, number][] = [];

      for (let i = 0; i < nodes.length; i++) {
        if (!isNodeActiveInNetwork(nodes[i])) continue;

        for (let j = i + 1; j < nodes.length; j++) {
          if (!isNodeActiveInNetwork(nodes[j])) continue;

          const d = nodes[i].pos.distanceTo(nodes[j].pos);
          if (d < R) {
            adj[i].push(j);
            adj[j].push(i);
            edges.push([i, j, 1 - (d / R) * (d / R)]);
          }
        }
      }

      const comp: number[] = nodes.map(() => -1);
      let c = 0;
      nodes.forEach((n, s) => {
        if (!isNodeActiveInNetwork(n) || comp[s] >= 0) return;
        const q = [s];
        comp[s] = c;
        while (q.length > 0) {
          const u = q.pop()!;
          adj[u].forEach((v) => {
            if (comp[v] < 0) {
              comp[v] = c;
              q.push(v);
            }
          });
        }
        c++;
      });

      return { edges, comp };
    }

    function plan(gr: { comp: number[] }) {
      // 1. Direct replacement for any dead aircraft (relays, surveyors, or fallen deployed backups)
      const deadNodes = nodes.filter(
        (n) => (n.t === "r" || n.t === "s" || (n.t === "b" && n.target)) && !n.alive
      );
      deadNodes.forEach((dead) => {
        const dest = dead.t === "b" && dead.target ? dead.target : dead.home;
        const covered = nodes.some(
          (m) =>
            m.t === "b" &&
            m.alive &&
            m.target &&
            m.target.distanceTo(dest) < 0.3
        );
        if (!covered) {
          let pick: NodeDef | null = null;
          let pd = 1e9;
          nodes.forEach((m) => {
            if (m.t !== "b" || !m.alive || m.target) return;
            const d = m.pos.distanceTo(dest);
            if (d < pd) {
              pd = d;
              pick = m;
            }
          });
          if (pick) {
            (pick as NodeDef).target = dest.clone();
          }
        }
      });

      // 2. Component bridge planning for any cut-off surveyor clusters
      const flying = nodes.some(
        (n) => n.t === "b" && n.alive && n.target && n.pos.distanceTo(n.target) > 0.3
      );
      if (flying) return;

      const gc = gr.comp[0];
      const seen: Record<number, number> = {};

      nodes.forEach((n, i) => {
        if (!n.alive || n.t !== "s") return;
        const c = gr.comp[i];
        if (c < 0 || c === gc || seen[c]) return;
        seen[c] = 1;

        let best: { a: NodeDef; b: NodeDef; d: number } | null = null;
        nodes.forEach((a, ia) => {
          if (!isNodeActiveInNetwork(a) || gr.comp[ia] !== gc) return;
          nodes.forEach((b, ib) => {
            if (!isNodeActiveInNetwork(b) || gr.comp[ib] !== c) return;
            const d = a.pos.distanceTo(b.pos);
            if (!best || d < best.d) best = { a, b, d };
          });
        });

        if (!best) return;
        const k = Math.max(1, Math.ceil((best as { a: NodeDef; b: NodeDef; d: number }).d / (R * 0.8)) - 1);
        for (let s = 1; s <= k; s++) {
          const tg = (best as { a: NodeDef; b: NodeDef; d: number }).a.pos.clone().lerp(
            (best as { a: NodeDef; b: NodeDef; d: number }).b.pos,
            s / (k + 1)
          );
          let pick: NodeDef | null = null;
          let pd = 1e9;
          nodes.forEach((m) => {
            if (m.t !== "b" || !m.alive || m.target) return;
            const d = m.pos.distanceTo(tg);
            if (d < pd) {
              pd = d;
              pick = m;
            }
          });
          if (pick) (pick as NodeDef).target = tg;
        }
      });
    }

    function stats(gr: { comp: number[] }) {
      const gc = gr.comp[0];
      let sv = 0;
      let sl = 0;
      let rl = 0;
      let bk = 0;
      let rt = 0;
      let bt = 0;

      nodes.forEach((n, i) => {
        if (n.t === "s") {
          sv++;
          if (n.alive && gr.comp[i] === gc && gr.comp[i] >= 0) sl++;
        }
        if (n.t === "r") {
          rt++;
          if (n.alive) rl++;
        }
        if (n.t === "b") {
          bt++;
          if (n.alive && !n.target) bk++;
        }
      });
      const alive = nodes.filter((n) => n.t === "s" && n.alive).length;
      return { sl, alive, sv, rl, rt, bk, bt };
    }

    function kill(n: NodeDef) {
      if (!n.alive || n.t === "g") return;
      n.alive = false;
      n.mesh.visible = false;
      addWreck(n.pos);
      setHintOff(true);
      lastAct = T;
    }

    function reset() {
      nodes.forEach((n) => {
        n.alive = true;
        n.target = null;
        n.mesh.visible = true;
        n.pos.copy(n.home);
      });
      while (wreck.children.length > 0) {
        wreck.remove(wreck.children[0]);
      }
      broken = false;
      lastRep = null;
      setHintOff(false);
      clicked = false;
      lastAct = T;

      swarmStore.setState({
        broken: false,
        surveyorsLinked: 5,
        totalSurveyors: 5,
        relaysFlying: 4,
        totalRelays: 4,
        backupsAvailable: 3,
        totalBackups: 3,
        lastRepairTime: null,
        repairJustCompleted: false,
      });
    }

    resetFnRef.current = reset;

    const onPointerDown = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      let best: NodeDef | null = null;
      let bd = 48;

      nodes.forEach((n) => {
        if (!n.alive || n.t === "g") return;
        // Standby backups parked on the floor cannot be killed
        if (n.t === "b" && !n.target) return;

        const p = n.pos.clone().project(cam);
        const sx = ((p.x + 1) / 2) * r.width;
        const sy = ((1 - p.y) / 2) * r.height;
        const d = Math.hypot(sx - px, sy - py);
        if (d < bd) {
          bd = d;
          best = n;
        }
      });

      if (best) {
        clicked = true;
        kill(best);
      }
    };

    const onPointerMove = (e: MouseEvent) => {
      mx = e.clientX / window.innerWidth - 0.5;
      my = e.clientY / window.innerHeight - 0.5;
    };

    cv.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);

    function size() {
      if (!cv) return;
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      ren.setSize(w, h, false);
      cam.aspect = w / h;
      cam.fov = w < h ? 62 : 34;
      cam.updateProjectionMatrix();
    }
    window.addEventListener("resize", size);
    size();

    let visible = true;
    const observer = new IntersectionObserver((entries) => {
      visible = entries[0].isIntersecting;
    });
    if (heroRef.current) observer.observe(heroRef.current);

    let animId: number;

    function frame() {
      animId = requestAnimationFrame(frame);
      if (!visible) return;

      const dt = 0.016;
      T += rm ? 0 : dt;

      // Idle demo: auto-kill relay every so often
      if (!clicked && !rm && T - lastAct > 4) {
        const rs = nodes.filter((n) => n.t === "r" && n.alive);
        if (rs.length > 2) {
          kill(rs[Math.floor((T * 7) % rs.length)]);
          lastAct = T + 3;
        } else {
          reset();
          lastAct = T;
        }
      }

      nodes.forEach((n) => {
        if (!n.alive) return;
        if (n.target) {
          n.pos.lerp(n.target, 0.03);
          if (n.pos.distanceTo(n.target) < 0.15) {
            n.pos.x += Math.sin(T * 0.8 + n.seed) * 0.003;
            n.pos.y += Math.cos(T * 1.1 + n.seed) * 0.003;
            n.pos.z += Math.sin(T * 0.6 + n.seed) * 0.003;
          }
        } else if (n.t !== "g") {
          const h = n.home;
          const driftScale = n.t === "b" ? 0.04 : 0.12;
          n.pos.x += (h.x + Math.sin(T * 0.8 + n.seed) * driftScale - n.pos.x) * 0.05;
          n.pos.y += (h.y + Math.cos(T * 1.1 + n.seed) * (driftScale * 0.8) - n.pos.y) * 0.05;
          n.pos.z += (h.z + Math.sin(T * 0.6 + n.seed) * driftScale - n.pos.z) * 0.05;
        }
        if (n.t === "b") {
          n.mesh.rotation.y = n.target ? T * 1.6 : T * 0.6;
        }
      });

      const gr = graph();
      plan(gr);

      let k = 0;
      gr.edges.forEach((e) => {
        const a = nodes[e[0]].pos;
        const b = nodes[e[1]].pos;
        heat(e[2], tmp);
        ep[k * 6] = a.x;
        ep[k * 6 + 1] = a.y;
        ep[k * 6 + 2] = a.z;
        ep[k * 6 + 3] = b.x;
        ep[k * 6 + 4] = b.y;
        ep[k * 6 + 5] = b.z;
        ec[k * 6] = tmp[0];
        ec[k * 6 + 1] = tmp[1];
        ec[k * 6 + 2] = tmp[2];
        ec[k * 6 + 3] = tmp[0];
        ec[k * 6 + 4] = tmp[1];
        ec[k * 6 + 5] = tmp[2];
        k++;
      });

      eg.setDrawRange(0, k * 2);
      eg.attributes.position.needsUpdate = true;
      eg.attributes.color.needsUpdate = true;

      const st = stats(gr);
      const ok = st.sl === st.alive;

      let justRep = false;
      if (!ok && !broken) {
        broken = true;
        breakT = T;
      }
      if (ok && broken) {
        broken = false;
        lastRep = T - breakT;
        justRep = true;
      }

      swarmStore.setState({
        broken: !ok,
        surveyorsLinked: st.sl,
        totalSurveyors: st.alive,
        relaysFlying: st.rl,
        totalRelays: st.rt,
        backupsAvailable: st.bk,
        totalBackups: st.bt,
        lastRepairTime: lastRep,
        repairJustCompleted: justRep,
      });

      // Shift camera so swarm sits in the lower ~60% of viewport
      const ang = Math.sin(T * 0.12) * 0.25 + mx * 0.5;
      cam.position.set(Math.sin(ang) * 5 - 0.5, 4.8 - my * 1.2, 14.5);
      // lookAt slightly above center downwards so swarm sits in lower 60%
      cam.lookAt(0.2, 1.2, 0);

      ren.render(scene, cam);
    }

    frame();

    return () => {
      cancelAnimationFrame(animId);
      observer.disconnect();
      window.removeEventListener("resize", size);
      cv.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      ren.dispose();
    };
  }, []);

  // Split lines for headline
  const line1 = "LOSE A RELAY.";
  const line2 = "KEEP THE LINK.";

  return (
    <header className="hero relative h-[100vh] h-[100svh] min-h-[560px] overflow-hidden" ref={heroRef} id="hero">
      {/* Ghost Background Logo with fill pulse on repair */}
      <div
        className={`ghost big absolute left-[-0.02em] bottom-[-0.14em] text-[min(46vw,66vh)] select-none pointer-events-none whitespace-nowrap z-0 transition-colors duration-300 ${
          repairJustCompleted ? "text-[#fcfdbf]/[0.07]" : "text-transparent"
        }`}
        style={{ WebkitTextStroke: "1.5px rgba(236,230,223,.2)" }}
        aria-hidden="true"
      >
        ARES-X
      </div>

      {/* R3F WebGL Canvas */}
      <canvas
        ref={canvasRef}
        id="c"
        aria-label="Interactive 3D swarm. Click an aircraft to take it down and watch the network repair itself."
        className="absolute inset-0 w-full h-full block cursor-crosshair touch-manipulation z-0"
      />

      {/* NEW HERO HEADLINE */}
      <div className="absolute left-[clamp(1.2rem,4vw,3.5rem)] top-[clamp(1.4rem,5vh,3rem)] z-10 pointer-events-none max-w-[85vw]">
        <h1
          ref={headlineRef}
          aria-label="Lose a relay. Keep the link."
          className="big text-[clamp(3.6rem,9vw,9.5rem)] leading-[0.86] tracking-[-0.01em] text-[#ece6df] uppercase font-[family-name:var(--font-big-shoulders)]"
        >
          {/* Line 1: LOSE A RELAY. (words stay intact) */}
          <div className="overflow-hidden block">
            {line1.split(" ").map((word, wIdx, arr) => {
              const prevCharsCount = arr.slice(0, wIdx).join(" ").length + (wIdx > 0 ? 1 : 0);
              const wordChars = Array.from(word);
              return (
                <span key={wIdx} className="inline-block whitespace-nowrap mr-[0.24em] last:mr-0">
                  {wordChars.map((char, cIdx) => {
                    const globalIdx = prevCharsCount + cIdx;
                    return (
                      <span
                        key={cIdx}
                        className="hero-char inline-block align-top transition-transform duration-[900ms]"
                        style={{
                          transitionTimingFunction: "cubic-bezier(0.2, 0.7, 0.2, 1)",
                          transitionDelay: `${globalIdx * 22}ms`,
                        }}
                      >
                        {char}
                      </span>
                    );
                  })}
                </span>
              );
            })}
          </div>

          {/* Line 2: KEEP THE LINK. with Tearing/Snapping & Color Transition (words stay intact) */}
          <div
            className={`overflow-visible block transition-colors duration-200 ${
              headlineTear
                ? "text-[#b5367a]"
                : headlineHealedFlash
                ? "text-[#fcfdbf]"
                : "text-[#ece6df]"
            }`}
          >
            {line2.split(" ").map((word, wIdx, arr) => {
              const prevCharsCount = arr.slice(0, wIdx).join(" ").length + (wIdx > 0 ? 1 : 0);
              const wordChars = Array.from(word);
              return (
                <span key={wIdx} className="inline-block whitespace-nowrap mr-[0.24em] last:mr-0">
                  {wordChars.map((char, cIdx) => {
                    const i = prevCharsCount + cIdx;
                    const rot = headlineTear ? (i % 2 === 0 ? 2.5 : -2.5) : 0;
                    const transY = headlineTear ? (i % 3 === 0 ? -0.06 : 0.05) : 0;

                    return (
                      <span
                        key={cIdx}
                        className="hero-char inline-block align-top"
                        style={{
                          transform: `translateY(${transY}em) rotate(${rot}deg)`,
                          transition: headlineTear
                            ? "transform 0.15s ease-out, color 0.2s"
                            : "transform 0.25s cubic-bezier(0.2, 0.7, 0.2, 1), color 0.3s",
                        }}
                      >
                        {char}
                      </span>
                    );
                  })}
                </span>
              );
            })}
          </div>
        </h1>

        <p className="hidden md:block mt-[0.9rem] text-[#8d8892] text-[1rem] max-w-[26rem] font-normal leading-relaxed">
          A drone swarm that repairs its own radio link. ARES-X surveys disaster zones beyond line of sight.
        </p>
      </div>

      {/* Legend */}
      <div className="legend hidden md:flex absolute right-[clamp(1.2rem,4vw,3.5rem)] top-[clamp(1.4rem,5vh,3rem)] items-center gap-[0.7rem] text-[#8d8892] text-[0.85rem] z-10">
        weak
        <i
          className="block w-[7rem] h-[6px]"
          style={{
            background: "linear-gradient(90deg,#3b0f70,#b5367a,#fb8761,#fcfdbf)",
          }}
        />
        strong link
      </div>

      {/* Hint Chip */}
      <div
        className={`hint absolute left-[clamp(1.2rem,4vw,3.5rem)] bottom-[clamp(1.4rem,5vh,3rem)] md:bottom-[clamp(1.4rem,5vh,3rem)] max-md:top-[12rem] max-md:bottom-auto font-medium px-[0.8rem] py-[0.5rem] bg-[#ece6df] text-[#09090d] text-[0.95rem] transition-opacity duration-400 pointer-events-none z-10 ${
          hintOff ? "opacity-0" : "opacity-100"
        }`}
        id="hint"
      >
        Click any aircraft to take it down
      </div>

      {/* HUD Panel with Odometer & Decode */}
      <div
        className="hud absolute right-[clamp(1.2rem,4vw,3.5rem)] bottom-[clamp(1.4rem,5vh,3rem)] w-[min(19rem,calc(100vw-2.4rem))] bg-[rgba(9,9,13,.72)] backdrop-blur-[6px] border border-[rgba(236,230,223,.16)] p-[1.1rem_1.2rem] z-10"
        aria-live="polite"
      >
        <div
          className={`link big text-[3.4rem] leading-none mb-[0.4rem] transition-colors duration-200 ${
            isBroken ? "text-[#b5367a]" : "text-[#fcfdbf]"
          }`}
          id="lk"
        >
          <Odometer value={`${surveyorsLinked}`} />
          <span>/</span>
          <Odometer value={`${totalSurveyors}`} />
        </div>
        <div className="row flex justify-between items-baseline py-[0.32rem]">
          <span className="text-[#8d8892] text-[0.92rem]">Surveyors linked to ground</span>
          <b className="font-semibold text-[#ece6df] font-mono" id="sv">
            {surveyorsLinked} of {totalSurveyors}
          </b>
        </div>
        <div className="row flex justify-between items-baseline py-[0.32rem]">
          <span className="text-[#8d8892] text-[0.92rem]">Relays flying</span>
          <b className="font-semibold text-[#ece6df] font-mono" id="rl">
            {relaysFlying} of {totalRelays}
          </b>
        </div>
        <div className="row flex justify-between items-baseline py-[0.32rem]">
          <span className="text-[#8d8892] text-[0.92rem]">Backups on standby</span>
          <b className="font-semibold text-[#ece6df] font-mono" id="bk">
            {backupsAvailable} of {totalBackups}
          </b>
        </div>
        <div className="row flex justify-between items-baseline py-[0.32rem]">
          <span className="text-[#8d8892] text-[0.92rem]">Last repair took</span>
          <b className="font-semibold text-[#ece6df] font-mono" id="rt">
            {lastRepairTime !== null ? (
              <Decode text={`${lastRepairTime.toFixed(1)} s`} trigger={lastRepairTime} />
            ) : (
              "none yet"
            )}
          </b>
        </div>
        <button
          id="rs"
          onClick={() => resetFnRef.current()}
          className="mt-[0.8rem] w-full bg-transparent border border-[#ece6df] text-[#ece6df] font-medium text-[0.95rem] p-[0.65rem] cursor-pointer transition-colors duration-200 hover:bg-[#ece6df] hover:text-[#09090d]"
        >
          Restore the swarm
        </button>
      </div>
    </header>
  );
}
