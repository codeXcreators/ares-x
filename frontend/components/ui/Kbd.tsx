import React from "react";

interface KbdProps extends React.HTMLAttributes<HTMLElement> {
  children: React.ReactNode;
}

export function Kbd({ children, className = "", ...props }: KbdProps) {
  return (
    <kbd
      className={`inline-flex items-center justify-center rounded-[2px] border border-rule bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-dim shadow-xs ${className}`}
      {...props}
    >
      {children}
    </kbd>
  );
}
