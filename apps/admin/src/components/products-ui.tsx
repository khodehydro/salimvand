import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { formatGroupedPersian, formatPersianNumber } from '@salimvand/shared';

/** Single unified stroke-based icon set for the entire Products & Inventory
 *  workspace — identical 24×24 grid, 1.75 stroke width, round joins/caps. */
export type PwIconName =
  | 'plus'
  | 'play'
  | 'search'
  | 'x'
  | 'chevron-down'
  | 'chevron-left'
  | 'chevron-right'
  | 'price-tag'
  | 'percent'
  | 'hash'
  | 'trend-up'
  | 'trend-down'
  | 'package'
  | 'warehouse'
  | 'alert'
  | 'layers'
  | 'filter'
  | 'folder'
  | 'award'
  | 'check'
  | 'edit'
  | 'clipboard'
  | 'barcode'
  | 'send'
  | 'trash'
  | 'download'
  | 'upload'
  | 'refresh'
  | 'more'
  | 'box'
  | 'basket'
  | 'sparkles'
  | 'info'
  | 'check-circle'
  | 'building'
  | 'sliders'
  | 'eye'
  | 'eye-off'
  | 'arrow-up'
  | 'arrow-down'
  | 'arrow-right'
  | 'arrow-left'
  | 'receipt'
  | 'wallet'
  | 'credit-card'
  | 'bank'
  | 'cash'
  | 'calendar'
  | 'user'
  | 'user-plus'
  | 'phone'
  | 'link'
  | 'qr'
  | 'printer'
  | 'return'
  | 'ban'
  | 'sms'
  | 'copy'
  | 'external-link'
  | 'camera'
  | 'map-pin'
  | 'store'
  | 'minus'
  | 'clock'
  | 'history'
  | 'image'
  | 'grid'
  | 'list'
  | 'sort'
  | 'file-text'
  | 'share'
  | 'chart'
  | 'pie-chart'
  | 'shield'
  | 'bell'
  | 'truck'
  | 'database'
  | 'server'
  | 'file-spreadsheet'
  | 'bolt'
  | 'activity'
  | 'phone-call'
  | 'external-arrow'
  | 'megaphone'
  | 'key'
  | 'check-square'
  | 'settings'
  | 'globe'
  | 'navigation'
  | 'lock'
  | 'sun'
  | 'moon'
  | 'alert-circle';

