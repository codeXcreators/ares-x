"use client";

import React, { useEffect, useState, useRef } from "react";

interface OdometerProps {
  value: string; // e.g. "600", "0", "p=.004", "-10.1", "-14.2%"
  prefix?: string;
  suffix?: string;
  className?: string;
  inView?: boolean;
}

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function Odometer({
  value,
  prefix = "",
  suffix = "",
  className = "",
  inView = true,
}: OdometerProps) {
  const [reducedMotion, setReducedMotion] = useState(false);
  const chars = Array.from(value);

  // Count total digits from right for stagger
  let digitIndexFromRight = 0;
  const digitIndices: number[] = [];
  for (let i = chars.length - 1; i >= 0; i--) {
    if (/\d/.test(chars[i])) {
      digitIndices[i] = digitIndexFromRight++;
    } else {
      digitIndices[i] = -1;
    }
  }

  useEffect(() => {
    if (typeof window !== "undefined") {
      setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    }
  }, []);

  if (reducedMotion) {
    return (
      <span className={`inline-flex items-baseline font-[variant-numeric:tabular-nums] ${className}`}>
        {prefix}
        {value}
        {suffix}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-baseline font-[variant-numeric:tabular-nums] ${className}`}
      aria-label={`${prefix}${value}${suffix}`}
    >
      {prefix && <span className="inline-block" aria-hidden="true">{prefix}</span>}
      <span className="inline-flex items-baseline" aria-hidden="true">
        {chars.map((char, idx) => {
          const isDigit = /\d/.test(char);
          if (!isDigit) {
            return (
              <span key={idx} className="inline-block whitespace-pre">
                {char}
              </span>
            );
          }

          const targetDigit = parseInt(char, 10);
          const staggerFromRight = digitIndices[idx];
          const delay = staggerFromRight * 60; // 60ms staggered from right

          return (
            <span
              key={idx}
              className="inline-block relative overflow-hidden h-[1em] leading-none"
              style={{ width: "0.58em" }}
            >
              <span
                className="absolute left-0 top-0 flex flex-col items-center w-full"
                style={{
                  transform: inView ? `translateY(-${targetDigit * 10}%)` : "translateY(0%)",
                  transition: `transform 0.9s cubic-bezier(0.2, 0.7, 0.2, 1) ${delay}ms`,
                }}
              >
                {DIGITS.map((d) => (
                  <span key={d} className="block h-[1em] leading-none text-center">
                    {d}
                  </span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
      {suffix && <span className="inline-block" aria-hidden="true">{suffix}</span>}
    </span>
  );
}

