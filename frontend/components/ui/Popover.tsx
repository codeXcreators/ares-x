"use client";

import React, { useState, useRef, useEffect } from "react";

interface PopoverProps {
  trigger: React.ReactNode;
  children: React.ReactNode;
  align?: "left" | "right" | "center";
  className?: string;
}

export function Popover({
  trigger,
  children,
  align = "left",
  className = "",
}: PopoverProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [open]);

  const alignClass =
    align === "right"
      ? "right-0"
      : align === "center"
      ? "left-1/2 -translate-x-1/2"
      : "left-0";

  return (
    <div className="relative inline-block" ref={containerRef}>
      <div onClick={() => setOpen((prev) => !prev)} className="cursor-pointer">
        {trigger}
      </div>
      {open && (
        <div
          className={`absolute z-50 mt-1.5 min-w-[200px] rounded-[3px] border border-rule bg-[#09090d] p-3 shadow-xl ${alignClass} ${className}`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  side?: "right" | "left";
  className?: string;
}

export function Sheet({
  open,
  onClose,
  title,
  children,
  side = "right",
  className = "",
}: SheetProps) {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    if (open) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const sideClass = side === "right" ? "right-0 border-l" : "left-0 border-r";

  return (
    <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true">
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />
      <div
        className={`fixed top-0 bottom-0 ${sideClass} w-full max-w-md border-rule bg-[#09090d] p-5 shadow-2xl flex flex-col gap-4 overflow-y-auto ${className}`}
      >
        <div className="flex items-center justify-between border-b border-rule pb-3">
          {title && (
            <h2 className="text-sm font-semibold tracking-wide uppercase text-fg">
              {title}
            </h2>
          )}
          <button
            onClick={onClose}
            className="text-dim hover:text-fg text-xs uppercase font-mono tracking-wider ml-auto cursor-pointer"
          >
            Close [Esc]
          </button>
        </div>
        <div className="flex-1">{children}</div>
      </div>
    </div>
  );
}
