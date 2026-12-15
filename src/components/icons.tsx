import type { ReactNode, SVGProps } from "react";

// 极简线性图标（24 网格、1.7 描边），只放界面真正用到的几个，避免引图标库
export type IconName =
  | "grid"
  | "star"
  | "clock"
  | "sliders"
  | "logout"
  | "search"
  | "plus"
  | "x"
  | "tag"
  | "lock"
  | "globe"
  | "power"
  | "shield"
  | "server"
  | "copy"
  | "check"
  | "edit"
  | "trash"
  | "pulse"
  | "list"
  | "shuffle"
  | "external"
  | "database"
  | "download"
  | "upload"
  | "chevron"
  | "layers"
  | "alert";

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
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17" />
      <path d="M12 3.5c2.6 2.4 3.9 5.2 3.9 8.5s-1.3 6.1-3.9 8.5c-2.6-2.4-3.9-5.2-3.9-8.5s1.3-6.1 3.9-8.5z" />
    </>
  ),
  power: (
    <>
      <path d="M12 3.8v8.2" />
      <path d="M7 6.8a7.6 7.6 0 1 0 10 0" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.3l7 2.7v5.3c0 4.4-2.9 7.7-7 9.4-4.1-1.7-7-5-7-9.4V6z" />
      <path d="M8.8 12.1l2.2 2.2 4.2-4.3" />
    </>
  ),
  server: (
    <>
      <rect x="3.6" y="4.2" width="16.8" height="6.4" rx="2" />
      <rect x="3.6" y="13.4" width="16.8" height="6.4" rx="2" />
      <path d="M7.2 7.4h.01M7.2 16.6h.01" />
    </>
  ),
  copy: (
    <>
      <rect x="8.6" y="8.6" width="11" height="11" rx="2.2" />
      <path d="M15.4 8.6V6.6a2 2 0 0 0-2-2H6.6a2 2 0 0 0-2 2v6.8a2 2 0 0 0 2 2h2" />
    </>
  ),
  check: <path d="M5.2 12.6l4.4 4.4 9.2-9.6" />,
  edit: (
    <>
      <path d="M4.5 19.5l1-4.2L16.2 4.6a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.7 18.5z" />
      <path d="M14 6.8l3.2 3.2" />
    </>
  ),
  trash: (
    <>
      <path d="M4.5 7h15M9.5 7V5.2a1.2 1.2 0 0 1 1.2-1.2h2.6a1.2 1.2 0 0 1 1.2 1.2V7" />
      <path d="M6.5 7l.9 11.2a2 2 0 0 0 2 1.8h5.2a2 2 0 0 0 2-1.8L17.5 7" />
      <path d="M10 10.8v5.4M14 10.8v5.4" />
    </>
  ),
  pulse: <path d="M3.5 12h4l2.2-5.5 4.4 11 2.2-5.5h4.2" />,
  list: (
    <>
      <path d="M8.5 6.5h11M8.5 12h11M8.5 17.5h11" />
      <path d="M4.6 6.5h.01M4.6 12h.01M4.6 17.5h.01" />
    </>
  ),
  shuffle: (
    <>
      <path d="M4 7h3.2c4 0 5.6 10 9.6 10H20" />
      <path d="M17.4 14.4L20 17l-2.6 2.6" />
      <path d="M4 17h3.2c1.3 0 2.3-.9 3.1-2.2M13.7 9.2C14.5 7.9 15.5 7 16.8 7H20" />
      <path d="M17.4 4.4L20 7l-2.6 2.6" />
    </>
  ),
  external: (
    <>
      <path d="M14 4.5h5.5V10" />
      <path d="M19.5 4.5L11 13" />
      <path d="M18 13.6v4.6A1.8 1.8 0 0 1 16.2 20H5.8A1.8 1.8 0 0 1 4 18.2V7.8A1.8 1.8 0 0 1 5.8 6h4.6" />
    </>
  ),
  database: (
    <>
      <ellipse cx="12" cy="5.8" rx="7.5" ry="2.9" />
      <path d="M4.5 5.8v6.2c0 1.6 3.4 2.9 7.5 2.9s7.5-1.3 7.5-2.9V5.8" />
      <path d="M4.5 12v6.2c0 1.6 3.4 2.9 7.5 2.9s7.5-1.3 7.5-2.9V12" />
    </>
  ),
  download: (
    <>
      <path d="M12 4.2v10.6" />
      <path d="M7.6 10.6L12 15l4.4-4.4" />
      <path d="M4.5 17.2v1.3A1.8 1.8 0 0 0 6.3 20.3h11.4a1.8 1.8 0 0 0 1.8-1.8v-1.3" />
    </>
  ),
  upload: (
    <>
      <path d="M12 15V4.4" />
      <path d="M7.6 8.8L12 4.4l4.4 4.4" />
      <path d="M4.5 17.2v1.3A1.8 1.8 0 0 0 6.3 20.3h11.4a1.8 1.8 0 0 0 1.8-1.8v-1.3" />
    </>
  ),
  chevron: <path d="M6 9.5l6 6 6-6" />,
  layers: (
    <>
      <path d="M12 3.6l8.6 4.6L12 12.8 3.4 8.2z" />
      <path d="M3.4 12.4L12 17l8.6-4.6" />
      <path d="M3.4 16.3L12 20.9l8.6-4.6" />
    </>
  ),
  alert: (
    <>
      <path d="M12 4.2l8.8 15.2H3.2z" />
      <path d="M12 10v4.2" />
      <path d="M12 17h.01" />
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