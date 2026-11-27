import React from "react";

interface MeterProps {
  value: number; // 0 to 100
  max?: number;
  label?: string;
  valueLabel?: string;
  color?: string;
  className?: string;
}

export function Meter({
  value,
  max = 100,
  label,
  valueLabel,
  color = "var(--color-fg)",
  className = "",
}: MeterProps) {
  const percentage = Math.min(Math.max((value / max) * 100, 0), 100);

  return (
    <div className={`flex flex-col gap-1 w-full ${className}`}>
      {(label || valueLabel) && (
        <div className="flex items-center justify-between text-[12px]">
          {label && <span className="text-dim">{label}</span>}
          {valueLabel && <span className="font-mono text-fg">{valueLabel}</span>}
        </div>
      )}
      <div
        className="h-1 w-full overflow-hidden rounded-[1px] bg-white/10"
        role="progressbar"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
      >
        <div
          className="h-full transition-all duration-300 ease-out"
          style={{
            width: `${percentage}%`,
            backgroundColor: color,
          }}
        />
      </div>
    </div>
  );
}
