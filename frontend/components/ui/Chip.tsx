import React from "react";
import type { StatusShape } from "@/lib/status";

interface ChipProps extends React.HTMLAttributes<HTMLSpanElement> {
  color?: string;
  shape?: StatusShape;
  label: string;
  variant?: "outline" | "filled" | "ghost";
}

export function Chip({
  color = "var(--color-fg)",
  shape = "circle",
  label,
  variant = "outline",
  className = "",
  ...props
}: ChipProps) {
  const renderShape = () => {
    switch (shape) {
      case "circle":
        return (
          <span
            className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: color }}
            aria-hidden="true"
          />
        );
      case "square":
        return (
          <span
            className="inline-block h-1.5 w-1.5 shrink-0 rounded-[1px]"
            style={{ backgroundColor: color }}
            aria-hidden="true"
          />
        );
      case "diamond":
        return (
          <span
            className="inline-block h-1.5 w-1.5 shrink-0 rotate-45 rounded-[0.5px]"
            style={{ backgroundColor: color }}
            aria-hidden="true"
          />
        );
      case "triangle":
        return (
          <span
            className="inline-block h-0 w-0 shrink-0 border-x-[3px] border-b-[5px] border-x-transparent"
            style={{ borderBottomColor: color }}
            aria-hidden="true"
          />
        );
      case "ring":
        return (
          <span
            className="inline-block h-1.5 w-1.5 shrink-0 rounded-full border border-current"
            style={{ borderColor: color }}
            aria-hidden="true"
          />
        );
    }
  };

  const baseStyle =
    variant === "outline"
      ? { borderColor: "var(--color-rule)", color: "var(--color-fg)" }
      : variant === "filled"
      ? { backgroundColor: "rgba(236, 230, 223, 0.05)", borderColor: "transparent", color: "var(--color-fg)" }
      : { borderColor: "transparent", color: "var(--color-fg)" };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-0.5 text-xs font-medium tracking-tight ${className}`}
      style={baseStyle}
      {...props}
    >
      {renderShape()}
      <span>{label}</span>
    </span>
  );
}
