import type { SVGProps } from 'react'

/*
 * One authored icon set, 16px on a 1.6 stroke, round joins — close to the
 * line weight of Fireberry's own glyphs. Nothing is mirrored at runtime:
 * direction-bearing icons are drawn for Hebrew as they are (IconChevronBack
 * points right, which is "back" when reading right to left).
 */

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function Svg({ size = 16, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  )
}

export const IconCheck = (p: IconProps) => <Svg {...p}><path d="M3.5 8.5l3 3 6-7" /></Svg>
export const IconClose = (p: IconProps) => <Svg {...p}><path d="M4 4l8 8M12 4l-8 8" /></Svg>
export const IconChevronDown = (p: IconProps) => <Svg {...p}><path d="M4 6l4 4 4-4" /></Svg>
export const IconChevronBack = (p: IconProps) => <Svg {...p}><path d="M6 4l4 4-4 4" /></Svg>
export const IconMore = (p: IconProps) => (
  <Svg {...p} stroke="none" fill="currentColor">
    <circle cx="3.5" cy="8" r="1.3" /><circle cx="8" cy="8" r="1.3" /><circle cx="12.5" cy="8" r="1.3" />
  </Svg>
)
export const IconSend = (p: IconProps) => (
  <Svg {...p}><path d="M13.5 2.5L2.5 7l4.5 1.5M13.5 2.5L9 13.5 7 8.5M13.5 2.5L7 8.5" /></Svg>
)
export const IconChat = (p: IconProps) => (
  <Svg {...p}><path d="M8 2.2a5.8 5.8 0 0 0-5 8.75L2.3 13.7l2.85-.72A5.8 5.8 0 1 0 8 2.2z" /><path d="M5.9 6.2c.2 1.7 1.9 3.5 3.8 3.9l.8-.9 1.2.5" /></Svg>
)
export const IconSms = (p: IconProps) => (
  <Svg {...p}><rect x="2.3" y="2.8" width="11.4" height="8.4" rx="2" /><path d="M5 11.2v2.3l2.7-2.3M5 6.2h6M5 8.4h3.6" /></Svg>
)
export const IconMail = (p: IconProps) => (
  <Svg {...p}><rect x="2" y="3.5" width="12" height="9" rx="1.6" /><path d="M2.6 4.4L8 8.4l5.4-4" /></Svg>
)
export const IconLink = (p: IconProps) => (
  <Svg {...p}><path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.6.6" /><path d="M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.6-.6" /></Svg>
)
export const IconQr = (p: IconProps) => (
  <Svg {...p}>
    <rect x="2.5" y="2.5" width="4" height="4" rx=".6" /><rect x="9.5" y="2.5" width="4" height="4" rx=".6" />
    <rect x="2.5" y="9.5" width="4" height="4" rx=".6" /><path d="M9.5 9.5h1.5v1.5M13.5 9.5v1M9.5 13.5h4v-1.5M12 12v1.5" />
  </Svg>
)
export const IconUser = (p: IconProps) => (
  <Svg {...p}><circle cx="8" cy="5.6" r="2.6" /><path d="M2.8 13.6c.7-2.4 2.8-3.8 5.2-3.8s4.5 1.4 5.2 3.8" /></Svg>
)
export const IconBriefcase = (p: IconProps) => (
  <Svg {...p}><rect x="2" y="4.8" width="12" height="8.4" rx="1.5" /><path d="M5.8 4.8V3.6c0-.6.4-1 1-1h2.4c.6 0 1 .4 1 1v1.2M2 8.6h12" /></Svg>
)
export const IconDoc = (p: IconProps) => (
  <Svg {...p}><path d="M4 2h5.2L12.5 5.3V13a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z" /><path d="M9 2v3.5h3.5M5.5 8.5h5M5.5 11h3.2" /></Svg>
)
export const IconPdf = (p: IconProps) => (
  <Svg {...p}><path d="M4 2h5.2L12.5 5.3V13a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z" /><path d="M9 2v3.5h3.5" /><path d="M5.2 11.6c1.3-.7 3.6-3.2 3.1-4.6-.4-1.1-1.6.1-.7 1.6.8 1.3 2.2 2.5 3 2.2.7-.3-.8-1.1-2.9-.4-1.2.4-2.2.9-2.5 1.2z" strokeWidth={1.1} /></Svg>
)
export const IconNote = (p: IconProps) => (
  <Svg {...p}><path d="M3 2.5h10v8l-3 3H3z" /><path d="M10 13.5v-3h3M5.5 6h5M5.5 8.4h3.4" /></Svg>
)
export const IconRefresh = (p: IconProps) => (
  <Svg {...p}><path d="M13 3.5v3H10" /><path d="M12.6 6.5A5 5 0 1 0 13 9" /></Svg>
)
export const IconAlert = (p: IconProps) => (
  <Svg {...p}><path d="M8 2.3l6 10.6H2z" /><path d="M8 6.5v3M8 11.4v.1" /></Svg>
)
export const IconInfo = (p: IconProps) => (
  <Svg {...p}><circle cx="8" cy="8" r="5.8" /><path d="M8 7.3v3.6M8 5.1v.1" /></Svg>
)
export const IconLock = (p: IconProps) => (
  <Svg {...p}><rect x="3.3" y="7" width="9.4" height="6.6" rx="1.4" /><path d="M5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7" /></Svg>
)
export const IconExternal = (p: IconProps) => (
  <Svg {...p}><path d="M9 2.8h4.2V7M13 3L7.6 8.4M11.4 9.6V12a1.2 1.2 0 0 1-1.2 1.2H4A1.2 1.2 0 0 1 2.8 12V5.8A1.2 1.2 0 0 1 4 4.6h2.4" /></Svg>
)
export const IconPhone = (p: IconProps) => (
  <Svg {...p}><rect x="4.4" y="1.8" width="7.2" height="12.4" rx="1.6" /><path d="M7.2 12.1h1.6" /></Svg>
)
export const IconClock = (p: IconProps) => (
  <Svg {...p}><circle cx="8" cy="8" r="5.8" /><path d="M8 4.8V8l2.2 1.4" /></Svg>
)
export const IconEye = (p: IconProps) => (
  <Svg {...p}><path d="M1.8 8S4 3.8 8 3.8 14.2 8 14.2 8 12 12.2 8 12.2 1.8 8 1.8 8z" /><circle cx="8" cy="8" r="1.9" /></Svg>
)
export const IconPen = (p: IconProps) => (
  <Svg {...p}><path d="M10.6 2.6l2.8 2.8-7.4 7.4-3.3.5.5-3.3z" /><path d="M9.4 3.8l2.8 2.8" /></Svg>
)
export const IconCard = (p: IconProps) => (
  <Svg {...p}><rect x="2" y="3" width="12" height="10" rx="1.6" /><path d="M4.6 6.3h3M4.6 8.6h6.8M4.6 10.6h4.6" /></Svg>
)
export const IconPlus = (p: IconProps) => <Svg {...p}><path d="M8 3v10M3 8h10" /></Svg>
export const IconSearch = (p: IconProps) => (
  <Svg {...p}><circle cx="7" cy="7" r="4.3" /><path d="M10.2 10.2l3.3 3.3" /></Svg>
)
export const IconCopy = (p: IconProps) => (
  <Svg {...p}><rect x="5.2" y="5.2" width="8" height="8.6" rx="1.4" /><path d="M10.8 5.2V3.6a1.4 1.4 0 0 0-1.4-1.4H4.2a1.4 1.4 0 0 0-1.4 1.4v6.2a1.4 1.4 0 0 0 1.4 1.4h1" /></Svg>
)
export const IconSync = (p: IconProps) => (
  <Svg {...p}><path d="M12.8 6.2A5 5 0 0 0 3.6 5M3.2 9.8a5 5 0 0 0 9.2 1.2" /><path d="M3.4 2.6V5h2.4M12.6 13.4V11h-2.4" /></Svg>
)
export const IconKey = (p: IconProps) => (
  <Svg {...p}><circle cx="5.4" cy="10.6" r="2.8" /><path d="M7.4 8.6l5.6-5.6M11 4.6l1.6 1.6M9.4 6.2l1.2 1.2" /></Svg>
)
export const IconUsers = (p: IconProps) => (
  <Svg {...p}><circle cx="6" cy="5.6" r="2.3" /><path d="M1.8 13.2c.5-2.1 2.2-3.4 4.2-3.4s3.7 1.3 4.2 3.4" /><path d="M10.4 3.6a2.2 2.2 0 0 1 0 4.2M11.6 9.9c1.3.4 2.3 1.6 2.6 3.3" /></Svg>
)
export const IconSpark = (p: IconProps) => (
  <Svg {...p}><path d="M8 2.2v2.6M8 11.2v2.6M2.2 8h2.6M11.2 8h2.6M4 4l1.7 1.7M10.3 10.3L12 12M12 4l-1.7 1.7M5.7 10.3L4 12" /></Svg>
)
export const IconWand = (p: IconProps) => (
  <Svg {...p}><path d="M2.6 13.4l7.6-7.6M9 4.2l2.8 2.8" /><path d="M11.8 1.8v1.6M13.4 3.4H11.8M13.6 6.6v1M14.1 7.1h-1" /></Svg>
)
export const IconGrid = (p: IconProps) => (
  <Svg {...p}><rect x="2.4" y="2.4" width="4.4" height="4.4" rx="1" /><rect x="9.2" y="2.4" width="4.4" height="4.4" rx="1" /><rect x="2.4" y="9.2" width="4.4" height="4.4" rx="1" /><rect x="9.2" y="9.2" width="4.4" height="4.4" rx="1" /></Svg>
)
export const IconArrowSwap = (p: IconProps) => (
  <Svg {...p}><path d="M3 5.5h9.5L10 3M13 10.5H3.5L6 13" /></Svg>
)

/** Formy's asterisk mark (client/public/img/logo-square-color.png), drawn to its geometry. */
export function FormyMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M12 3.97v16.06M5.05 7.98l13.9 8.04M5.05 16.02l13.9-8.04"
        stroke="#039be5"
        strokeWidth="3.94"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  )
}
