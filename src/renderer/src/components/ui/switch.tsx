// components/ui/switch.tsx
'use client'

import { useId, type ComponentPropsWithRef, type ReactNode } from 'react'

export type SwitchProps = Omit<ComponentPropsWithRef<'input'>, 'type' | 'size' | 'role'> & {
  label?: ReactNode
  description?: ReactNode
  placement?: 'start' | 'end'
  size?: 'sm' | 'md'
}

export function Switch({
  label,
  description,
  placement = 'start',
  size = 'md',
  className,
  id,
  disabled,
  ref,
  'aria-describedby': describedBy,
  ...rest
}: SwitchProps) {
  const autoId = useId()
  const inputId = id ?? `${autoId}-input`
  const descId = `${autoId}-desc`

  return (
    <div
      className={['ui-sw', className].filter(Boolean).join(' ')}
      data-placement={placement === 'end' ? 'end' : 'start'}
      data-size={size === 'sm' ? 'sm' : 'md'}
      data-disabled={disabled || undefined}
    >
      <style href="ui-switch" precedence="default">
        {css}
      </style>
      <label className="ui-sw__row" htmlFor={inputId}>
        <span className="ui-sw__control">
          <input
            {...rest}
            ref={ref}
            id={inputId}
            type="checkbox"
            role="switch"
            className="ui-sw__input"
            disabled={disabled}
            aria-describedby={
              [describedBy, description ? descId : null].filter(Boolean).join(' ') || undefined
            }
          />
          <span className="ui-sw__track" aria-hidden="true">
            <span className="ui-sw__thumb" />
          </span>
        </span>
        {(label != null || description != null) && (
          <span className="ui-sw__text">
            {label != null && <span className="ui-sw__label">{label}</span>}
            {description != null && (
              <span className="ui-sw__desc" id={descId}>
                {description}
              </span>
            )}
          </span>
        )}
      </label>
    </div>
  )
}

const css = /* css */ `
.ui-sw {
  --ui-sw-ink: var(--aui-ink, #171717);
  --ui-sw-subtle: var(--aui-muted, #71717a);
  --ui-sw-off: #e2e2e6;
  --ui-sw-off-hover: #d4d4d8;
  --ui-sw-on: var(--aui-info, #2456d6);
  --ui-sw-on-hover: #1d4ed8;
  --ui-sw-thumb: #ffffff;
  --ui-sw-thumb-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
  --ui-sw-focus: var(--aui-focus, rgba(36, 86, 214, 0.5));
  --ui-sw-ease: cubic-bezier(0.22, 1, 0.36, 1);

  --w: 34px;
  --h: 20px;

  min-width: 0;
  font-family: var(--aui-font, "Inter Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif);
  font-size: 13.5px;
  line-height: 20px;
  color: var(--ui-sw-ink);
  -webkit-font-smoothing: antialiased;
}
.ui-sw[data-size="sm"] { --w: 28px; --h: 16px; }
.ui-sw__row { display: flex; align-items: flex-start; gap: 10px; min-width: 0; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.ui-sw[data-placement="end"] .ui-sw__row { flex-direction: row-reverse; justify-content: space-between; gap: 16px; }
.ui-sw[data-disabled] .ui-sw__row { cursor: not-allowed; opacity: 0.5; }
.ui-sw__control { position: relative; display: grid; flex: none; place-items: center; height: max(var(--h), 20px); }
.ui-sw__input { position: absolute; inset: -6px; width: calc(100% + 12px); height: calc(100% + 12px); margin: 0; opacity: 0; cursor: inherit; }
.ui-sw__track {
  position: relative;
  display: block;
  width: var(--w);
  height: var(--h);
  border-radius: 999px;
  background: var(--ui-sw-off);
  pointer-events: none;
  transition: background-color 200ms ease;
}
.ui-sw__thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: calc(var(--h) - 4px);
  height: calc(var(--h) - 4px);
  border-radius: 999px;
  background: var(--ui-sw-thumb);
  box-shadow: var(--ui-sw-thumb-shadow);
  transition: transform 260ms var(--ui-sw-ease), width 160ms var(--ui-sw-ease);
}
.ui-sw__row:hover .ui-sw__input:not(:disabled):not(:checked) + .ui-sw__track { background: var(--ui-sw-off-hover); }
.ui-sw__input:checked + .ui-sw__track { background: var(--ui-sw-on); }
.ui-sw__row:hover .ui-sw__input:not(:disabled):checked + .ui-sw__track { background: var(--ui-sw-on-hover); }
.ui-sw__input:checked + .ui-sw__track .ui-sw__thumb { transform: translateX(calc(var(--w) - var(--h))); }
.ui-sw__input:active:not(:disabled) + .ui-sw__track .ui-sw__thumb { width: calc(var(--h) + 1px); }
.ui-sw__input:active:not(:disabled):checked + .ui-sw__track .ui-sw__thumb { transform: translateX(calc(var(--w) - var(--h) - 5px)); }
.ui-sw__input:focus-visible + .ui-sw__track { outline: 2px solid var(--ui-sw-focus); outline-offset: 2px; }
.ui-sw__text { display: grid; flex: 1; min-width: 0; }
.ui-sw__label { color: var(--ui-sw-ink); font-weight: 500; overflow-wrap: anywhere; }
.ui-sw__desc { margin-top: 2px; font-size: 12.5px; line-height: 17px; color: var(--ui-sw-subtle); overflow-wrap: anywhere; }
@media (prefers-reduced-motion: reduce) {
  .ui-sw__track, .ui-sw__thumb { transition-duration: 1ms; }
}
:where(.dark, [data-theme="dark"]) .ui-sw {
  --ui-sw-ink: var(--aui-ink, #ededef);
  --ui-sw-subtle: var(--aui-muted, #8f8f97);
  --ui-sw-off: #323238;
  --ui-sw-off-hover: #3e3e46;
  --ui-sw-on: #3b82f6;
  --ui-sw-on-hover: #60a5fa;
  --ui-sw-thumb: #ffffff;
  --ui-sw-focus: var(--aui-focus, rgba(96, 165, 250, 0.7));
}
`
