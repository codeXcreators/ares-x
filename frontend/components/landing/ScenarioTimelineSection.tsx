"use client";

import React, { useState } from "react";
import { useInView, SplitText, Odometer } from "./type";

interface TimelineMarker {
  time: number;
  label: string;
  shock: string;
  description: string;
}

const MARKERS: TimelineMarker[] = [
  {
    time: 180,
    label: "180 s",
    shock: "A relay is killed.",
    description:
      "The chain to the ground station is cut; the test is whether the swarm finds the gap and closes it with a backup, without being told which aircraft died.",
  },
  {
    time: 300,
    label: "300 s",
    shock: "A link drops 45% of its packets.",
    description:
      "Nothing is out of range but a link has turned bad; routing has to notice quality, not just distance.",
  },
  {
    time: 400,
    label: "400 s",
    shock: "A priority 1.0 target appears.",
    description:
      "The mission changes mid-flight; surveyors must be reassigned without the link home collapsing.",
  },
  {
    time: 450,
    label: "450 s",
    shock: "An aircraft is recalled.",
    description:
      "Its role has to be picked up by the aircraft that remain.",
  },
];

export function ScenarioTimelineSection() {
  const [containerRef, inView] = useInView(true, 0.25);
  const [activeIdx, setActiveIdx] = useState(0);

  const active = MARKERS[activeIdx];

  return (
    <section
      ref={containerRef}
      className="w-full max-w-[80rem] mx-auto py-[clamp(4rem,12vh,8rem)] px-[clamp(1.2rem,4vw,3.5rem)] border-t border-[rgba(236,230,223,.16)]"
    >
      {/* Top Header: Giant 600s + Statement */}
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,4.5fr)_minmax(0,7.5fr)] gap-8 items-baseline mb-16">
        <div className="flex items-baseline">
          <span className="big text-[clamp(4.5rem,14vw,11rem)] text-[#fcfdbf] leading-none">
            <Odometer value="600" inView={inView} />
          </span>
          <span className="big text-[clamp(2.5rem,7vw,5.5rem)] text-[#fb8761] leading-none ml-1">
            s
          </span>
        </div>
        <div>
          <p className="text-base sm:text-lg text-[#ece6df] font-normal leading-relaxed max-w-xl">
            <SplitText inView={inView} mode="words">
              The baseline mission has eight aircraft, six points of interest and four injected shocks. None of them are known to the planner in advance. Pick one.
            </SplitText>
          </p>
        </div>
      </div>

      {/* Horizontal Timeline Track */}
      <div className="relative w-full pt-8 pb-12">
        {/* Baseline rule */}
        <div className="w-full h-[1.5px] bg-[#ece6df] relative">
          {/* Tick labels every 100s from 0 to 600 */}
          {[0, 100, 200, 300, 400, 500, 600].map((t) => {
            const pct = (t / 600) * 100;
            return (
              <div
                key={t}
                className="absolute top-2 -translate-x-1/2 text-[11px] text-[#8d8892] font-mono pointer-events-none"
                style={{ left: `${pct}%` }}
              >
                <div className="w-[1px] h-2 bg-[rgba(236,230,223,.3)] mx-auto mb-1" />
                {t} s
              </div>
            );
          })}

          {/* 4 Interactive Buttons along track */}
          {MARKERS.map((m, idx) => {
            const pct = (m.time / 600) * 100;
            const isActive = idx === activeIdx;

            return (
              <button
                key={m.time}
                onClick={() => setActiveIdx(idx)}
                aria-label={`Time marker ${m.time} seconds: ${m.shock}`}
                className="group absolute top-[-6px] -translate-x-1/2 flex flex-col items-center cursor-pointer focus-visible:outline-none"
                style={{ left: `${pct}%` }}
              >
                {/* Dot / Ring */}
                <span
                  className={`w-3.5 h-3.5 rounded-full border-2 transition-all duration-200 ${
                    isActive
                      ? "bg-[#fb8761] border-[#fb8761] scale-125"
                      : "bg-[#09090d] border-[#ece6df] group-hover:border-[#fb8761]"
                  }`}
                />
                <span
                  className={`mt-6 text-xs font-semibold uppercase tracking-wider transition-colors duration-200 ${
                    isActive ? "text-[#fb8761]" : "text-[#8d8892] group-hover:text-[#ece6df]"
                  }`}
                >
                  {m.time}s
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Detail Row: Giant Time Left, Shock Heading + Paragraph Right */}
      <div
        className="grid grid-cols-1 md:grid-cols-[minmax(0,3.8fr)_minmax(0,8.2fr)] gap-8 pt-8 border-t border-[rgba(236,230,223,.16)] items-baseline"
        aria-live="polite"
      >
        <div className="flex items-baseline text-[#fb8761]">
          <span className="big text-[clamp(3.8rem,10vw,7.5rem)] leading-none">
            <Odometer value={`${active.time}`} inView={inView} key={active.time} />
          </span>
          <span className="big text-[clamp(2.2rem,5vw,4rem)] leading-none ml-1.5">
            s
          </span>
        </div>

        <div className="flex flex-col gap-3">
          <h3 className="text-2xl sm:text-3xl font-bold uppercase tracking-tight text-[#ece6df] font-[family-name:var(--font-big-shoulders)]">
            <SplitText key={active.shock} mode="chars" inView={true}>
              {active.shock}
            </SplitText>
          </h3>
          <p className="text-sm sm:text-base text-[#8d8892] leading-relaxed max-w-2xl">
            <SplitText key={active.description} mode="lines" inView={true}>
              {active.description}
            </SplitText>
          </p>
        </div>
      </div>
    </section>
  );
}

