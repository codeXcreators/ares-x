"use client";

import React, { useState, useEffect, useRef } from "react";
import { useInView, SplitText, Decode } from "./type";

interface StackLayer {
  title: string;
  status: string;
  statusColor: string;
  borderClr: string;
  description: string;
  zDist: number; // translateZ distance in rem
}

const LAYERS: StackLayer[] = [
  {
    title: "Autonomy core",
    status: "shared",
    statusColor: "#ece6df",
    borderClr: "#ece6df",
    description:
      "Task allocator, relay planner, recovery and the safety supervisor, written once and used by everything below.",
    zDist: 9,
  },
  {
    title: "Python simulator",
    status: "working",
    statusColor: "#fcfdbf",
    borderClr: "#fcfdbf",
    description:
      "The source of truth, every scenario result comes from here.",
    zDist: 4.5,
  },
  {
    title: "Adaptive controller",
    status: "sim only",
    statusColor: "#fb8761",
    borderClr: "#fb8761",
    description:
      "Learns the aircraft online, not yet flown on hardware or PX4.",
    zDist: 0,
  },
  {
    title: "ROS 2 nodes",
    status: "working",
    statusColor: "#fcfdbf",
    borderClr: "#fcfdbf",
    description:
      "The same autonomy code on real topics, builds clean from scratch.",
    zDist: -4.5,
  },
  {
    title: "PX4 and Gazebo",
    status: "one vehicle",
    statusColor: "#b5367a",
    borderClr: "#b5367a",
    description:
      "Real flight physics, the allocator flew one vehicle to a real point of interest, multi-vehicle is blocked by an open bug.",
    zDist: -9,
  },
];

export function IsoStackSection() {
  const [containerRef, inView] = useInView(false, 0.2);
  const [activeIdx, setActiveIdx] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [leavingIdx, setLeavingIdx] = useState<number | null>(null);

  const resumeTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    }
  }, []);

  // Autoplay loop: every ~2.8s advance active index top to bottom
  useEffect(() => {
    if (reducedMotion || !inView || isPaused) return;

    const timer = setInterval(() => {
      setActiveIdx((prev) => {
        setLeavingIdx(prev);
        // Reset leaving pulse after 300ms
        setTimeout(() => setLeavingIdx(null), 300);
        return (prev + 1) % LAYERS.length;
      });
    }, 2800);

    return () => clearInterval(timer);
  }, [reducedMotion, inView, isPaused]);

  const handleSelectRow = (idx: number) => {
    setLeavingIdx(activeIdx);
    setTimeout(() => setLeavingIdx(null), 300);
    setActiveIdx(idx);
    setIsPaused(true);

    if (resumeTimeoutRef.current) clearTimeout(resumeTimeoutRef.current);
    resumeTimeoutRef.current = setTimeout(() => {
      setIsPaused(false);
    }, 8000);
  };

  return (
    <section
      ref={containerRef}
      className="w-full max-w-[80rem] mx-auto py-[clamp(4rem,12vh,8rem)] px-[clamp(1.2rem,4vw,3.5rem)] border-t border-[rgba(236,230,223,.16)]"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <h2 className="big text-[clamp(3rem,9vw,8rem)] leading-[0.84] mb-16">
        <SplitText inView={inView} mode="chars" tighten={true}>
          One brain, four bodies.
        </SplitText>
      </h2>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        {/* Left Column: Interactive 5-Row List */}
        <div className="lg:col-span-6 flex flex-col order-2 lg:order-1 border-t border-[rgba(236,230,223,.16)]">
          {LAYERS.map((layer, idx) => {
            const isActive = idx === activeIdx;

            return (
              <button
                key={layer.title}
                onClick={() => handleSelectRow(idx)}
                aria-expanded={isActive}
                className="group relative text-left py-5 border-b border-[rgba(236,230,223,.16)] cursor-pointer focus-visible:outline-none"
              >
                <div className="flex justify-between items-baseline">
                  <h3
                    className={`big text-2xl sm:text-3xl uppercase transition-colors duration-200 ${
                      isActive ? "text-[#ece6df]" : "text-[#8d8892] group-hover:text-[#ece6df]"
                    }`}
                  >
                    {layer.title}
                  </h3>
                  <div
                    className="text-xs uppercase font-mono font-semibold"
                    style={{ color: layer.statusColor }}
                  >
                    <Decode text={layer.status} trigger={isActive ? activeIdx : false} />
                  </div>
                </div>

                {/* Description expands on active */}
                <div
                  className={`overflow-hidden transition-all duration-300 ${
                    isActive ? "max-h-24 mt-2.5 opacity-100" : "max-h-0 opacity-0"
                  }`}
                >
                  <p className="text-sm text-[#8d8892] leading-relaxed max-w-lg">
                    {layer.description}
                  </p>
                </div>

                {/* Progress bar filling over 2.8s under active row */}
                {isActive && !reducedMotion && !isPaused && (
                  <div className="absolute bottom-[-1px] left-0 w-full h-[2px] overflow-hidden">
                    <div
                      className="h-full w-full origin-left"
                      style={{
                        backgroundColor: layer.borderClr,
                        animation: "progressFill 2.8s linear infinite",
                      }}
                    />
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Right Column: 3D Isometric Slabs Stack */}
        <div
          className="lg:col-span-6 flex items-center justify-center order-1 lg:order-2 h-[380px] sm:h-[460px] overflow-hidden"
          aria-hidden="true"
        >
          <div
            className="relative"
            style={{
              perspective: "1400px",
              perspectiveOrigin: "50% 50%",
            }}
          >
            <div
              className="relative w-[15rem] sm:w-[17rem] h-[9rem] sm:h-[10rem] transition-transform duration-700"
              style={{
                transform: "rotateX(58deg) rotateZ(-38deg)",
                transformStyle: "preserve-3d",
              }}
            >
              {LAYERS.map((layer, idx) => {
                const isActive = idx === activeIdx;
                const isLeaving = idx === leavingIdx;

                // Lift active slab +3.4rem on translateZ and fill solid
                const currentZ = layer.zDist + (isActive ? 3.4 : 0);

                return (
                  <div
                    key={layer.title}
                    className="absolute inset-0 rounded-none pointer-events-none transition-all duration-[400ms]"
                    style={{
                      transform: `translateZ(${currentZ}rem)`,
                      border: `2px solid ${layer.borderClr}`,
                      backgroundColor: isActive
                        ? layer.borderClr
                        : isLeaving
                        ? "rgba(252, 253, 191, 0.25)"
                        : "rgba(9, 9, 13, 0.88)",
                      boxShadow: isActive
                        ? `0 0 24px ${layer.borderClr}44`
                        : "0 10px 30px rgba(0,0,0,0.6)",
                      transitionTimingFunction: "cubic-bezier(0.2, 0.7, 0.2, 1)",
                    }}
                  >
                    <div className="p-3 font-mono text-[11px] uppercase tracking-wider flex justify-between">
                      <span className={isActive ? "text-[#09090d] font-bold" : "text-[#8d8892]"}>
                        0{idx + 1} // {layer.title}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

