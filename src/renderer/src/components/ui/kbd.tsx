// components/ui/kbd.tsx
'use client'

import { useSyncExternalStore, type ComponentPropsWithRef } from 'react'

export type KbdPlatform = 'mac' | 'other'

export type KbdProps = ComponentPropsWithRef<'kbd'> & {
  keys?: string | readonly string[]
  size?: 'sm' | 'md'
  platform?: KbdPlatform
}

export function Kbd({ keys, size = 'sm', platform, className, children, ...rest }: KbdProps) {
  const detected = usePlatform()
  const os = platform === 'mac' || platform === 'other' ? platform : detected
  const list =
    keys == null
      ? []
      : (typeof keys === 'string' ? [keys] : [...keys]).filter(
          (k) => typeof k === 'string' && k.trim() !== ''
        )
  const parts = list.map((k) => describe(k, os))
  if (!parts.length && (children == null || children === false || children === '')) return null

  return (
    <>
      <style href="ui-kbd" precedence="default">
        {css}
      </style>
      <kbd
        className={['ui-kbd', className].filter(Boolean).join(' ')}
        data-size={size === 'md' ? 'md' : 'sm'}
        data-os={os}
        {...rest}
      >
        {parts.length ? (
          <>
            <span className="ui-kbd__keys" aria-hidden="true">
              {parts.map((p, i) => (
                <span key={i} className="ui-kbd__key" data-glyph={p.glyph ? '' : undefined}>
                  {p.label}
                </span>
              ))}
            </span>
            <span className="ui-kbd__sr">{parts.map((p) => p.spoken).join(' ')}</span>
          </>
        ) : (
          children
        )}
      </kbd>
    </>
  )
}

type Named = { mac: string; other: string; spoken: [mac: string, other: string]; glyph?: boolean }

const NAMED: Record<string, Named> = {
  mod: { mac: '⌘', other: 'Ctrl', spoken: ['Command', 'Control'], glyph: true },
  cmd: { mac: '⌘', other: '⌘', spoken: ['Command', 'Command'], glyph: true },
  ctrl: { mac: '⌃', other: 'Ctrl', spoken: ['Control', 'Control'], glyph: true },
  alt: { mac: '⌥', other: 'Alt', spoken: ['Option', 'Alt'], glyph: true },
  shift: { mac: '⇧', other: 'Shift', spoken: ['Shift', 'Shift'], glyph: true },
  enter: { mac: '↵', other: 'Enter', spoken: ['Return', 'Enter'], glyph: true },
  esc: { mac: 'Esc', other: 'Esc', spoken: ['Escape', 'Escape'] },
  tab: { mac: 'Tab', other: 'Tab', spoken: ['Tab', 'Tab'] },
  space: { mac: 'Space', other: 'Space', spoken: ['Space', 'Space'] },
  backspace: { mac: '⌫', other: 'Backspace', spoken: ['Delete', 'Backspace'], glyph: true },
  delete: { mac: '⌦', other: 'Del', spoken: ['Forward delete', 'Delete'], glyph: true },
  up: { mac: '↑', other: '↑', spoken: ['Up arrow', 'Up arrow'], glyph: true },
  down: { mac: '↓', other: '↓', spoken: ['Down arrow', 'Down arrow'], glyph: true },
  left: { mac: '←', other: '←', spoken: ['Left arrow', 'Left arrow'], glyph: true },
  right: { mac: '→', other: '→', spoken: ['Right arrow', 'Right arrow'], glyph: true },
  pageup: { mac: 'PgUp', other: 'PgUp', spoken: ['Page up', 'Page up'] },
  pagedown: { mac: 'PgDn', other: 'PgDn', spoken: ['Page down', 'Page down'] },
  home: { mac: 'Home', other: 'Home', spoken: ['Home', 'Home'] },
  end: { mac: 'End', other: 'End', spoken: ['End', 'End'] }
}

