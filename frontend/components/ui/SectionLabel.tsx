import React from "react";

interface SectionLabelProps extends React.HTMLAttributes<HTMLHeadingElement> {
  children: React.ReactNode;
  as?: "h1" | "h2" | "h3" | "h4" | "span" | "div";
  action?: React.ReactNode;
}

export function SectionLabel({
  children,
  as: Component = "h3",
  action,
  className = "",
  ...props
}: SectionLabelProps) {
  return (
    <div className={`flex items-center justify-between border-b border-rule pb-1.5 ${className}`}>
      <Component
        className="text-[12px] font-semibold uppercase tracking-[0.14em] text-dim"
        {...props}
      >
        {children}
      </Component>
      {action && <div className="text-xs">{action}</div>}
    </div>
  );
}
