import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

const base = (size = 18): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true
});

export function IconScroll({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M8 4h9a3 3 0 0 1 0 6h-1v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1h10" />
      <path d="M8 4a2 2 0 0 0-2 2v11" />
      <path d="M10 9h4M10 13h4" />
    </svg>
  );
}

export function IconBookOpen({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M12 6.5C9.8 5 6.8 4.5 4 5v13c2.8-.5 5.8 0 8 1.5 2.2-1.5 5.2-2 8-1.5V5c-2.8-.5-5.8 0-8 1.5Z" />
      <path d="M12 6.5v13" />
    </svg>
  );
}

export function IconArchive({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M5 5h14v4H5z" />
      <path d="M6.5 9v9.5A1.5 1.5 0 0 0 8 20h8a1.5 1.5 0 0 0 1.5-1.5V9" />
      <path d="M10 13h4" />
    </svg>
  );
}

export function IconSliders({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12M20 17h0" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="17" r="2" />
    </svg>
  );
}

export function IconSidebar({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <path d="M9.5 4.5v15" />
    </svg>
  );
}

export function IconStage({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="9.5" cy="10" r="2" />
      <path d="M6.5 16.5c.7-2 1.8-3 3-3s2.3 1 3 3" />
      <path d="M14.5 9h3.5M14.5 12.5h3.5" />
    </svg>
  );
}