const ICON_PATHS: Record<PwIconName, ReactNode> = {
  plus: <path d="M12 5v14M5 12h14" />,
  play: <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8" />
    </>
  ),
  x: <path d="M18 6 6 18M6 6l12 12" />,
  'chevron-down': <path d="m6 9 6 6 6-6" />,
  'chevron-left': <path d="m15 18-6-6 6-6" />,
  'chevron-right': <path d="m9 18 6-6-6-6" />,
  'price-tag': (
    <>
      <path d="M12 2H5a2 2 0 0 0-2 2v7l9.3 9.3a2 2 0 0 0 2.8 0l6.2-6.2a2 2 0 0 0 0-2.8L12 2Z" />
      <circle cx="7.5" cy="7.5" r="1.2" />
    </>
  ),
  percent: (
    <>
      <path d="M19 5 5 19" />
      <circle cx="7.5" cy="7.5" r="2.5" />
      <circle cx="16.5" cy="16.5" r="2.5" />
    </>
  ),
  hash: (
    <>
      <path d="M5 9h14M5 15h14M10 3 8 21M16 3l-2 18" />
    </>
  ),
  'trend-up': (
    <>
      <path d="m3 17 6-6 4 4 7-7" />
      <path d="M14 8h6v6" />
    </>
  ),
  'trend-down': (
    <>
      <path d="m3 7 6 6 4-4 7 7" />
      <path d="M14 16h6v-6" />
    </>
  ),
  package: (
    <>
      <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
      <path d="m4 7.5 8 4.5 8-4.5M12 12v9" />
    </>
  ),
  warehouse: (
    <>
      <path d="M3 21V9l9-5 9 5v12" />
      <path d="M7 21V12h10v9M10 21v-5h4v5" />
    </>
  ),
  alert: (
    <>
      <path d="M10.3 3.8 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4M12 17h.01" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 12 9 5 9-5M3 16.5l9 5 9-5" />
    </>
  ),
  filter: (
    <>
      <path d="M4 6h16M7 12h10M10 18h4" />
    </>
  ),
  folder: (
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
  ),
  award: (
    <>
      <circle cx="12" cy="9" r="5" />
      <path d="m8.5 13.5-1.5 7 5-2.5 5 2.5-1.5-7" />
    </>
  ),
  check: <path d="m5 12 4.5 4.5L19 7" />,
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5Z" />
    </>
  ),
  clipboard: (
    <>
      <rect x="8" y="3" width="8" height="4" rx="1" />
      <path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2" />
      <path d="M9 12h6M9 16h4" />
    </>
  ),
  barcode: (
    <>
      <path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2" />
      <path d="M8 8v8M12 8v8M16 8v8" />
    </>
  ),
  send: (
    <>
      <path d="m22 2-7 20-4-9-9-4 20-7Z" />
      <path d="M22 2 11 13" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M10 11v6M14 11v6" />
      <path d="M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v12M7 10l5 5 5-5" />
      <path d="M4 19h16" />
    </>
  ),
  upload: (
    <>
      <path d="M12 15V3M7 8l5-5 5 5" />
      <path d="M4 19h16" />
    </>
  ),
  refresh: (
    <>
      <path d="M21 12a9 9 0 0 1-15.5 6.3L3 16" />
      <path d="M3 12a9 9 0 0 1 15.5-6.3L21 8" />
      <path d="M3 21v-5h5M21 3v5h-5" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="19" cy="12" r="1.5" />
    </>
  ),
  box: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 10h18M10 4v16" />
    </>
  ),
  basket: (
    <>
      <path d="M4 10h16l-1.5 9a2 2 0 0 1-2 1.5h-9a2 2 0 0 1-2-1.5L4 10Z" />
      <path d="m8 10 2.5-6M16 10l-2.5-6" />
    </>
  ),
  sparkles: (
    <>
      <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3Z" />
      <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 16v-4M12 8h.01" />
    </>
  ),
  'check-circle': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12 2.5 2.5 4.5-4.5" />
    </>
  ),
  building: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-5h4v5" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 6h7M15 6h5M4 12h3M11 12h9M4 18h11M19 18h1" />
      <circle cx="13" cy="6" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="17" cy="18" r="2" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  'eye-off': (
    <>
      <path d="M10.6 6.2A9.8 9.8 0 0 1 12 6c6.5 0 10 6 10 6a16.8 16.8 0 0 1-3.1 3.7M6.4 6.6A16.4 16.4 0 0 0 2 12s3.5 6 10 6a9.7 9.7 0 0 0 4.2-.9" />
      <path d="M3 3l18 18" />
    </>
  ),
  'arrow-up': <path d="M12 19V5M5 12l7-7 7 7" />,
  'arrow-down': <path d="M12 5v14M5 12l7 7 7-7" />,
  'arrow-left': <path d="M19 12H5m7-7-7 7 7 7" />,
  'arrow-right': <path d="M5 12h14M12 5l7 7-7 7" />,
  receipt: (
    <>
      <path d="M6 3h12a1 1 0 0 1 1 1v17l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21V4a1 1 0 0 1 1-1Z" />
      <path d="M9 8h6M9 12h6M9 16h4" />
    </>
  ),
  wallet: (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
      <path d="M16 12h4v3h-4a1.5 1.5 0 0 1 0-3Z" />
    </>
  ),
  'credit-card': (
    <>
      <rect x="2.5" y="5" width="19" height="14" rx="2" />
      <path d="M2.5 10h19M6 15h4" />
    </>
  ),
  bank: (
    <>
      <path d="m3 10 9-6 9 6M4 10h16M6 10v7M10 10v7M14 10v7M18 10v7M3 20h18" />
    </>
  ),
  cash: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M6 12h.01M18 12h.01" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="4.5" width="18" height="16" rx="2" />
      <path d="M16 2.5v4M8 2.5v4M3 10h18" />
    </>
  ),
  user: (
    <>
      <path d="M19 20v-1.5a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4V20" />
      <circle cx="12" cy="7.5" r="3.5" />
    </>
  ),
  'user-plus': (
    <>
      <path d="M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20" />
      <circle cx="9.5" cy="7.5" r="3.5" />
      <path d="M19 8v6M16 11h6" />
    </>
  ),
  phone: (
    <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.1-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.8 2Z" />
  ),
  link: (
    <>
      <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
      <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
    </>
  ),
  qr: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <path d="M14 14h3v3h-3zM20 14v3M14 20h7" />
    </>
  ),
  printer: (
    <>
      <path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="7" rx="1" />
    </>
  ),
  return: (
    <>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </>
  ),
  ban: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m5.7 5.7 12.6 12.6" />
    </>
  ),
  sms: (
    <>
      <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l2.2-2.2A8.5 8.5 0 1 1 21 11.5Z" />
      <path d="M9 11h7M9 14h4" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </>
  ),
  'external-link': (
    <>
      <path d="M14 4h6v6M10 14 20 4" />
      <path d="M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5" />
    </>
  ),
  camera: (
    <>
      <path d="M3 8a2 2 0 0 1 2-2h2.5l1.2-2h6.6l1.2 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8Z" />
      <circle cx="12" cy="12.5" r="3.2" />
    </>
  ),
  'map-pin': (
    <>
      <path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.8" />
    </>
  ),
  store: (
    <>
      <path d="M3 9l1.5-5h15L21 9M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />
      <path d="M5 12v8h14v-8M10 20v-5h4v5" />
    </>
  ),
  minus: <path d="M5 12h14" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.8" />
      <path d="m21 15-5-5-8 8" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  list: (
    <>
      <path d="M8 6h13M8 12h13M8 18h13" />
      <circle cx="4" cy="6" r="1" />
      <circle cx="4" cy="12" r="1" />
      <circle cx="4" cy="18" r="1" />
    </>
  ),
  sort: (
    <>
      <path d="M7 20V4m0 0-3 3m3-3 3 3" />
      <path d="M17 4v16m0 0 3-3m-3 3-3-3" />
    </>
  ),
  'file-text': (
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-6-4Z" />
      <path d="M14 3v4h4M8 12h8M8 16h6" />
    </>
  ),
  share: (
    <>
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
    </>
  ),
  history: (
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5M12 7v5l3 2" />
    </>
  ),
  chart: (
    <>
      <path d="M4 20V10M10 20V4M16 20v-7M21 20H3" />
    </>
  ),
  'pie-chart': (
    <>
      <path d="M21.2 15.9A10 10 0 1 1 8.1 2.8" />
      <path d="M12 2a10 10 0 0 1 10 10H12V2Z" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 4.5 6v6c0 5 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.5 7.5-9.5V6L12 3Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.7 21a2 2 0 0 1-3.4 0" />
    </>
  ),
  truck: (
    <>
      <path d="M3 6h11v10H3zM14 10h4l3 3v3h-7" />
      <circle cx="7.5" cy="18.5" r="2" />
      <circle cx="17.5" cy="18.5" r="2" />
    </>
  ),
  database: (
    <>
      <ellipse cx="12" cy="5" rx="8" ry="3" />
      <path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5" />
      <path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
    </>
  ),
  server: (
    <>
      <rect x="3" y="4" width="18" height="7" rx="2" />
      <rect x="3" y="13" width="18" height="7" rx="2" />
      <path d="M7 7.5h.01M7 16.5h.01" />
    </>
  ),
  'file-spreadsheet': (
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-6-4Z" />
      <path d="M14 3v4h4M8 11h8M8 15h8M11 11v7" />
    </>
  ),
  bolt: (
    <>
      <path d="m13 2-9 12h7l-1 8 9-12h-7l1-8Z" />
    </>
  ),
  activity: (
    <>
      <path d="M3 12h4l3-8 4 16 3-8h4" />
    </>
  ),
  'phone-call': (
    <>
      <path d="M15.1 5a4 4 0 0 1 3.9 3.9M15.5 2A7.5 7.5 0 0 1 22 8.5" />
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.1-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.8 2Z" />
    </>
  ),
  'external-arrow': (
    <>
      <path d="M7 17 17 7M8 7h9v9" />
    </>
  ),
  megaphone: (
    <>
      <path d="M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1Z" />
      <path d="M15 9a3.5 3.5 0 0 1 0 6M18 6a7.5 7.5 0 0 1 0 12" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15" r="4" />
      <path d="m10.8 12.2 8.2-8.2M16 7l2 2M13 10l2 2" />
    </>
  ),
  'check-square': (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="m8.5 12 2.5 2.5 4.5-4.5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </>
  ),
  moon: <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />,
  'alert-circle': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4M12 16h.01" />
    </>
  ),
  navigation: (
    <>
      <polygon points="3 11 22 2 13 21 11 13 3 11" />
    </>
  ),
};

