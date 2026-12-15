import type { ReactNode, SVGProps } from "react";

// 极简线性图标（24 网格、1.7 描边），只放界面真正用到的几个，避免引图标库
export type IconName = "grid" | "star" | "clock" | "sliders" | "logout" | "search" | "plus" | "x" | "tag" | "lock";

const SHAPES: Record<IconName, ReactNode> = {
  grid: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.8" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.8" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.8" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.8" />
    </>
  ),
  star: <path d="M12 3.7l2.55 5.2 5.75.82-4.16 4.05.99 5.72L12 16.8l-5.13 2.7.99-5.73L3.7 9.72l5.75-.82z" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.6V12l3 1.8" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h9.5M18.5 7H20M4 17h1.5M10.5 17H20" />
      <circle cx="16" cy="7" r="2.2" />
      <circle cx="8" cy="17" r="2.2" />
    </>
  ),
  logout: (
    <>
      <path d="M9.5 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3.5" />
      <path d="M15.5 16.5L20 12l-4.5-4.5" />
      <path d="M20 12H9.5" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.8" />
      <path d="M20 20l-4-4" />
    </>
  ),
  plus: <path d="M12 5.5v13M5.5 12h13" />,
  x: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  tag: (
    <>
      <path d="M20.4 13.5l-6.9 6.9a2 2 0 0 1-2.83 0L3 12.6V3.5h9.1l8.3 7.17a2 2 0 0 1 0 2.83z" />
      <circle cx="7.6" cy="7.9" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  lock: (
    <>
      <rect x="4.8" y="10.6" width="14.4" height="9.6" rx="2.4" />
      <path d="M8.3 10.6V8a3.7 3.7 0 0 1 7.4 0v2.6" />
    </>
  )
};

type IconProps = Omit<SVGProps<SVGSVGElement>, "name"> & {
  name: IconName;
  size?: number;
  filled?: boolean;
};

export function Icon({ name, size = 16, filled = false, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {SHAPES[name]}
    </svg>
  );
}