export function IconSun({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

export function IconMoon({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10Z" />
    </svg>
  );
}

export function IconMusic({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="7.5" cy="17.5" r="2.5" />
      <circle cx="17.5" cy="15.5" r="2.5" />
      <path d="M10 17.5V6.5l10-2v11" />
    </svg>
  );
}

export function IconMute({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M11 5.5 6.5 9.5H3.5v5h3L11 18.5V5.5Z" />
      <path d="m15.5 9.5 5 5M20.5 9.5l-5 5" />
    </svg>
  );
}

export function IconSend({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M12 19V5" />
      <path d="m6.5 10.5 5.5-5.5 5.5 5.5" />
    </svg>
  );
}

export function IconStop({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconDice({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <polygon points="12 2.8 20 7.4 20 16.6 12 21.2 4 16.6 4 7.4" />
      <path d="M12 2.8 7.5 15.5h9L12 2.8Z" />
      <path d="M4 7.4 7.5 15.5M20 7.4l-3.5 8.1M12 21.2l-4.5-5.7M12 21.2l4.5-5.7" />
    </svg>
  );
}

export function IconBranch({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="7" cy="6" r="2.2" />
      <circle cx="7" cy="18" r="2.2" />
      <circle cx="17" cy="10" r="2.2" />
      <path d="M7 8.2v7.6M17 12.2c0 2.5-2.5 3.6-10 3.6" />
    </svg>
  );
}

export function IconGallery({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle cx="9" cy="9.5" r="1.5" />
      <path d="m20.5 15.5-4.5-4.5-5 5-2.5-2.5-5 5" />
    </svg>
  );
}

export function IconClose({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

export function IconChevronDown({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="m6.5 9.5 5.5 5.5 5.5-5.5" />
    </svg>
  );
}

export function IconChevronUp({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="m6.5 14.5 5.5-5.5 5.5 5.5" />
    </svg>
  );
}

export function IconRefresh({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M20 12a8 8 0 1 1-2.3-5.6L20 8.5" />
      <path d="M20 4v4.5h-4.5" />
    </svg>
  );
}

export function IconQuestion({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.6 9.5a2.5 2.5 0 0 1 4.8.8c0 1.6-2.4 2-2.4 3.4" />
      <circle cx="12" cy="16.8" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconAcoustic({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M5 10v4M9 7v10M13 5v14M17 8v8M21 11v2" />
    </svg>
  );
}

export function IconKey({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="8.5" cy="11.5" r="4" />
      <path d="M12.5 11.5H20M17.5 11.5v3M20 11.5v2.2" />
    </svg>
  );
}

export function IconDownload({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M12 4.5v10M8 10.5l4 4 4-4" />
      <path d="M5 18.5h14" />
    </svg>
  );
}

export function IconUpload({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M12 14.5v-10M8 8.5l4-4 4 4" />
      <path d="M5 18.5h14" />
    </svg>
  );
}

export function IconSeal({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="1.5" />
      <rect x="7.5" y="7.5" width="9" height="9" rx="0.5" />
    </svg>
  );
}

export function IconMenu({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M4.5 7.5h15M4.5 12h15M4.5 16.5h15" />
    </svg>
  );
}

export function IconEye({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
      <circle cx="12" cy="12" r="2.5" />
    </svg>
  );
}

export function IconAlert({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M12 4 3 19.5h18L12 4Z" />
      <path d="M12 10v4.5" />
      <circle cx="12" cy="17" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconPin({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M14.5 4.5 19.5 9.5l-2 2-2.5-.5-3.5 3.5.5 2.5-1.5 1.5-3.5-3.5-3.5 3.5" />
      <path d="m7 11.5 3.5-3.5-.5-2.5 2-2 2.5 1" />
    </svg>
  );
}

export function IconMinus({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M5 12h14" />
    </svg>
  );
}

export function IconSquare({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <rect x="5" y="5" width="14" height="14" rx="1.8" />
    </svg>
  );
}

export function IconRestore({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <rect x="4.5" y="7.5" width="11" height="11" rx="1.6" />
      <path d="M8.5 7.5V6a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 19.5 6v8a1.5 1.5 0 0 1-1.5 1.5h-1.5" />
    </svg>
  );
}

export function IconEdit({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M12.5 5.5 18.5 11.5" />
      <path d="M4.5 19.5 6 14.5 16.2 4.3a1.8 1.8 0 0 1 2.5 0l1 1a1.8 1.8 0 0 1 0 2.5L9.5 18l-5 1.5Z" />
    </svg>
  );
}

export function IconTrash({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M4.5 7h15" />
      <path d="M9.5 4h5" />
      <path d="M6.5 7l.8 11.5A1.8 1.8 0 0 0 9.1 20h5.8a1.8 1.8 0 0 0 1.8-1.5L17.5 7" />
      <path d="M10 11v5M14 11v5" />
    </svg>
  );
}

export function IconClock({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5v4.8l3.2 2" />
    </svg>
  );
}

export function IconCheck({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="m5.5 12.5 4.2 4.2L18.5 8" />
    </svg>
  );
}

export function IconVolume({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M11 5.5 6.5 9.5H3.5v5h3L11 18.5V5.5Z" />
      <path d="M15.2 9.2a4.5 4.5 0 0 1 0 5.6" />
      <path d="M18 6.8a8 8 0 0 1 0 10.4" />
    </svg>
  );
}

export function IconUserNote({ size = 17, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <rect x="4" y="4" width="16" height="16" rx="2.5" />
      <circle cx="12" cy="9.5" r="2.2" />
      <path d="M8.2 16.5c.8-1.9 2.2-2.8 3.8-2.8s3 .9 3.8 2.8" />
    </svg>
  );
}

export function IconFolder({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7.5Z" />
    </svg>
  );
}

export function IconChevronLeft({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="m14.5 6.5-5.5 5.5 5.5 5.5" />
    </svg>
  );
}

export function IconChevronRight({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="m9.5 6.5 5.5 5.5-5.5 5.5" />
    </svg>
  );
}

export function IconCopy({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" />
    </svg>
  );
}

export function IconSearch({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </svg>
  );
}

export function IconHistoryBack({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M4.5 10.5a7.5 7.5 0 1 1 2.2 6.2" />
      <path d="M4.5 5.5v5h5" />
    </svg>
  );
}

export function IconPlus({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function IconEyeOff({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M3 3l18 18" />
      <path d="M10.6 10.6a2.5 2.5 0 0 0 3.4 3.4" />
      <path d="M9.4 5.2A10.7 10.7 0 0 1 12 5c6 0 9.5 7 9.5 7a16.4 16.4 0 0 1-3.1 4.1" />
      <path d="M6.4 6.4C4 8.2 2.5 12 2.5 12s3.5 7 9.5 7a10 10 0 0 0 3.7-.7" />
    </svg>
  );
}

export function IconExpand({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M15 4h5v5M9 20H4v-5" />
      <path d="M20 4l-6.5 6.5M4 20l6.5-6.5" />
    </svg>
  );
}
