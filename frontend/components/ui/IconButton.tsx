import React from "react";

interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon: React.ReactNode;
  label: string;
  tooltip?: string;
  variant?: "ghost" | "outline" | "solid";
  size?: "sm" | "md" | "lg";
}

export function IconButton({
  icon,
  label,
  tooltip,
  variant = "ghost",
  size = "md",
  className = "",
  ...props
}: IconButtonProps) {
  const sizeClasses = {
    sm: "h-7 w-7 text-xs",
    md: "h-8 w-8 text-sm",
    lg: "h-9 w-9 text-base",
  };

  const variantClasses = {
    ghost: "text-dim hover:text-fg hover:bg-white/5 border border-transparent",
    outline: "text-dim hover:text-fg hover:bg-white/5 border border-rule",
    solid: "bg-white/10 text-fg hover:bg-white/15 border border-transparent",
  };

  return (
    <div className="relative group inline-flex">
      <button
        type="button"
        aria-label={label}
        className={`inline-flex items-center justify-center rounded-[3px] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${sizeClasses[size]} ${variantClasses[variant]} ${className}`}
        {...props}
      >
        {icon}
      </button>
      {tooltip && (
        <span
          role="tooltip"
          className="pointer-events-none absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 rounded-[2px] border border-rule bg-[#09090d] px-2 py-1 text-[11px] font-sans text-fg whitespace-nowrap opacity-0 shadow-lg transition-opacity group-hover:opacity-100 z-50"
        >
          {tooltip}
        </span>
      )}
    </div>
  );
}
