"use client";

import React, { useEffect, useState } from "react";

interface SplitTextProps {
  children: string;
  mode?: "chars" | "words" | "lines";
  className?: string;
  inView?: boolean;
  tighten?: boolean; // For section headings: letter-spacing collapses from 0.06em to -0.01em
}

export function SplitText({
  children,
  mode = "chars",
  className = "",
  inView = true,
  tighten = false,
}: SplitTextProps) {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    }
  }, []);

  const fullText = children;

  if (reducedMotion) {
    return <span className={className}>{fullText}</span>;
  }

  if (mode === "chars") {
    // Split into words and whitespace tokens so words never break across lines
    const tokens = fullText.split(/(\s+)/);
    let charIndex = 0;

    return (
      <span
        aria-label={fullText}
        className={`inline ${tighten ? "tracking-transition" : ""} ${className}`}
        style={
          tighten
            ? {
                letterSpacing: inView ? "-0.01em" : "0.06em",
                transition: "letter-spacing 0.9s cubic-bezier(0.2, 0.7, 0.2, 1)",
              }
            : undefined
        }
      >
        {tokens.map((token, tIdx) => {
          if (/^\s+$/.test(token)) {
            return (
              <span key={tIdx} className="inline" aria-hidden="true">
                {" "}
              </span>
            );
          }

          const wordChars = Array.from(token);
          return (
            <span
              key={tIdx}
              className="inline-block whitespace-nowrap"
              aria-hidden="true"
            >
              {wordChars.map((char) => {
                const i = charIndex++;
                return (
                  <span
                    key={i}
                    className="inline-block overflow-hidden align-top"
                  >
                    <span
                      className="inline-block"
                      style={{
                        transform: inView ? "translateY(0)" : "translateY(115%)",
                        transition: `transform 0.9s cubic-bezier(0.2, 0.7, 0.2, 1) ${i * 24}ms`,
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
      </span>
    );
  }

  if (mode === "words") {
    const words = fullText.split(" ");
    return (
      <span aria-label={fullText} className={`inline-block ${className}`}>
        {words.map((word, i) => (
          <span
            key={i}
            className="inline-block overflow-hidden align-top mr-[0.28em]"
            aria-hidden="true"
          >
            <span
              className="inline-block"
              style={{
                transform: inView ? "translateY(0)" : "translateY(115%)",
                transition: `transform 0.9s cubic-bezier(0.2, 0.7, 0.2, 1) ${i * 80}ms`,
              }}
            >
              {word}
            </span>
          </span>
        ))}
      </span>
    );
  }

  // mode === "lines"
  const lines = fullText.split("\n");
  return (
    <span aria-label={fullText} className={`inline-block ${className}`}>
      {lines.map((line, i) => (
        <span key={i} className="block overflow-hidden" aria-hidden="true">
          <span
            className="block"
            style={{
              transform: inView ? "translateY(0)" : "translateY(115%)",
              transition: `transform 0.9s cubic-bezier(0.2, 0.7, 0.2, 1) ${i * 90}ms`,
            }}
          >
            {line}
          </span>
        </span>
      ))}
    </span>
  );
}

