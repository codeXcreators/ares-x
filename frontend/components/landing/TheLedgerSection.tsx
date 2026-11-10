"use client";

import React from "react";
import { useInView, SplitText, Odometer } from "./type";

interface LedgerItem {
  num: string;
  prefix?: string;
  suffix?: string;
  desc: string;
}

const HELD_UP: LedgerItem[] = [
  {
    num: ".004",
    prefix: "p=",
    desc: "Packet delivery improves across 40 randomized layouts in paired testing.",
  },
  {
    num: "0 of 196",
    desc: "Gap repairs that broke the proven lower bound on relay count.",
  },
  {
    num: ".85 to 1.0",
    desc: "Coverage from the adaptive controller over 100 seeds, in simulation.",
  },
];

const DIDNT: LedgerItem[] = [
  {
    num: "-10.1",
    suffix: " pts",
    desc: "Connectivity availability dropped, p=0.026. The resilience map trades uptime for delivery.",
  },
  {
    num: "-14.2",
    suffix: "%",
    desc: "Learned link predictor lost to a naive baseline, kept out of every decision.",
  },
  {
    num: "1",
    suffix: " vehicle",
    desc: "PX4 flies one aircraft end to end; more than one hits an open DDS routing bug.",
  },
];

export function TheLedgerSection() {
  const [containerRef, inView] = useInView(true, 0.2);

  return (
    <section
      ref={containerRef}
      className="w-full max-w-[80rem] mx-auto py-[clamp(4rem,12vh,8rem)] px-[clamp(1.2rem,4vw,3.5rem)] border-t border-[rgba(236,230,223,.16)]"
    >
      <h2 className="big text-[clamp(3rem,9vw,8rem)] max-w-[18ch] leading-[0.84] mb-12">
        <SplitText inView={inView} mode="chars" tighten={true}>
          We publish the losses.
        </SplitText>
      </h2>

      {/* Two-Panel Split with 1px outer border */}
      <div className="grid grid-cols-1 md:grid-cols-2 border border-[rgba(236,230,223,.16)]">
        {/* Left Panel: "Held up" (Dark Background, Cream Numbers) */}
        <div className="bg-[#09090d] p-6 sm:p-10 flex flex-col justify-between border-b md:border-b-0 md:border-r border-[rgba(236,230,223,.16)]">
          <div>
            <h3 className="big text-2xl sm:text-3xl text-[#ece6df] uppercase tracking-wide mb-8">
              Held up
            </h3>

            <div className="flex flex-col">
              {HELD_UP.map((item, idx) => (
                <div
                  key={idx}
                  className="py-6 border-t border-[rgba(236,230,223,.16)] flex flex-col gap-2"
                >
                  <div className="big text-4xl sm:text-5xl lg:text-6xl text-[#fcfdbf] leading-none">
                    <Odometer
                      value={item.num}
                      prefix={item.prefix}
                      suffix={item.suffix}
                      inView={inView}
                    />
                  </div>
                  <p className="text-sm text-[#8d8892] max-w-md leading-relaxed mt-1">
                    <SplitText inView={inView} mode="lines">
                      {item.desc}
                    </SplitText>
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Panel: "Didn't" (Solid #fcfdbf block, Dark Text, #8a1d52 heading) */}
        <div className="bg-[#fcfdbf] text-[#16110f] p-6 sm:p-10 flex flex-col justify-between">
          <div>
            <h3 className="big text-2xl sm:text-3xl text-[#8a1d52] uppercase tracking-wide mb-8">
              Didn&apos;t
            </h3>

            <div className="flex flex-col">
              {DIDNT.map((item, idx) => (
                <div
                  key={idx}
                  className="py-6 border-t border-[rgba(22,17,15,0.18)] flex flex-col gap-2"
                >
                  <div className="big text-4xl sm:text-5xl lg:text-6xl text-[#8a1d52] leading-none">
                    <Odometer
                      value={item.num}
                      prefix={item.prefix}
                      suffix={item.suffix}
                      inView={inView}
                    />
                  </div>
                  <p className="text-sm text-[#16110f]/80 max-w-md leading-relaxed mt-1 font-medium">
                    <SplitText inView={inView} mode="lines">
                      {item.desc}
                    </SplitText>
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

