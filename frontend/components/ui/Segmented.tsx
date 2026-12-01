import React from "react";

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  badge?: string | number;
}

interface SegmentedProps<T extends string = string> {
  options: readonly SegmentedOption<T>[] | SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  className?: string;
  "aria-label"?: string;
}

export function Segmented<T extends string = string>({
  options,
  value,
  onChange,
  size = "md",
  className = "",
  "aria-label": ariaLabel = "Segmented control",
}: SegmentedProps<T>) {
  const handleKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      const nextIdx = (index + 1) % options.length;
      onChange(options[nextIdx].value);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      const prevIdx = (index - 1 + options.length) % options.length;
      onChange(options[prevIdx].value);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`inline-flex items-center rounded-[3px] border border-rule p-0.5 bg-bg ${className}`}
    >
      {options.map((opt, idx) => {
        const isSelected = opt.value === value;
        return (
          <button
            key={opt.value}
            role="radio"
            aria-checked={isSelected}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`inline-flex items-center gap-1.5 rounded-[2px] font-sans transition-colors cursor-pointer select-none ${
              size === "sm" ? "px-2 py-0.5 text-xs" : "px-3 py-1 text-xs"
            } ${
              isSelected
                ? "bg-[rgba(236,230,223,0.1)] text-fg font-medium"
                : "text-dim hover:text-fg hover:bg-[rgba(236,230,223,0.04)]"
            }`}
          >
            <span>{opt.label}</span>
            {opt.badge !== undefined && (
              <span className="font-mono text-[10px] text-dim">{opt.badge}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