export function PwIcon({
  name,
  size = 16,
  className = '',
}: {
  name: PwIconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={`pw-icon ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

export type PwButtonVariant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger' | 'danger-ghost';
export type PwButtonSize = 'md' | 'sm' | 'xs';

export function PwButton({
  variant = 'secondary',
  size = 'md',
  icon,
  iconEnd,
  children,
  className = '',
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: PwButtonVariant;
  size?: PwButtonSize;
  icon?: PwIconName;
  iconEnd?: PwIconName;
}) {
  return (
    <button
      type={type}
      className={`pw-btn pw-btn--${variant} pw-btn--${size} ${className}`.trim()}
      {...rest}
    >
      {icon && <PwIcon name={icon} size={size === 'xs' ? 13 : size === 'sm' ? 14 : 16} />}
      {children != null && <span>{children}</span>}
      {iconEnd && <PwIcon name={iconEnd} size={size === 'xs' ? 12 : 14} />}
    </button>
  );
}

export function PwIconButton({
  icon,
  label,
  tone = 'default',
  size = 'sm',
  className = '',
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: PwIconName;
  label: string;
  tone?: 'default' | 'danger';
  size?: 'sm' | 'xs';
}) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`pw-icon-btn pw-icon-btn--${tone} pw-icon-btn--${size} ${className}`.trim()}
      {...rest}
    >
      <PwIcon name={icon} size={size === 'xs' ? 13 : 15} />
    </button>
  );
}

export type PwTone = 'neutral' | 'brand' | 'ok' | 'warn' | 'danger';

export function PwBadge({
  tone = 'neutral',
  icon,
  dot = false,
  children,
  className = '',
  title,
}: {
  tone?: PwTone;
  icon?: PwIconName;
  dot?: boolean;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span className={`pw-badge pw-badge--${tone} ${className}`.trim()} title={title}>
      {dot && <i className="pw-badge-dot" aria-hidden="true" />}
      {icon && <PwIcon name={icon} size={12} />}
      <span>{children}</span>
    </span>
  );
}

export function PwSegmented<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  size = 'md',
}: {
  value: T;
  onChange: (next: T) => void;
  options: ReadonlyArray<{ value: T; label: ReactNode; icon?: PwIconName; tone?: 'ok' | 'danger' }>;
  ariaLabel?: string;
  size?: 'md' | 'sm';
}) {
  return (
    <div className={`pw-seg pw-seg--${size}`} role="tablist" aria-label={ariaLabel}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={`pw-seg-btn ${active ? 'is-active' : ''} ${opt.tone ? `is-${opt.tone}` : ''}`.trim()}
            onClick={() => onChange(opt.value)}
          >
            {opt.icon && <PwIcon name={opt.icon} size={size === 'sm' ? 13 : 15} />}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function PwSwitch({
  checked,
  onChange,
  labelOn,
  labelOff,
  disabled = false,
  ariaLabel,
}: {
  checked: boolean;
  onChange: () => void;
  labelOn: string;
  labelOff: string;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel ?? (checked ? labelOn : labelOff)}
      disabled={disabled}
      onClick={() => onChange()}
      className={`pw-switch ${checked ? 'is-on' : ''}`.trim()}
    >
      <span className="pw-switch-track" aria-hidden="true">
        <i />
      </span>
      <span className="pw-switch-label">{checked ? labelOn : labelOff}</span>
    </button>
  );
}

export function PwKpiCard({
  icon,
  tone = 'brand',
  label,
  value,
  hint,
  alert = false,
  active = false,
  onClick,
}: {
  icon: PwIconName;
  tone?: PwTone;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  alert?: boolean;
  active?: boolean;
  onClick?: () => void;
}) {
  const Tag = onClick ? 'button' : 'article';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`pw-kpi ${alert ? 'is-alert' : ''} ${active ? 'is-active' : ''} ${onClick ? 'is-clickable' : ''}`.trim()}
    >
      <span className={`pw-kpi-icon pw-kpi-icon--${tone}`}>
        <PwIcon name={icon} size={18} />
      </span>
      <span className="pw-kpi-body">
        <small>{label}</small>
        <strong>{value}</strong>
        {hint != null && <em>{hint}</em>}
      </span>
    </Tag>
  );
}

/** Persian decimal parser: accepts Persian/Arabic/ASCII digits and `٫` / `.` / `,` / `/` decimal marks. */
export function parsePersianDecimal(raw: string): string {
  const cleaned = String(raw ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^0-9.,٫/]/g, '')
    .replace(/[,٫/]/g, '.');
  if (!cleaned) return '';
  const parts = cleaned.split('.');
  if (parts.length === 1) return parts[0].replace(/^0+(?=\d)/, '');
  const intPart = parts[0].replace(/^0+(?=\d)/, '') || '0';
  const decPart = parts.slice(1).join('').slice(0, 2);
  return `${intPart}.${decPart}`;
}

/** Formats an ASCII decimal string into Persian digits using `٫`. */
export function formatPersianDecimal(plain: string): string {
  if (!plain) return '';
  const [intPart, decPart] = plain.split('.');
  const faInt = formatPersianNumber(intPart || '0');
  return decPart !== undefined ? `${faInt}٫${formatPersianNumber(decPart)}` : faInt;
}

export function formatSignedPersianRial(delta: number): string {
  if (delta === 0) return 'بدون تغییر';
  const sign = delta > 0 ? '+' : '−';
  return `${sign}${formatGroupedPersian(Math.abs(delta))} ریال`;
}

export function formatSignedPersianPercent(pct: number): string {
  if (pct === 0) return '۰٪';
  const sign = pct > 0 ? '+' : '−';
  const abs = Math.abs(pct);
  const formatted = Number.isInteger(abs)
    ? formatPersianNumber(abs)
    : formatPersianDecimal(String(Math.round(abs * 10) / 10));
  return `${sign}${formatted}٪`;
}

export function PwModalBackdrop({
  onClose,
  closeDisabled = false,
  children,
}: {
  onClose: () => void;
  closeDisabled?: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !closeDisabled) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, closeDisabled]);

  return (
    <div
      className="modal-backdrop pw-modal-backdrop"
      role="presentation"
      onClick={() => {
        if (!closeDisabled) onClose();
      }}
    >
      {children}
    </div>
  );
}