const ALIAS: Record<string, string> = {
  command: 'cmd',
  meta: 'cmd',
  '⌘': 'cmd',
  control: 'ctrl',
  option: 'alt',
  opt: 'alt',
  return: 'enter',
  escape: 'esc',
  del: 'delete',
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  pgup: 'pageup',
  pgdn: 'pagedown'
}

const SPOKEN: Record<string, string> = {
  '.': 'Period',
  ',': 'Comma',
  '/': 'Slash',
  '\\': 'Backslash',
  '?': 'Question mark',
  '[': 'Left bracket',
  ']': 'Right bracket',
  '-': 'Minus',
  '+': 'Plus',
  '=': 'Equals',
  ';': 'Semicolon',
  "'": 'Quote',
  '`': 'Backtick'
}

const describe = (raw: string, os: KbdPlatform) => {
  const key = raw.trim()
  const id = ALIAS[key.toLowerCase()] ?? key.toLowerCase()
  const named = NAMED[id]
  if (named) {
    const mac = os === 'mac'
    const label = mac ? named.mac : named.other
    return { label, spoken: named.spoken[mac ? 0 : 1], glyph: !!named.glyph && label.length === 1 }
  }
  const label = key.length === 1 ? key.toUpperCase() : key
  return { label, spoken: SPOKEN[key] ?? label, glyph: false }
}

const noop = () => () => {}
const isMac = () => {
  if (typeof navigator === 'undefined') return false
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
  return /mac|iphone|ipad|ipod/i.test(
    nav.userAgentData?.platform || nav.platform || nav.userAgent || ''
  )
}
const usePlatform = (): KbdPlatform =>
  useSyncExternalStore(noop, isMac, () => false) ? 'mac' : 'other'

const css = /* css */ `
.ui-kbd {
  --ui-kbd-bg: var(--aui-surface, #ffffff);
  --ui-kbd-ink: var(--aui-muted, #616161);
  --ui-kbd-line: var(--aui-border, #e3e3e3);
  --ui-kbd-depth: rgba(0, 0, 0, 0.1);
  --h: 18px;
  --pad: 5px;

  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  min-width: var(--h);
  height: var(--h);
  margin: 0;
  padding: 0 var(--pad);
  border-radius: calc(var(--aui-radius-sm, 7px) - 2px);
  background: var(--ui-kbd-bg);
  box-shadow: inset 0 0 0 1px var(--ui-kbd-line), inset 0 -1px 0 var(--ui-kbd-depth);
  color: var(--ui-kbd-ink);
  font-family: var(--aui-font, "Inter Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif);
  font-size: 11px;
  font-weight: 500;
  font-style: normal;
  line-height: 1;
  letter-spacing: 0.02em;
  white-space: nowrap;
  vertical-align: middle;
  font-variant-numeric: tabular-nums;
  -webkit-font-smoothing: antialiased;
  user-select: none;
}
.ui-kbd[data-size="md"] {
  --h: 22px;
  --pad: 6px;
  border-radius: calc(var(--aui-radius-sm, 7px) - 1px);
  font-size: 12px;
}
.ui-kbd__keys {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  direction: ltr;
  unicode-bidi: isolate;
  translate: 0 -0.5px;
}
.ui-kbd[data-os="other"] .ui-kbd__keys { gap: 3px; }
.ui-kbd__key[data-glyph] { font-size: 1.05em; }
.ui-kbd__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
.ui-kbd:has(.ui-kbd__sr) { position: relative; }
@media (forced-colors: active) {
  .ui-kbd { border: 1px solid CanvasText; }
}
:where(.dark, [data-theme="dark"]) .ui-kbd {
  --ui-kbd-bg: var(--aui-surface, #232326);
  --ui-kbd-ink: var(--aui-muted, #a1a1a6);
  --ui-kbd-line: var(--aui-border, rgba(255, 255, 255, 0.1));
  --ui-kbd-depth: rgba(0, 0, 0, 0.35);
}
`
