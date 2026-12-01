import React from "react";

interface StatProps {
  label: string;
  value: string | number;
  delta?: {
    value: string | number;
    trend?: "positive" | "negative" | "neutral";
  };
  sublabel?: string;
  accent?: boolean;
  className?: string;
}

export function Stat({
  label,
  value,
  delta,
  sublabel,
  accent = false,
  className = "",
}: StatProps) {
  return (
    <div className={`flex flex-col gap-0.5 ${className}`}>
      <span className="text-[12px] font-medium uppercase tracking-[0.12em] text-dim">
        {label}
      </span>
      <div className="flex items-baseline gap-2">
        <span
          className={`big text-[36px] font-black leading-none ${
            accent ? "text-hot" : "text-fg"
          }`}
        >
          {value}
        </span>
        {delta && (
          <span
            className={`text-xs font-mono font-medium ${
              delta.trend === "positive"
                ? "text-[#6fcf97]"
                : delta.trend === "negative"
                ? "text-[#eb5757]"
                : "text-dim"
            }`}
          >
            {delta.value}
          </span>
        )}
      </div>
      {sublabel && (
        <span className="text-[12px] text-dim truncate">{sublabel}</span>
      )}
    </div>
  );
}
