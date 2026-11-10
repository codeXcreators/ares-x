"use client";

import React from "react";
import BreakTheSwarmHero from "@/components/landing/BreakTheSwarmHero";
import { ScenarioTimelineSection } from "@/components/landing/ScenarioTimelineSection";
import { TheLedgerSection } from "@/components/landing/TheLedgerSection";
import { IsoStackSection } from "@/components/landing/IsoStackSection";
import { CtaBandSection } from "@/components/landing/CtaBandSection";
import { useInView, SplitText } from "@/components/landing/type";

export default function LandingPage() {
  const [rescueSectionRef, rescueInView] = useInView(true, 0.25);

  return (
    <main className="min-h-screen bg-[#09090d] text-[#ece6df] flex flex-col font-[family-name:var(--font-instrument)]">
      {/* 1. HERO: "Break the swarm" */}
      <BreakTheSwarmHero />

      {/* 2. SECTION 1: "Nobody scripts the rescue." */}
      <section
        ref={rescueSectionRef}
        className="w-full max-w-[80rem] mx-auto py-[clamp(4rem,12vh,8rem)] px-[clamp(1.2rem,4vw,3.5rem)] border-t border-[rgba(236,230,223,.16)]"
      >
        <h2 className="big text-[clamp(3rem,9vw,8rem)] max-w-[18ch] leading-[0.84]">
          <SplitText inView={rescueInView} mode="chars" tighten={true}>
            Nobody scripts the rescue.
          </SplitText>
        </h2>

        <div className="two grid grid-cols-1 md:grid-cols-[minmax(0,4fr)_minmax(0,6fr)] gap-[clamp(2rem,6vw,6rem)] mt-[2.5rem]">
          <div></div>
          <div className="flex flex-col gap-4 text-sm sm:text-base text-[#8d8892] leading-relaxed">
            <p>
              <strong className="text-[#ece6df] font-medium">
                Fault detection, relay planning and recovery all react to the live network graph
              </strong>
              , every timestep. Scenario files inject the failures. The planner has never seen them coming.
            </p>
            <p>
              The demo above runs a simplified version of that idea: when a surveyor loses its path, the nearest standby aircraft flies to close the gap.
            </p>
          </div>
        </div>
      </section>

      {/* 3. SECTION 2: "600s" Scenario Timeline */}
      <ScenarioTimelineSection />

      {/* 4. SECTION 3: "The numbers, good and bad." / THE LEDGER */}
      <TheLedgerSection />

      {/* 5. SECTION 4: "One brain, four bodies." AUTO-ANIMATED Isometric Stack */}
      <IsoStackSection />

      {/* 6. SECTION 5: CTA BAND */}
      <CtaBandSection />

      {/* 7. SECTION 6: FOOTER */}
      <footer className="w-full max-w-[80rem] mx-auto py-12 px-[clamp(1.2rem,4vw,3.5rem)] text-[#8d8892] text-xs sm:text-sm font-normal">
        ARES-X, built for the UAV-X Resilient BVLOS Swarm Challenge, PUSHPAK Grand Challenge 2026, Techfest IIT Bombay.
      </footer>
    </main>
  );
}
