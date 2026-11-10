"use client";

import React, { useEffect, useState, useRef } from "react";

interface DecodeProps {
  text: string;
  className?: string;
  trigger?: any; // Re-run when this changes
}

export function Decode({ text, className = "", trigger }: DecodeProps) {
  const [displayText, setDisplayText] = useState(text);
  const [reducedMotion, setReducedMotion] = useState(false);
  const animRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    }
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      setDisplayText(text);
      return;
    }

    const alphabet = Array.from(new Set(Array.from(text).filter((c) => c !== " ")));
    if (alphabet.length === 0) {
      setDisplayText(text);
      return;
    }

    const totalDuration = 450; // ms
    const startTime = performance.now();
    const len = text.length;

    const frame = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / totalDuration);

      // Left-to-right settle: number of locked characters increases
      const settledCount = Math.floor(progress * len);

      let result = "";
      for (let i = 0; i < len; i++) {
        if (text[i] === " ") {
          result += " ";
        } else if (i < settledCount || progress === 1) {
          result += text[i];
        } else {
          const randGlyph = alphabet[Math.floor(Math.random() * alphabet.length)];
          result += randGlyph;
        }
      }

      setDisplayText(result);

      if (progress < 1) {
        animRef.current = requestAnimationFrame(frame);
      }
    };

    animRef.current = requestAnimationFrame(frame);
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [text, trigger, reducedMotion]);

  return <span className={className}>{displayText}</span>;
}

