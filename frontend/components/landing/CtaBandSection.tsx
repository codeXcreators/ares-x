"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useInView, SplitText } from "./type";

export function CtaBandSection() {
  const [containerRef, inView] = useInView(true, 0.2);
  const [isHovered, setIsHovered] = useState(false);

  const buttonText = "OPEN THE MISSION DASHBOARD";

  return (
    <section
      ref={containerRef}
      className={`w-full py-24 sm:py-32 px-[clamp(1.2rem,4vw,3.5rem)] transition-colors duration-300 ${
        isHovered ? "bg-[#fb8761]" : "bg-[#fcfdbf]"
      }`}
    >
      <div className="max-w-[80rem] mx-auto flex flex-col items-start gap-4">
        <Link
          href="/dashboard"
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          className="group block text-left no-underline text-[#16110f] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#09090d] p-1"
        >
          {/* Giant Headline with rolling-letter effect on hover (words stay together) */}
          <h2 className="big text-[clamp(2.8rem,7.5vw,7.8rem)] leading-[0.84] uppercase tracking-[-0.01em] select-none">
            {buttonText.split(" ").map((word, wIdx, arr) => {
              const prevCharsCount = arr.slice(0, wIdx).join(" ").length + (wIdx > 0 ? 1 : 0);
              const wordChars = Array.from(word);

              return (
                <span
                  key={wIdx}
                  className="inline-block whitespace-nowrap mr-[0.28em] last:mr-0"
                >
                  {wordChars.map((char, cIdx) => {
                    const globalIdx = prevCharsCount + cIdx;
                    return (
                      <span
                        key={cIdx}
                        className="inline-block relative overflow-hidden align-top h-[1em]"
                      >
                        {/* Primary char */}
                        <span
                          className="block transition-transform duration-300"
                          style={{
                            transform: isHovered ? "translateY(-100%)" : "translateY(0%)",
                            transitionTimingFunction: "cubic-bezier(0.2, 0.7, 0.2, 1)",
                            transitionDelay: `${globalIdx * 12}ms`,
                          }}
                        >
                          {char}
                        </span>

                        {/* Duplicate sliding in from below in #8a1d52 */}
                        <span
                          className="block absolute left-0 top-0 text-[#8a1d52] transition-transform duration-300"
                          style={{
                            transform: isHovered ? "translateY(0%)" : "translateY(100%)",
                            transitionTimingFunction: "cubic-bezier(0.2, 0.7, 0.2, 1)",
                            transitionDelay: `${globalIdx * 12}ms`,
                          }}
                        >
                          {char}
                        </span>
                      </span>
                    );
                  })}
                </span>
              );
            })}
          </h2>

          <p className="mt-4 text-sm sm:text-base text-[#16110f]/80 font-medium">
            <SplitText inView={inView} mode="lines">
              Live 3D map, network graph, replay scrubber and baseline comparison.
            </SplitText>
          </p>
        </Link>
      </div>
    </section>
  );
}

