/*
 * Icons from Lucide (https://lucide.dev), copied as SVG nodes from lucide-icons/lucide `icons/*.svg`.
 *
 * ISC License
 *
 * Copyright (c) 2026 Lucide Icons and Contributors
 *
 * Permission to use, copy, modify, and/or distribute this software for any
 * purpose with or without fee is hereby granted, provided that the above
 * copyright notice and this permission notice appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
 * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
 * ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
 * ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
 * OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 */
import { createElement } from 'react';

type IconNode = ReadonlyArray<readonly ['path' | 'circle' | 'rect', Readonly<Record<string, string>>]>;

// npm is not available in this environment, so lucide-react is not installed; these are the same nodes it renders.
const ICONS = {
  Images: [
    ['path', { d: 'm22 11-1.296-1.296a2.4 2.4 0 0 0-3.408 0L11 16' }],
    ['path', { d: 'M4 8a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2' }],
    ['circle', { cx: '13', cy: '7', r: '1', fill: 'currentColor' }],
    ['rect', { x: '8', y: '2', width: '14', height: '14', rx: '2' }],
  ],
  GalleryHorizontalEnd: [
    ['path', { d: 'M2 7v10' }],
    ['path', { d: 'M6 5v14' }],
    ['rect', { width: '12', height: '18', x: '10', y: '3', rx: '2' }],
  ],
  Settings2: [
    ['path', { d: 'M14 17H5' }],
    ['path', { d: 'M19 7h-9' }],
    ['circle', { cx: '17', cy: '17', r: '3' }],
    ['circle', { cx: '7', cy: '7', r: '3' }],
  ],
  PencilRuler: [
    ['path', { d: 'M13 7 8.7 2.7a2.41 2.41 0 0 0-3.4 0L2.7 5.3a2.41 2.41 0 0 0 0 3.4L7 13' }],
    ['path', { d: 'm8 6 2-2' }],
    ['path', { d: 'm18 16 2-2' }],
    ['path', { d: 'm17 11 4.3 4.3c.94.94.94 2.46 0 3.4l-2.6 2.6c-.94.94-2.46.94-3.4 0L11 17' }],
    ['path', { d: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z' }],
    ['path', { d: 'm15 5 4 4' }],
  ],
  Box: [
    ['path', { d: 'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z' }],
    ['path', { d: 'm3.3 7 8.7 5 8.7-5' }],
    ['path', { d: 'M12 22V12' }],
  ],
  Route: [
    ['path', { d: 'M9 5h8.5a1 1 0 0 1 0 7h-11a1 1 0 0 0 0 7H15' }],
    ['circle', { cx: '18', cy: '19', r: '3' }],
    ['circle', { cx: '6', cy: '5', r: '3' }],
  ],
  ChartNoAxesCombined: [
    ['path', { d: 'M12 16v5' }],
    ['path', { d: 'M16 14.639V21' }],
    ['path', { d: 'M20 10.656V21' }],
    ['path', { d: 'm22 3-8.646 8.646a.5.5 0 0 1-.708 0L9.354 8.354a.5.5 0 0 0-.707 0L2 15' }],
    ['path', { d: 'M4 18.463V21' }],
    ['path', { d: 'M8 14.656V21' }],
  ],
  FileDown: [
    ['path', { d: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z' }],
    ['path', { d: 'M14 2v5a1 1 0 0 0 1 1h5' }],
    ['path', { d: 'M12 18v-6' }],
    ['path', { d: 'm9 15 3 3 3-3' }],
  ],
} as const satisfies Record<string, IconNode>;

export type IconName = keyof typeof ICONS;

/**
 * An outline Lucide icon. Like lucide-react's `absoluteStrokeWidth`, `strokeWidth` is in CSS pixels at any `size`.
 * Decorative: the control around it carries the name.
 */
export function Icon({ name, size = 20, strokeWidth = 1.75, className }: { name: IconName; size?: number; strokeWidth?: number; className?: string }) {
  return <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={strokeWidth * 24 / size} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" focusable="false" data-icon={name}>
    {ICONS[name].map(([tag, attributes], index) => createElement(tag, { key: index, ...attributes }))}
  </svg>;
}
