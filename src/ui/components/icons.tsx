import type { ReactNode } from "react";

type IconProps = { size?: number };

export function ChevronDown({ size = 12 }: IconProps = {}) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M12.78 5.22a.749.749 0 0 1 0 1.06l-4.25 4.25a.749.749 0 0 1-1.06 0L3.22 6.28a.749.749 0 1 1 1.06-1.06L8 8.939l3.72-3.719a.749.749 0 0 1 1.06 0Z" />
    </svg>
  );
}

export function ChevronRight({ size = 12 }: IconProps = {}) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.749.749 0 0 1-1.275-.326.749.749 0 0 1 .215-.734L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z" />
    </svg>
  );
}

export function CheckIcon({ size = 12 }: IconProps = {}) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z" />
    </svg>
  );
}

export function GearIcon({ size = 14 }: IconProps = {}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="2.25" />
      <circle cx="8" cy="8" r="5" />
      <path d="M8 1.25V3m0 10v1.75M1.25 8H3m10 0h1.75M3.23 3.23l1.24 1.24m6.06 6.06 1.24 1.24M3.23 12.77l1.24-1.24m6.06-6.06 1.24-1.24" />
    </svg>
  );
}

/** Stroke icons for the topbar, drawn on the same 16px grid as GearIcon. */
function StrokeIcon({ size = 14, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function RefreshIcon(props: IconProps = {}) {
  return (
    <StrokeIcon {...props}>
      <path d="M13.25 8a5.25 5.25 0 1 1-1.54-3.71" />
      <path d="M12.25 1.75v2.75H9.5" />
    </StrokeIcon>
  );
}

export function SparkleIcon(props: IconProps = {}) {
  return (
    <StrokeIcon {...props}>
      <path d="M7 1.75 8.3 5.2l3.45 1.3L8.3 7.8 7 11.25 5.7 7.8 2.25 6.5 5.7 5.2Z" />
      <path d="M12.25 10.5v3.5M10.5 12.25h3.5" />
    </StrokeIcon>
  );
}

export function ChatIcon(props: IconProps = {}) {
  return (
    <StrokeIcon {...props}>
      <path d="M2.75 3.25h10.5v7.5H7.5l-3 2.5v-2.5H2.75Z" />
    </StrokeIcon>
  );
}
