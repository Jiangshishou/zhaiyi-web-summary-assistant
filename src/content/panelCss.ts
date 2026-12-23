const FLOATING_DOCK_ENTER_MS = 200;
const FLOATING_DOCK_ACTION_STAGGER_MS = 28;
const SETTINGS_ENTER_MS = 220;
export const SETTINGS_EXIT_MS = 120;
export const SOURCE_TEXT_VIEW_ENTER_MS = 220;
export const SOURCE_TEXT_VIEW_EXIT_MS = 120;
export const STREAM_NODE_ENTER_MS = 160;

export const panelCss = `
  :host {
    display: none;
    width: min(390px, calc(100vw - 36px));
    min-width: min(300px, calc(100vw - 24px));
    max-width: 600px;
    height: calc(100vh * 0.9);
    min-height: 400px;
    max-height: calc(100vh - 40px);
    color-scheme: light dark;
    --rail-x: 20px;
    --radius-panel: 44px;
    --radius-card: 30px;
    --radius-control: 24px;
    --radius-menu: 22px;
    --radius-menu-option: calc(var(--radius-menu) - 6px);
    --radius-block: 12px;
    --radius-inline: 6px;
    --radius-settings-card: 24px;
    --radius-settings-control: 10px;
    --settings-segmented-pad: 3px;
    --settings-segmented-thumb: calc(var(--radius-settings-control) - var(--settings-segmented-pad));
    --settings-select-menu-pad: 6px;
    --radius-settings-menu: 22px;
    --radius-settings-menu-option: calc(var(--radius-settings-menu) - var(--settings-select-menu-pad));
    --radius-settings-icon: 8px;
    --settings-input-inset-pad: 4px;
    --radius-settings-input-icon: calc(var(--radius-settings-control) - var(--settings-input-inset-pad));
    --radius-settings-popover: 22px;
    --settings-popover-pad: 6px;
    --radius-settings-popover-item: calc(var(--radius-settings-popover) - var(--settings-popover-pad));
    --radius-settings-popover-item-icon: calc(var(--radius-settings-popover-item) - 3px);
    --ym-ease-out: cubic-bezier(0.23, 1, 0.32, 1);
    --ym-ease-in: cubic-bezier(0.4, 0, 1, 1);
    --ym-ease-in-out: cubic-bezier(0.42, 0, 0.58, 1);
    --ym-ease-spring-soft: cubic-bezier(0.2, 1.32, 0.35, 1);
    --ym-ease-overshoot: cubic-bezier(0.34, 1.32, 0.64, 1);
    --duration-opacity-fast: 90ms;
    --duration-exit: 120ms;
    --duration-fast: 150ms;
    --duration-base: 200ms;
    --duration-tooltip-delay: 260ms;
    --ym-font-sans: "苹方-简", "PingFang SC", "Source Han Sans CN", "Source Han Sans SC", "Noto Sans CJK SC", "思源黑体 CN", "思源黑体 SC", "思源黑体", -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", ui-sans-serif, system-ui, sans-serif;
    --fs-xs: 12px;
    --fs-s: 13px;
    --fs-m: 14px;
    --fs-l: 16px;
    font-family: var(--ym-font-sans);
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    -webkit-tap-highlight-color: transparent;
    --bg: #201d1b;
    --bg-elevated: #292522;
    --text: #efeae4;
    --muted: #ada69f;
    --soft: #948b83;
    --border: #3b3532;
    --danger: #c97b6b;
    --accent: #6ba8b0;
    --accent-ink: #b9dfe4;
    --line-a: #5fb9c2;
    --line-b: #e8a85e;
    --line-c: #b89dd9;
    --line-d: #82b895;
    --success: #7a9a72;
    --shadow-color: rgba(28, 22, 18, 0.28);
    --shadow-color-light: rgba(40, 32, 24, 0.10);
    --switch-track-off: rgba(120, 120, 128, 0.36);
    --surface-secondary: color-mix(in srgb, var(--text), transparent 90%);
    --surface-secondary-hover: color-mix(in srgb, var(--text), transparent 84%);
    --glass-rim-shadow: inset 1.5px 1.5px 1px -1px rgba(255, 255, 255, 0.20), inset -1.5px -1.5px 1px -1px rgba(255, 255, 255, 0.07), inset 0 0 0 0.5px rgba(255, 255, 255, 0.06), 0 8px 24px rgba(0, 0, 0, 0.28);
    --btn-pri-bg: #ebe5de;
    --btn-pri-bg-hover: #f3eee8;
    --btn-pri-bg-active: #e0d8cf;
    --btn-pri-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.24), 0 1px 2px rgba(0, 0, 0, 0.24), 0 4px 10px -3px rgba(0, 0, 0, 0.32);
    --btn-pri-shadow-hover: inset 0 0 0 1px rgba(255, 255, 255, 0.30), 0 1px 3px rgba(0, 0, 0, 0.26), 0 6px 14px -4px rgba(0, 0, 0, 0.38);
    --btn-pri-shadow-active: inset 0 0 0 1px rgba(28, 22, 18, 0.22), 0 1px 1px rgba(0, 0, 0, 0.20);
    --btn-sec-bg: #2f2a27;
    --btn-sec-bg-hover: #37322e;
    --btn-sec-bg-active: #272320;
    --btn-sec-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.09), inset 0 1px 0 rgba(255, 255, 255, 0.10), 0 1px 2px rgba(0, 0, 0, 0.22), 0 3px 8px -3px rgba(0, 0, 0, 0.28);
    --btn-sec-shadow-hover: inset 0 0 0 1px rgba(255, 255, 255, 0.13), 0 1px 2px rgba(0, 0, 0, 0.26), 0 4px 10px -3px rgba(0, 0, 0, 0.34);
    --btn-sec-shadow-active: inset 0 0 0 1px rgba(255, 255, 255, 0.06), 0 1px 1px rgba(0, 0, 0, 0.22);
    --btn-danger-bg: var(--danger);
    --btn-danger-bg-active: color-mix(in srgb, var(--danger), #000000 10%);
    --btn-danger-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.14), 0 1px 2px rgba(0, 0, 0, 0.20), 0 3px 8px -2px color-mix(in srgb, var(--danger), transparent 62%);
    --btn-danger-shadow-active: inset 0 0 0 1px rgba(0, 0, 0, 0.20), 0 1px 1px rgba(0, 0, 0, 0.14);
    --btn-ghost-well: inset 0 1px 2px rgba(0, 0, 0, 0.28);
    --inset-btn-bg: color-mix(in srgb, var(--bg-elevated), transparent 28%);
    --inset-btn-bg-hover: color-mix(in srgb, color-mix(in srgb, var(--bg-elevated), var(--text) 14%), transparent 10%);
    --inset-btn-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text), transparent 93%);
    --inset-btn-shadow-hover: inset 0 0 0 1px color-mix(in srgb, var(--text), transparent 80%), 0 1px 4px rgba(0, 0, 0, 0.24);
    color: var(--text);
  }
  :host([data-open="true"]) { display: block; }
  .panel {
    position: relative;
    container-type: inline-size;
    container-name: panel;
    line-height: 1.5;
    background: var(--bg);
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.06), 0 12px 40px var(--shadow-color);
    border-radius: var(--radius-panel);
    height: 100%;
    max-height: inherit;
    display: flex;
    flex-direction: column;
    overflow: visible;
    opacity: 1;
    transform: translateY(0) scale(1);
    transform-origin: top right;
  }
  .panel.is-dragging, .panel.is-dragging [data-drag-handle] { cursor: grabbing; }
  .panel.has-modal > * { transform: scale(0.975); filter: blur(2px); pointer-events: none; transform-origin: center center; transition: transform 240ms cubic-bezier(0.2, 0.9, 0.1, 1), filter 240ms cubic-bezier(0.2, 0.9, 0.1, 1); }
  .panel::before { content: ""; position: absolute; left: 0; right: 0; bottom: 0; z-index: 3; height: 48px; border-radius: 0 0 var(--radius-panel) var(--radius-panel); pointer-events: none; opacity: 0; transition: opacity var(--duration-fast) var(--ym-ease-out); background: linear-gradient(to top, color-mix(in srgb, var(--bg), transparent 34%) 0%, color-mix(in srgb, var(--bg), transparent 78%) 64%, transparent 100%); }
  * { scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--soft), transparent 30%) transparent; }
  *::-webkit-scrollbar { width: 8px; height: 8px; }
  *::-webkit-scrollbar-track { background: transparent; }
  *::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--soft), transparent 35%); border-radius: 999px; }
  :host([data-theme="light"]) {
    --bg: #f5f5f6;
    --bg-elevated: #ffffff;
    --text: #1f2024;
    --muted: #6b6d72;
    --soft: #74767c;
    --border: #e7e7e9;
    --accent: #3f686d;
    --accent-ink: #34595e;
    --line-a: #4a8087;
    --line-b: #b87a3f;
    --line-c: #8975a8;
    --line-d: #528067;
    --danger: #b4544a;
    --success: #5f7d57;
    --shadow-color: rgba(15, 23, 42, 0.10);
    --shadow-color-light: rgba(15, 23, 42, 0.05);
    --switch-track-off: rgba(120, 120, 128, 0.28);
    --glass-rim-shadow: inset 1.5px 1.5px 1px -1px rgba(255, 255, 255, 0.92), inset -1.5px -1.5px 1px -1px rgba(255, 255, 255, 0.52), inset 0 0 0 0.5px rgba(255, 255, 255, 0.34), 0 6px 20px rgba(15, 23, 42, 0.10);
    --btn-pri-bg: #1f2024;
    --btn-pri-bg-hover: #2c2e34;
    --btn-pri-bg-active: #16171a;
    --btn-pri-shadow: inset 0 0 0 1px #141518, 0 1px 2px rgba(15, 23, 42, 0.16), 0 4px 10px -3px rgba(15, 23, 42, 0.22);
    --btn-pri-shadow-hover: inset 0 0 0 1px #141518, 0 1px 3px rgba(15, 23, 42, 0.18), 0 6px 14px -4px rgba(15, 23, 42, 0.26);
    --btn-pri-shadow-active: inset 0 0 0 1px #141518, 0 1px 1px rgba(15, 23, 42, 0.14);
    --btn-sec-bg: #ffffff;
    --btn-sec-bg-hover: #f6f7f9;
    --btn-sec-bg-active: #eef0f3;
    --btn-sec-shadow: inset 0 0 0 1px rgba(15, 23, 42, 0.10), 0 1px 2px rgba(15, 23, 42, 0.05), 0 3px 8px -3px rgba(15, 23, 42, 0.08);
    --btn-sec-shadow-hover: inset 0 0 0 1px rgba(15, 23, 42, 0.14), 0 1px 3px rgba(15, 23, 42, 0.07), 0 4px 10px -3px rgba(15, 23, 42, 0.10);
    --btn-sec-shadow-active: inset 0 0 0 1px rgba(15, 23, 42, 0.14), 0 1px 1px rgba(15, 23, 42, 0.06);
    --btn-danger-shadow: inset 0 0 0 1px rgba(15, 23, 42, 0.12), 0 1px 2px rgba(15, 23, 42, 0.12), 0 3px 8px -2px rgba(180, 84, 74, 0.30);
    --btn-danger-shadow-active: inset 0 0 0 1px rgba(15, 23, 42, 0.16), 0 1px 1px rgba(15, 23, 42, 0.10);
    --btn-ghost-well: inset 0 1px 2px rgba(15, 23, 42, 0.13);
    --inset-btn-bg: color-mix(in srgb, var(--bg-elevated), transparent 22%);
    --inset-btn-bg-hover: color-mix(in srgb, var(--bg-elevated), transparent 4%);
    --inset-btn-shadow: inset 0 0 0 1px rgba(15, 23, 42, 0.06);
    --inset-btn-shadow-hover: inset 0 0 0 1px rgba(15, 23, 42, 0.14), 0 1px 4px rgba(15, 23, 42, 0.09);
  }
  :host([data-theme="light"]) .panel { box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.06), 0 12px 40px var(--shadow-color); }
  .topbar {
    position: relative;
    z-index: 20;
    height: 60px;
    display: grid;
    grid-template-columns: minmax(0, auto) minmax(72px, 1fr) auto;
    align-items: center;
    gap: 8px;
    padding: 6px 18px 0 20px;
    border-bottom: 0;
    cursor: grab;
    user-select: none;
    flex: 0 0 auto;
    overflow: visible;
  }
  .panel-body {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
  }
  .brand { display: inline-flex; align-items: center; gap: 9px; min-width: 0; }
  .thinking-slot {
    min-width: 0;
    width: fit-content;
    max-width: 100%;
    justify-self: start;
    display: inline-flex;
    align-items: center;
    justify-content: flex-start;
  }
  .model-fallback, .model-current { color: var(--text); font-size: var(--fs-m); font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 178px; }
  .model-select-wrap { position: relative; display: inline-flex; align-items: center; min-width: 0; max-width: 190px; }
  .model-current { display: inline-flex; align-items: center; gap: 4px; min-width: 0; max-width: 172px; line-height: 1.2; }
  .model-current-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  details > summary { list-style: none; }
  details > summary::-webkit-details-marker { display: none; }
  .model-trigger { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px 4px 8px; margin-left: -8px; border-radius: 999px; color: var(--text); cursor: pointer; transition: background var(--duration-fast) var(--ym-ease-out), color var(--duration-fast) var(--ym-ease-out), scale var(--duration-fast) var(--ym-ease-out); }
  .model-menu[open] > .model-trigger { background: transparent; color: var(--text); }
  .model-menu[open] > .model-trigger .model-chevron { color: var(--text); }
  .model-trigger:active, .model-trigger.pressed { scale: 0.97; transition: scale var(--duration-fast) var(--ym-ease-out); }
  .model-trigger:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .thinking-toggle {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    width: fit-content;
    max-width: 100%;
    justify-self: start;
    flex: 0 0 auto;
    cursor: pointer;
    user-select: none;
    border-radius: 999px;
    padding: 4px 7px 4px 6px;
    background: transparent;
    transition: background var(--duration-fast) var(--ym-ease-out), color var(--duration-fast) var(--ym-ease-out), scale var(--duration-fast) var(--ym-ease-out);
  }
  .thinking-toggle:active, .thinking-toggle.pressed { scale: 0.97; }
  .thinking-toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .thinking-icon { display: inline-grid; place-items: center; flex: 0 0 auto; color: var(--muted); transition: color var(--duration-fast) var(--ym-ease-out); }
  .thinking-toggle-on .thinking-icon { color: var(--accent); }
  .thinking-icon svg, .thinking-trigger svg, .tab svg, .icon-button svg, .dock-action svg, .settings-back svg, .custom-provider-summary svg, .provider-model-head svg, .provider-model-row svg, .settings-select-trigger svg { stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; fill: none; }
  .thinking-icon svg { width: 13px; height: 13px; }
  .thinking-track { position: relative; width: 36px; height: 16px; border-radius: 999px; overflow: visible; background: var(--switch-track-off); transition: background var(--duration-fast) var(--ym-ease-out); flex: 0 0 auto; }
  .thinking-toggle-on .thinking-track { background: #34C759; }
  .thinking-toggle:is([aria-disabled="true"], [data-disabled]) { opacity: 0.48; cursor: default; }
  .thinking-toggle:is([aria-disabled="true"], [data-disabled]) .thinking-track { background: var(--switch-track-off); }
  .thinking-thumb { position: absolute; top: 1.5px; left: 1.5px; width: 21px; height: 13px; border-radius: 999px; background: #ffffff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2); transition: transform 220ms var(--ym-ease-overshoot); }
  .thinking-toggle-on .thinking-thumb { transform: translateX(12px); }
  .thinking-current { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); font-weight: 800; color: var(--muted); transition: color var(--duration-fast) var(--ym-ease-out); }
  .thinking-toggle .thinking-current, .thinking-trigger .thinking-current { min-width: 2em; text-align: left; }
  .thinking-toggle-on .thinking-current { color: var(--text); }
  .thinking-menu { position: relative; display: inline-flex; align-items: center; width: fit-content; max-width: 100%; justify-self: start; flex: 0 0 auto; }
  .thinking-trigger {
    box-sizing: border-box;
    width: fit-content;
    min-width: 0;
    max-width: min(112px, 100%);
    justify-self: start;
    flex: 0 0 auto;
    min-height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 4px 8px;
    border-radius: 999px;
    background: transparent;
    color: var(--muted);
    white-space: nowrap;
    cursor: pointer;
    transition: background var(--duration-fast) var(--ym-ease-out), color var(--duration-fast) var(--ym-ease-out), scale var(--duration-fast) var(--ym-ease-out);
  }
  .thinking-menu[open] > .thinking-trigger { background: transparent; color: var(--text); }
  .thinking-menu[open] > .thinking-trigger .thinking-icon { color: var(--accent); }
  .thinking-menu[open] > .thinking-trigger .thinking-current, .thinking-menu[open] > .thinking-trigger .thinking-chevron { color: var(--text); }
  .thinking-trigger:active, .thinking-trigger.pressed { scale: 0.97; transition: scale var(--duration-fast) var(--ym-ease-out); }
  .thinking-trigger:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .thinking-trigger svg { width: 13px; height: 13px; }
  .thinking-chevron { display: inline-grid; place-items: center; flex: 0 0 auto; }
  .thinking-chevron svg { transition: transform var(--duration-fast) var(--ym-ease-in-out); }
  .thinking-menu[open] .thinking-chevron svg { transform: rotate(180deg); }
  .model-trigger svg { width: 14px; height: 14px; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; fill: none; transition: transform var(--duration-fast) var(--ym-ease-in-out), color var(--duration-fast) var(--ym-ease-out); }
  .model-chevron { display: inline-grid; place-items: center; color: var(--muted); }
  details[open] .model-chevron svg { transform: rotate(180deg); }
  details[open] > *:not(summary):not(.liquid-menu) { opacity: 1; transform: translateY(0); transition: opacity var(--duration-base) var(--ym-ease-out), transform var(--duration-base) var(--ym-ease-out); }
  @starting-style { details[open] > *:not(summary):not(.liquid-menu) { opacity: 0; transform: translateY(-4px); } }
  .liquid-menu {
    position: absolute;
    top: calc(100% + 8px);
    left: 0;
    z-index: 12;
    min-width: 180px;
    max-width: min(260px, calc(100vw - 60px));
    display: grid;
    gap: 2px;
    padding: 6px;
    border: 1px solid color-mix(in srgb, var(--border), transparent 35%);
    border-radius: var(--radius-menu);
    background: color-mix(in srgb, var(--bg-elevated), transparent 34%);
    box-shadow: var(--glass-rim-shadow);
    backdrop-filter: blur(20px) saturate(1.1);
    transform-origin: top left;
    translate: var(--menu-shift-x, 0px) 0;
    opacity: 0;
    transform: translateY(-4px) scale(0.98);
    transition: opacity var(--duration-opacity-fast) var(--ym-ease-out), transform 220ms var(--ym-ease-spring-soft);
    overflow: hidden;
  }
  .model-menu[open] .liquid-menu, .thinking-menu[open] .liquid-menu, .settings-select[open] .liquid-menu { opacity: 1; transform: translateY(0) scale(1); }
  @starting-style {
    .model-menu[open] > .liquid-menu, .thinking-menu[open] > .liquid-menu, .settings-select[open] > .liquid-menu { opacity: 0; transform: translateY(-4px) scale(0.98); }
    .menu-flip-up[open] > .liquid-menu, .settings-select-up[open] > .liquid-menu { opacity: 0; transform: translateY(4px) scale(0.98); }
  }
  .liquid-menu.closing, .model-menu.closing .liquid-menu, .thinking-menu.closing .liquid-menu, .settings-select.closing .liquid-menu {
    pointer-events: none;
    opacity: 0;
    transform: translateY(-4px) scale(0.98);
    transition: opacity var(--duration-exit) var(--ym-ease-in), transform var(--duration-exit) var(--ym-ease-in);
  }
  .menu-flip-up > .liquid-menu { top: auto; bottom: calc(100% + 8px); transform-origin: bottom left; transform: translateY(4px) scale(0.98); }
  .menu-flip-up.closing > .liquid-menu { transform: translateY(4px) scale(0.98); }
  :host([data-theme="light"]) .liquid-menu { background: color-mix(in srgb, var(--bg-elevated), transparent 30%); }
  .model-menu .liquid-menu { box-sizing: border-box; left: -8px; width: max-content; min-width: 216px; max-width: calc(100vw - 32px); max-height: min(420px, calc(100vh - 140px)); overflow-x: hidden; overflow-y: auto; transform-origin: top left; }
  .thinking-menu .liquid-menu { box-sizing: border-box; left: 0; width: max-content; min-width: 136px; max-width: calc(100vw - 32px); max-height: min(420px, calc(100vh - 140px)); overflow-x: hidden; overflow-y: auto; transform-origin: top left; }
  .liquid-option { width: 100%; min-width: 0; border-radius: var(--radius-menu-option); padding: 8px 10px; background: transparent; color: var(--muted); text-align: left; font-size: var(--fs-xs); font-weight: 700; white-space: nowrap; display: flex; align-items: center; justify-content: space-between; gap: 8px; transition: background var(--duration-fast) var(--ym-ease-out), color var(--duration-fast) var(--ym-ease-out), scale var(--duration-fast) var(--ym-ease-out), opacity 180ms var(--ym-ease-out) calc(min(var(--opt-i, 0), 5) * 18ms), transform 180ms var(--ym-ease-out) calc(min(var(--opt-i, 0), 5) * 18ms); }
  @starting-style { details[open] .liquid-option { opacity: 0.55; transform: translateY(-3px); } }
  .liquid-option-label { min-width: 0; flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .liquid-menu .liquid-option-label[data-overflow="true"], .provider-model-candidate > span[data-overflow="true"], .settings-select-label[data-overflow="true"] { text-overflow: clip; mask-image: linear-gradient(to right, #000 calc(100% - 20px), transparent 100%); }
  .liquid-option.is-focused, .liquid-option.is-hovered, .liquid-option.is-expanded { background: color-mix(in srgb, var(--text), transparent 93%); color: var(--text); }
  .liquid-option.active { color: var(--accent, var(--text)); }
  .liquid-option-meta { margin-left: auto; flex: 0 0 auto; color: var(--soft); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .liquid-option-action { position: relative; margin-top: 9px; padding-top: 8px; border-top: 0; justify-content: flex-start; color: var(--text); }
  .liquid-option-action::before { content: ""; position: absolute; left: 10px; right: 10px; top: -5px; height: 1px; background: color-mix(in srgb, var(--border), transparent 30%); pointer-events: none; }
  .liquid-option-action svg { width: 13px; height: 13px; flex: 0 0 auto; color: var(--accent); }
  .liquid-option-active-indicator { display: inline-flex; align-items: center; flex-shrink: 0; opacity: 1; color: var(--accent, var(--text)); }
  .liquid-option-active-indicator svg { width: 14px; height: 14px; }
  .liquid-option:active, .liquid-option.pressed { scale: 0.97; transition: scale var(--duration-fast) var(--ym-ease-out); }
  .liquid-option:disabled { cursor: default; opacity: 0.45; }
  .cascade-chevron { display: inline-flex; align-items: center; flex-shrink: 0; color: var(--soft); }
  .cascade-chevron svg { width: 13px; height: 13px; }
  .cascade-submenu { box-sizing: border-box; position: absolute; z-index: 48; width: 224px; max-width: min(260px, calc(100vw - 40px)); max-height: min(320px, calc(100vh - 140px)); display: grid; gap: 2px; padding: 6px; border: 1px solid color-mix(in srgb, var(--border), transparent 28%); border-radius: var(--radius-menu); background: color-mix(in srgb, var(--bg-elevated), transparent 24%); box-shadow: var(--glass-rim-shadow); backdrop-filter: blur(20px) saturate(1.1); overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; opacity: 0; pointer-events: none; transform: translateX(-8px) scale(0.96); transform-origin: top left; transition: opacity var(--duration-exit) var(--ym-ease-in), transform var(--duration-exit) var(--ym-ease-in); }
  :host([data-theme="light"]) .cascade-submenu { background: color-mix(in srgb, var(--bg-elevated), transparent 14%); }
  .cascade-submenu[data-side="left"] { transform-origin: top right; transform: translateX(8px) scale(0.96); }
  .cascade-submenu.open { opacity: 1; pointer-events: auto; transform: translateX(0) scale(1); transition: opacity var(--duration-fast) var(--ym-ease-out), transform var(--duration-base) var(--ym-ease-out); }
  .cascade-submenu.closing { opacity: 0; pointer-events: none; transform: translateX(-6px) scale(0.97); }
  .cascade-submenu[data-side="left"].closing { transform: translateX(6px) scale(0.97); }
  .cascade-sub-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 10px 6px; margin-bottom: 2px; border-bottom: 1px solid color-mix(in srgb, var(--border), transparent 42%); color: var(--soft); font-size: 11px; font-weight: 700; }
  .top-actions { display: inline-flex; align-items: center; justify-content: flex-end; gap: 2px; }
  button { border: 0; font: inherit; cursor: pointer; }
  .icon-button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .icon-button:active, .icon-button.pressed { scale: 0.96; box-shadow: var(--btn-ghost-well); transition: scale var(--duration-fast) var(--ym-ease-out), box-shadow var(--duration-fast) var(--ym-ease-out); }
  .icon-button.success { color: var(--success); animation: ym-action-feedback-crossfade 160ms var(--ym-ease-out); }
  .icon-button.failure { color: var(--danger); animation: ym-action-feedback-crossfade 160ms var(--ym-ease-out); }
  .icon-button.loading svg { animation: ym-translate-icon-fade 900ms linear infinite; }
  .icon-button.is-busy { color: var(--accent); }
  .icon-button.is-busy:not(.spinning) svg { animation: ym-translate-icon-fade 900ms linear infinite; }
  .icon-button.spinning svg { animation: ym-top-action-spin 260ms var(--ym-ease-out); }
  @keyframes ym-top-action-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
  .page-row { box-sizing: border-box; display: flex; align-items: center; gap: 10px; margin: 8px 12px 0; padding: 8px 12px; min-height: 48px; background: transparent; border: 1px solid color-mix(in srgb, var(--border), transparent 30%); border-radius: calc(var(--radius-card) - 4px); flex: 0 0 auto; transition: border-color var(--duration-base) var(--ym-ease-out), background var(--duration-base) var(--ym-ease-out); }
  .page-row.is-clickable { cursor: pointer; }
  .page-row.is-source-open { border-color: color-mix(in srgb, var(--accent), transparent 52%); background: color-mix(in srgb, var(--accent), transparent 95%); }
  .page-source-hint { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; height: 24px; padding: 0 9px; border: 1px solid color-mix(in srgb, var(--border), transparent 28%); border-radius: 999px; background: color-mix(in srgb, var(--text), transparent 94%); color: var(--muted); font-size: 11px; font-weight: 700; line-height: 1; white-space: nowrap; cursor: pointer; transition-property: background, color, border-color, transform, scale; transition-duration: var(--duration-fast); transition-timing-function: var(--ym-ease-out); }
  .page-row.is-source-open .page-source-hint { border-color: color-mix(in srgb, var(--accent), transparent 48%); background: color-mix(in srgb, var(--accent), transparent 88%); color: var(--accent); }
  .page-source-hint:active, .page-source-hint.pressed { scale: 0.96; transform: translateY(1px); }
  .page-source-hint:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .page-title { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; color: var(--text); font-size: var(--fs-m); font-weight: 800; }
  .page-title-copy { position: relative; min-width: 0; max-width: 100%; flex: 1; display: flex; flex-direction: column; gap: 3px; }
  .page-meta-row { display: flex; align-items: center; gap: 8px; min-height: 20px; flex-wrap: wrap; }
  .page-title-text, .page-author { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .page-title-text {
    color: var(--text);
    font-size: var(--fs-m);
    font-weight: 800;
    letter-spacing: -0.01em;
    line-height: 1.25;
  }
  .page-author { color: color-mix(in srgb, var(--muted), var(--soft) 22%); font-size: var(--fs-xs); font-weight: 500; line-height: 1.3; letter-spacing: 0.01em; }
  .page-title img, .leaf { width: 28px; height: 28px; border-radius: 50%; flex: 0 0 auto; outline: 1px solid rgba(255, 255, 255, 0.1); outline-offset: -1px; }
  .page-title img { display: block; object-fit: cover; background: var(--surface-secondary); }
  :host([data-theme="light"]) .page-title img, :host([data-theme="light"]) .leaf { outline-color: rgba(0, 0, 0, 0.1); }
  .leaf { display: inline-grid; place-items: center; background: color-mix(in srgb, var(--accent), transparent 86%); color: var(--accent); }
  .leaf svg { width: 15px; height: 15px; display: block; }
  button.page-title-text { min-width: 0; background: none; border: none; padding: 0; cursor: pointer; text-align: left; font-family: inherit; color: inherit; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: scale var(--duration-fast) var(--ym-ease-out); }
  button.page-title-text:active { scale: 0.97; }
  button.page-title-text:focus-visible { outline: 1px solid var(--text); outline-offset: 2px; border-radius: 2px; }
  @media (hover: hover) and (pointer: fine) {
    button.page-title-text:hover { opacity: 0.8; }
  }
  .diagnostic-overlay { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; padding: 16px; background: color-mix(in srgb, #000, transparent 40%); backdrop-filter: blur(6px) saturate(1.2); border-radius: var(--radius-panel); overflow: hidden; opacity: 1; transition: opacity var(--duration-base) var(--ym-ease-out); }
  @starting-style { .diagnostic-overlay { opacity: 0; } }
  .diagnostic-overlay.closing {
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--duration-exit) var(--ym-ease-in);
  }
  .diagnostic-modal { position: relative; width: 100%; max-width: 520px; max-height: calc(100% - 32px); min-height: 0; overflow: hidden; display: flex; flex-direction: column; color: var(--text); line-height: 1.5; background: var(--bg); border: 1px solid color-mix(in srgb, var(--border), transparent 28%); border-radius: var(--radius-menu); box-shadow: 0 8px 24px rgba(40, 36, 32, 0.18); opacity: 1; scale: 1; transform: translateY(0); transition: opacity var(--duration-opacity-fast) var(--ym-ease-out), scale 240ms var(--ym-ease-spring-soft), transform 240ms var(--ym-ease-spring-soft); }
  @starting-style { .diagnostic-modal { opacity: 0; scale: 0.96; transform: translateY(6px); } }
  .diagnostic-overlay.closing .diagnostic-modal { opacity: 0; scale: 0.97; transform: translateY(4px); transition: opacity var(--duration-exit) var(--ym-ease-in), scale var(--duration-exit) var(--ym-ease-in), transform var(--duration-exit) var(--ym-ease-in); }
  :host([data-theme="light"]) .diagnostic-modal { background: var(--bg-elevated); box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08); }
  .diagnostic-modal-header { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; padding: 12px 12px 10px 16px; border-bottom: 1px solid transparent; transition: border-color var(--duration-fast) var(--ym-ease-out); }
  .diagnostic-modal.body-scrolled-top .diagnostic-modal-header { border-bottom-color: color-mix(in srgb, var(--border), transparent 15%); }
  .diagnostic-modal-header h3 { margin: 0; font-size: var(--fs-m); font-weight: 800; color: var(--text); text-wrap: balance; }
  .diagnostic-modal-body { flex: 1 1 auto; min-height: 0; margin: 8px 12px; padding: 10px 12px; overflow: auto; border-radius: var(--radius-block); background: color-mix(in srgb, var(--bg-elevated), transparent 60%); font-family: ui-monospace, monospace; font-size: var(--fs-xs); line-height: 1.5; color: var(--soft); white-space: pre-wrap; tab-size: 2; max-height: none; min-width: 0; overflow-wrap: anywhere; }
  .diagnostic-modal-footer { flex: 0 0 auto; display: flex; justify-content: flex-end; gap: 8px; padding: 10px 12px 12px; border-top: 1px solid transparent; transition: border-color var(--duration-fast) var(--ym-ease-out); }
  .diagnostic-modal.body-scrolled-bottom .diagnostic-modal-footer { border-top-color: color-mix(in srgb, var(--border), transparent 15%); }
  .diagnostic-modal-footer .icon-button { width: auto; height: auto; display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; font-size: var(--fs-xs); white-space: nowrap; flex-shrink: 0; }
  .dock-action.source-refresh-loading { color: var(--accent); background: color-mix(in srgb, var(--accent), transparent 88%); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent), transparent 64%); }
  .dock-action.source-refresh-loading:disabled { opacity: 0.72; }
  .dock-action.source-refresh-loading svg { animation: none; opacity: 0.88; }
  .dock-action[data-action="refresh-source"] { line-height: 0; }
  .dock-action[data-action="refresh-source"] .kubai-icon-rotate-cw { width: 16px; height: 16px; }
  .dock-action.source-refresh-success { color: var(--text); background: color-mix(in srgb, var(--text), transparent 88%); animation: ym-action-feedback-crossfade 160ms var(--ym-ease-out); }
  .dock-action.source-refresh-failure { color: var(--danger); background: color-mix(in srgb, var(--danger), transparent 88%); animation: ym-action-feedback-crossfade 160ms var(--ym-ease-out); }
  .warning-slot { display: grid; grid-template-rows: 1fr; opacity: 1; flex: 0 0 auto; transition: grid-template-rows var(--duration-base) var(--ym-ease-out), opacity var(--duration-fast) var(--ym-ease-out); }
  .warning-slot[data-collapsible="true"]:not(.open) { grid-template-rows: 0fr; opacity: 0; }
  .warning-slot > .warning-line { overflow: hidden; min-height: 0; }
  .warning-line { margin: 9px var(--rail-x) 0; color: var(--danger); font-size: var(--fs-xs); line-height: 1.5; text-wrap: pretty; flex: 0 0 auto; opacity: 1; transform: translateY(0); transition: opacity var(--duration-fast) var(--ym-ease-out), transform var(--duration-fast) var(--ym-ease-out); }
  @starting-style {
    .warning-slot { grid-template-rows: 0fr; opacity: 0; }
    .warning-line { opacity: 0; transform: translateY(-4px); }
  }
  .inline-action { margin-left: 8px; padding: 2px 8px; border-radius: 999px; background: var(--surface-secondary); color: var(--text); font-size: var(--fs-xs); font-weight: 700; white-space: nowrap; transition: background var(--duration-fast) var(--ym-ease-out), color var(--duration-fast) var(--ym-ease-out), scale var(--duration-fast) var(--ym-ease-out); }
  .content-view > .loading, .error-box { margin: 14px; padding: 14px; border: 1px solid var(--border); border-radius: var(--radius-card); background: var(--bg-elevated); color: var(--muted); font-size: var(--fs-s); opacity: 1; transform: translateY(0) scale(1); transition: opacity var(--duration-base) var(--ym-ease-out), transform var(--duration-base) var(--ym-ease-out); }
  .empty-stack { position: relative; width: min(256px, 100%); aspect-ratio: 32 / 37; height: auto; min-height: 0; min-width: 0; max-width: 100%; box-sizing: border-box; margin: auto; isolation: isolate; opacity: 1; transform: translateY(0) scale(1); transition: opacity var(--duration-fast) var(--ym-ease-out), transform 260ms var(--ym-ease-out); }
  .empty-stack.exiting { opacity: 0; transform: translateY(-6px) scale(0.97); pointer-events: none; transition: opacity var(--duration-exit) var(--ym-ease-in), transform var(--duration-exit) var(--ym-ease-in); }
  .empty-stack::before, .empty-stack::after { content: ""; position: absolute; top: 50%; left: 50%; border-radius: var(--radius-panel); pointer-events: none; transition: transform 280ms var(--ym-ease-out), opacity var(--duration-base) var(--ym-ease-out); }
  .empty-stack::before {
    z-index: 1;
    width: 90%;
    height: 90%;
    transform: translate(-50%, calc(-50% + 24px));
    background: var(--bg-elevated);
    filter: blur(0.2px);
    opacity: 0.88;
  }
  .empty-stack::after {
    z-index: 0;
    width: 81%;
    height: 81%;
    transform: translate(-50%, calc(-50% + 48px));
    background: var(--bg-elevated);
    filter: blur(1.2px);
    opacity: 0.4;
  }
  @starting-style {
    .empty-stack { opacity: 0; transform: translateY(8px) scale(0.975); }
    .empty-stack::before { opacity: 0; transform: translate(-50%, calc(-50% + 12px)); }
    .empty-stack::after { opacity: 0; transform: translate(-50%, calc(-50% + 24px)); }
  }
  .empty {
    position: relative;
    z-index: 2;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    margin: 0;
    padding: 12px;
    border: 0;
    border-radius: var(--radius-panel);
    background: var(--bg-elevated);
    color: var(--muted);
    font-size: var(--fs-xs);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--border), transparent 35%), 0 8px 20px var(--shadow-color);
    transition: box-shadow var(--duration-base) var(--ym-ease-out);
    overflow: visible;
  }
  .empty-cover { position: relative; flex: 0 0 auto; aspect-ratio: 58 / 43; height: auto; display: grid; place-items: center; border-radius: calc(var(--radius-panel) - 12px); background: #201d1a; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.045); overflow: hidden; }
  :host([data-theme="light"]) .empty-cover { background: #f1f2f4; box-shadow: inset 0 0 0 1px rgba(15, 23, 42, 0.05); }
  .empty-cover-art { width: 100%; height: 100%; display: block; --ec-fc: #2f2a27; --ec-fs: rgba(255, 255, 255, 0.08); --ec-bb: #26221f; --ec-bs: rgba(255, 255, 255, 0.055); --ec-dt: rgba(239, 234, 228, 0.13); }
  :host([data-theme="light"]) .empty-cover-art { --ec-fc: #ffffff; --ec-fs: rgba(15, 23, 42, 0.08); --ec-bb: #f8f9fa; --ec-bs: rgba(15, 23, 42, 0.065); --ec-dt: rgba(31, 32, 36, 0.11); }
  .ec .dt { fill: var(--ec-dt); }
  .ec .ec-back { transform-origin: 74px 92px; filter: drop-shadow(0 3px 8px rgba(0, 0, 0, 0.18)); transition: transform 340ms cubic-bezier(0.22, 1, 0.36, 1); }
  :host([data-theme="light"]) .ec .ec-back { filter: drop-shadow(0 3px 8px rgba(15, 23, 42, 0.05)); }
  .ec .bc { fill: var(--ec-bb); stroke: var(--ec-bs); stroke-width: 1; }
  .ec .cd { fill: color-mix(in srgb, var(--text), transparent 80%); }
  .ec .cb, .ec .bl { fill: none; stroke-width: 3; stroke-linecap: round; }
  .ec .cb { stroke: color-mix(in srgb, var(--text), transparent 88%); }
  .ec .bl { stroke: color-mix(in srgb, var(--text), transparent 85%); }
  .ec .rl, .ec .dv { fill: none; stroke-width: 0.8; }
  .ec .rl { stroke: color-mix(in srgb, var(--text), transparent 91%); }
  .ec .dv { stroke: color-mix(in srgb, var(--text), transparent 90%); }
  .ec .ec-front { transform-origin: 133px 86px; filter: drop-shadow(0 6px 14px rgba(0, 0, 0, 0.24)); transition: transform 340ms cubic-bezier(0.22, 1, 0.36, 1); }
  :host([data-theme="light"]) .ec .ec-front { filter: drop-shadow(0 6px 14px rgba(15, 23, 42, 0.08)); }
  .ec .fc { fill: var(--ec-fc); stroke: var(--ec-fs); stroke-width: 1; }
  .ec .bg, .ec .ha { fill: color-mix(in srgb, var(--line-a), transparent 84%); }
  .ec .af, .ec .na { fill: var(--line-a); }
  .ec .ls, .ec .lm, .ec .mc, .ec .lt, .ec .lu { fill: none; stroke-linecap: round; }
  .ec .ls { stroke: color-mix(in srgb, var(--text), transparent 24%); stroke-width: 4.4; }
  .ec .lm { stroke: color-mix(in srgb, var(--muted), transparent 46%); stroke-width: 3; }
  .ec .mc { stroke: color-mix(in srgb, var(--text), transparent 88%); stroke-width: 3.2; }
  .ec .lt { stroke: color-mix(in srgb, var(--text), transparent 38%); stroke-width: 4; }
  .ec .lu { stroke: color-mix(in srgb, var(--muted), transparent 46%); stroke-width: 3.2; }
  .ec .ba, .ec .bb { fill: none; stroke-width: 1.35; stroke-linecap: round; stroke-linejoin: round; }
  .ec .ba { stroke: color-mix(in srgb, var(--line-a), transparent 32%); }
  .ec .pa { fill: color-mix(in srgb, var(--line-a), transparent 78%); }
  .ec .hb { fill: color-mix(in srgb, var(--line-b), transparent 84%); }
  .ec .nb { fill: var(--line-b); }
  .ec .bb { stroke: color-mix(in srgb, var(--line-b), transparent 32%); }
  .ec .dd { fill: var(--line-d); }
  .ec .ec-spark { transform-origin: 207px 26px; transition: transform 360ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease; }
  .ec .sm { fill: var(--line-a); }
  .ec .ss { fill: var(--line-b); opacity: 0.92; }
  .empty:has(button[data-action="generate"]:focus-visible) .ec .ec-back { transform: translate(-5px, 2px) rotate(-2.2deg); }
  .empty:has(button[data-action="generate"]:focus-visible) .ec .ec-front { transform: translate(2px, -3px) rotate(1deg); }
  .empty:has(button[data-action="generate"]:focus-visible) .ec .ec-spark { transform: translate(1.5px, -2px) rotate(14deg) scale(1.08); }
  .empty-cover-img { width: 100%; height: 100%; display: block; object-fit: cover; object-position: top center; opacity: 1; transition: opacity var(--duration-base) var(--ym-ease-out); }
  .empty-cover-img.is-loading { opacity: 0; }
  .empty-cover-img.loaded { opacity: 1; }
  @starting-style { .empty-cover-img { opacity: 0; } }
  .empty-cover-fallback { position: absolute; inset: 0; display: grid; place-items: center; }
  .empty-cover-fallback[hidden] { display: none; }
  .empty-info { margin-top: 0; margin-bottom: 10px; display: grid; gap: 4px; padding-top: 7px; }
  .empty-site { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--soft); font-size: 11px; }
  .empty-site-icon, .empty-site-dot { width: 17px; height: 17px; border-radius: 4px; flex: 0 0 auto; object-fit: contain; }
  .empty-site-dot { display: inline-grid; place-items: center; background: color-mix(in srgb, var(--text), transparent 90%); color: var(--soft); }
  .empty-site-dot svg { width: 12px; height: 12px; display: block; }
  .empty-site-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); font-weight: 700; }
  .empty-site-meta { margin-left: auto; flex: 0 0 auto; color: var(--soft); font-variant-numeric: tabular-nums; }
  .empty-title { margin: 0; color: var(--text); font-size: var(--fs-xs); font-weight: 700; line-height: 1.3; letter-spacing: 0; text-wrap: pretty; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  @starting-style { .error-box { opacity: 0; transform: translateY(6px) scale(0.98); } }
  .content-view > .loading { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; padding: 20px 24px; }
  .empty button, .error-box button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 34px; padding: 0 14px; border-radius: var(--radius-control); background: var(--btn-pri-bg); color: var(--bg); font-size: var(--fs-s); font-weight: 700; white-space: nowrap; flex-shrink: 0; box-shadow: var(--btn-pri-shadow); transition-property: background, color, box-shadow, transform, scale; transition-duration: var(--duration-fast); transition-timing-function: var(--ym-ease-out); }
  .empty button {
    position: absolute;
    left: 12px;
    bottom: 12px;
    top: auto;
    z-index: 3;
    min-height: 31px;
    padding: 0 16px;
    border-radius: 999px;
    font-size: 13px;
    white-space: nowrap;
    transform: none;
    opacity: 1;
    transition: background var(--duration-fast) var(--ym-ease-out), color var(--duration-fast) var(--ym-ease-out), box-shadow var(--duration-fast) var(--ym-ease-out), scale var(--duration-fast) var(--ym-ease-out), transform var(--duration-fast) var(--ym-ease-out), opacity var(--duration-base) var(--ym-ease-out) 30ms;
    box-shadow: var(--btn-pri-shadow);
  }
  @starting-style { .empty button[data-action="generate"] { opacity: 0; transform: translateY(4px); } }
  .setup-card { display: flex; flex-direction: column; gap: 10px; margin: 14px; padding: 16px; border: 1px solid color-mix(in srgb, var(--border), transparent 20%); border-radius: var(--radius-card); background: var(--bg-elevated); opacity: 1; transform: translateY(0) scale(1); transition: opacity var(--duration-base) var(--ym-ease-out), transform var(--duration-base) var(--ym-ease-out); }
  @starting-style { .setup-card { opacity: 0; transform: translateY(6px) scale(0.98); } }
  .setup-badge { width: 44px; height: 44px; border-radius: 14px; flex: 0 0 auto; display: inline-grid; place-items: center; background: color-mix(in srgb, var(--accent), transparent 86%); color: color-mix(in srgb, var(--accent), var(--soft) 20%); margin-bottom: 2px; }
  .setup-badge svg { width: 22px; height: 22px; }
  .setup-title { margin: 0; color: var(--text); font-size: var(--fs-l); font-weight: 700; line-height: 1.35; text-wrap: balance; }
  .setup-desc { margin: 0; color: var(--muted); font-size: var(--fs-s); font-weight: 400; line-height: 1.6; text-wrap: pretty; }
  .setup-actions { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; }
  .setup-action { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; width: 100%; box-sizing: border-box; padding: 11px 13px; border: 1px solid color-mix(in srgb, var(--border), transparent 20%); border-radius: var(--radius-control); background: var(--btn-sec-bg); color: var(--text); text-align: left; box-shadow: var(--btn-sec-shadow); transition-property: background, border-color, box-shadow, transform, scale, opacity; transition-duration: var(--duration-fast), var(--duration-fast), var(--duration-fast), var(--duration-fast), var(--duration-fast), var(--duration-base); transition-timing-function: var(--ym-ease-out); }
  .setup-action:nth-child(2) { transition-delay: 30ms; }
  @starting-style { .setup-action:nth-child(2) { opacity: 0; transform: translateY(4px); } }
  .setup-action-primary { border-color: color-mix(in srgb, var(--accent), transparent 45%); background: color-mix(in srgb, var(--accent), var(--bg-elevated) 90%); }
  .setup-action-label { font-size: var(--fs-m); font-weight: 700; line-height: 1.4; }
  .setup-action-meta { color: var(--muted); font-size: var(--fs-xs); font-weight: 400; line-height: 1.5; text-wrap: pretty; }
  .setup-action:active, .setup-action.pressed { transform: translateY(1px); scale: 0.98; background: var(--btn-sec-bg-active); box-shadow: var(--btn-sec-shadow-active); }
  .source-text-count { color: var(--soft); font-size: var(--fs-xs); font-weight: 400; font-variant-numeric: tabular-nums; }
  .error-head { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
  .error-badge { width: 24px; height: 24px; border-radius: 50%; flex: 0 0 auto; display: inline-grid; place-items: center; background: color-mix(in srgb, var(--danger), transparent 85%); color: var(--danger); }
  .error-badge svg { width: 14px; height: 14px; }
  .error-box p { text-wrap: pretty; }
  .error-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; }
  .error-box button.error-secondary { background: var(--btn-sec-bg); color: var(--text); box-shadow: var(--btn-sec-shadow); }
  .error-box button.error-ghost { margin-left: auto; padding: 0 8px; background: transparent; color: var(--soft); font-size: var(--fs-xs); box-shadow: inset 0 0 0 transparent; }
  .empty button:active, .empty button.pressed, .error-box button:not(.error-secondary):not(.error-ghost):active, .error-box button:not(.error-secondary):not(.error-ghost).pressed { transform: translateY(1px); background: var(--btn-pri-bg-active); box-shadow: var(--btn-pri-shadow-active); }
  .error-box button.error-secondary:active, .error-box button.error-secondary.pressed { transform: translateY(1px); background: var(--btn-sec-bg-active); box-shadow: var(--btn-sec-shadow-active); }
  .error-box button.error-ghost:active, .error-box button.error-ghost.pressed { transform: translateY(1px); box-shadow: var(--btn-ghost-well); }
  .error-box strong { color: var(--danger); }
  .ocr-primary-action { min-height: 32px; display: inline-flex; align-items: center; justify-content: center; gap: 7px; padding: 7px 12px; border-radius: var(--radius-control); background: var(--text); color: var(--bg); font-size: var(--fs-xs); font-weight: 800; transition: opacity var(--duration-fast) var(--ym-ease-out), scale var(--duration-fast) var(--ym-ease-out); }
  .summary {
    position: relative;
    padding: 0 var(--rail-x) 56px;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior-y: contain;
    scrollbar-gutter: stable;
    overflow-wrap: anywhere;
    max-height: none;
    flex: 1 1 auto;
    min-height: 120px;
  }
  .summary.is-refreshing { opacity: 0.52; transition: opacity var(--duration-base) var(--ym-ease-out); }
  .content-view-summary > .summary { padding-right: 12px; scrollbar-width: none; -ms-overflow-style: none; }
  .content-view-summary > .summary::-webkit-scrollbar {
    width: 0;
    height: 0;
  }
  .summary::before, .source-text-view::before { content: ""; display: block; position: sticky; left: calc(var(--rail-x) * -1); width: calc(100% + (var(--rail-x) * 2)); z-index: 2; height: 42px; pointer-events: none; opacity: 0; transition: opacity var(--duration-fast) var(--ym-ease-out); top: 0; margin-bottom: -42px; background: linear-gradient(to bottom, color-mix(in srgb, var(--bg), transparent 36%) 0%, color-mix(in srgb, var(--bg), transparent 76%) 64%, transparent 100%); }
  .panel.scrolled.scroll-has-overflow .summary::before, .panel.scrolled.scroll-has-overflow .source-text-view::before, .panel.scroll-has-overflow:not(.scroll-at-bottom)::before { opacity: 1; }
  .tabs {
    box-sizing: border-box;
    position: relative;
    z-index: 6;
    display: flex;
    align-items: center;
    gap: 24px;
    height: 58px;
    padding: 14px var(--rail-x) 12px;
    flex: 0 0 auto;
  }
  .panel.scrolled .tabs {
    height: 0;
    max-height: 0;
    padding: 0 var(--rail-x);
    overflow: hidden;
  }
  .tabs-indicator { position: absolute; bottom: 10px; left: 0; height: 2px; border-radius: 999px; background: var(--text); pointer-events: none; transform-origin: left center; opacity: 1; transition: opacity var(--duration-fast) var(--ym-ease-out); }
  .panel.scrolled .tabs-indicator { opacity: 0; }
  .content-view:has(> .empty-stack) { overflow: visible; padding-bottom: 168px; }
  .content-view:has(> .setup-card) { justify-content: center; padding-bottom: 18%; }
  .content-view { position: relative; z-index: 1; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; opacity: 1; transform: translateY(0); }
  .content-view.entering {
    transition: opacity var(--duration-fast) var(--ym-ease-out), transform var(--duration-base) var(--ym-ease-out);
  }
  .content-view > .summary, .content-view > .subtitle-view { flex: 1 1 auto; }
  @starting-style {
    .content-view.entering { opacity: 0; transform: translateY(6px); }
    .content-view.entering.entering-from-right, .content-view.entering[data-nav-dir="forward"] { opacity: 0; transform: translateX(12px); }
    .content-view.entering.entering-from-left, .content-view.entering[data-nav-dir="backward"] { opacity: 0; transform: translateX(-12px); }
  }
  .tab { display: inline-flex; align-items: center; flex: 0 0 auto; gap: 7px; height: 30px; background: transparent; color: var(--soft); font-size: var(--fs-m); font-weight: 700; line-height: 30px; padding: 0; opacity: 0.55; white-space: nowrap; transition: opacity var(--duration-fast) var(--ym-ease-out), color var(--duration-fast) var(--ym-ease-out), scale var(--duration-fast) var(--ym-ease-out); }
  .tab svg { width: 16px; height: 16px; flex: 0 0 auto; }
  .tab.active { color: var(--text); opacity: 1; }
  .tab:active { scale: 0.96; }
  .tab:disabled { cursor: default; }
  .floating-action-dock {
    position: absolute;
    box-sizing: border-box;
    left: auto;
    right: var(--rail-x);
    bottom: 16px;
    max-width: calc(100% - var(--rail-x) * 2);
    z-index: 5;
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0;
    padding: 7px;
    border: 1px solid color-mix(in srgb, var(--border), transparent 28%);
    border-radius: 999px;
    background: color-mix(in srgb, var(--bg-elevated), transparent 62%);
    box-shadow: var(--glass-rim-shadow);
    backdrop-filter: blur(14px) saturate(1.55) brightness(0.95);
    isolation: isolate;
    visibility: visible;
    opacity: 1;
    transform: translateX(0) translateY(0) scale(1);
    transform-origin: right center;
    transition: opacity ${FLOATING_DOCK_ENTER_MS}ms var(--ym-ease-out), transform ${FLOATING_DOCK_ENTER_MS}ms var(--ym-ease-out);
    will-change: opacity, transform;
  }
  :host([data-theme="light"]) .floating-action-dock { background: color-mix(in srgb, var(--bg-elevated), transparent 64%); backdrop-filter: blur(12px) saturate(1.65) brightness(1.04); }
  .floating-action-dock.is-expanded-status {
    padding: 7px 7px 7px 15px;
    background: color-mix(in srgb, var(--bg-elevated), transparent 14%);
    border-color: color-mix(in srgb, var(--border), var(--accent) 32%);
    backdrop-filter: blur(16px) saturate(1.45) brightness(1.02);
  }
  :host([data-theme="light"]) .floating-action-dock.is-expanded-status {
    background: rgba(255, 255, 255, 0.84);
    border-color: color-mix(in srgb, var(--border), var(--accent) 20%);
    backdrop-filter: blur(12px) saturate(1.65) brightness(1.04);
  }
  .dock-status-track {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    overflow: hidden;
    min-width: 0;
    flex: 0 1 auto;
  }
  .dock-status-wing {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    flex: 0 1 auto;
    padding-right: 12px;
    color: var(--accent-ink);
    font-size: 12.5px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.01em;
    white-space: nowrap;
    opacity: 1;
    transform: translateX(0);
    transition: opacity var(--duration-fast) var(--ym-ease-out), transform var(--duration-fast) var(--ym-ease-out);
  }
  .dock-status-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dock-status-ring {
    width: 14px;
    height: 14px;
    flex: 0 0 auto;
    display: inline-grid;
    place-items: center;
    color: color-mix(in srgb, var(--accent), var(--text) 16%);
  }
  :host([data-theme="light"]) .dock-status-ring {
    color: var(--accent);
  }
  .dock-status-ring svg {
    width: 14px;
    height: 14px;
    display: block;
    animation: ym-dock-status-spin 1100ms linear infinite;
  }
  .dock-status-divider {
    width: 1px;
    height: 18px;
    margin: 0 8px 0 0;
    flex: 0 0 auto;
    background: rgba(239, 234, 228, 0.14);
    opacity: 1;
    transition: opacity var(--duration-fast) var(--ym-ease-out);
  }
  :host([data-theme="light"]) .dock-status-divider {
    background: rgba(31, 32, 36, 0.11);
  }
  .dock-actions-wing {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex: 0 0 auto;
  }
  .floating-action-dock.is-expanded-status .dock-actions-wing {
    gap: 6px;
  }
  .panel.dock-hidden .floating-action-dock, .floating-action-dock.dock-hidden { opacity: 0; transform: translateX(10px); pointer-events: none; visibility: hidden; transition: opacity var(--duration-exit) var(--ym-ease-in), transform var(--duration-exit) var(--ym-ease-in), visibility 0ms linear var(--duration-exit); }
  .dock-action {
    position: relative;
    width: 32px;
    height: 32px;
    min-width: 32px;
    box-sizing: border-box;
    display: inline-grid;
    place-items: center;
    padding: 0;
    margin: 0;
    border: 0;
    border-radius: 999px;
    background: color-mix(in srgb, var(--bg-elevated), transparent 76%);
    color: var(--soft);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--border), transparent 62%);
    transition: background var(--duration-fast) var(--ym-ease-out), color var(--duration-fast) var(--ym-ease-out), scale var(--duration-fast) var(--ym-ease-out);
  }
  .floating-action-dock .dock-action {
    opacity: 1;
    transform: translateY(0) scale(1);
    transition: background var(--duration-fast) var(--ym-ease-out), color var(--duration-fast) var(--ym-ease-out), scale var(--duration-fast) var(--ym-ease-out), opacity var(--duration-fast) var(--ym-ease-out) calc(var(--dock-action-index, 0) * ${FLOATING_DOCK_ACTION_STAGGER_MS}ms), transform var(--duration-fast) var(--ym-ease-out) calc(var(--dock-action-index, 0) * ${FLOATING_DOCK_ACTION_STAGGER_MS}ms);
    will-change: opacity, transform;
  }
  .dock-action:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .dock-action:active, .dock-action.pressed { scale: 0.96; transition: scale var(--duration-fast) var(--ym-ease-out); }
  .dock-action.success { color: var(--text); background: color-mix(in srgb, var(--text), transparent 88%); animation: ym-action-feedback-crossfade 160ms var(--ym-ease-out); }
  .dock-action.failure { color: var(--danger); background: color-mix(in srgb, var(--danger), transparent 88%); animation: ym-action-feedback-crossfade 160ms var(--ym-ease-out); }
  .dock-action:disabled { cursor: default; opacity: 0.52; }
  .dock-action.loading { color: var(--text); }
  .dock-action.loading svg { animation: ym-translate-icon-fade 900ms linear infinite; }
  .icon-button svg, .dock-action svg { width: 18px; height: 18px; }
  .icon-button { width: 32px; height: 32px; display: inline-grid; place-items: center; background: transparent; color: var(--muted); border-radius: var(--radius-control); font-size: var(--fs-l); line-height: 1; box-shadow: inset 0 0 0 transparent; transition-property: background, color, box-shadow, scale; transition-duration: var(--duration-fast); transition-timing-function: var(--ym-ease-out); position: relative; }
  .top-actions .icon-button:last-child { --tooltip-shift-x: -10px; }
  .floating-action-dock .dock-action:last-child { --tooltip-shift-x: -16px; }
  .icon-button::after, .dock-action::after { content: attr(aria-label); position: absolute; left: 50%; z-index: 40; width: max-content; max-width: 160px; padding: 6px 9px; border: 1px solid color-mix(in srgb, var(--border), transparent 38%); border-radius: var(--radius-control); background: color-mix(in srgb, var(--bg-elevated), transparent 12%); color: var(--text); box-shadow: var(--glass-rim-shadow); backdrop-filter: blur(12px) saturate(1.2); font-size: var(--fs-xs); font-weight: 700; line-height: 1.2; white-space: nowrap; opacity: 0; pointer-events: none; transform: translateX(calc(-50% + var(--tooltip-shift-x, 0px))) translateY(4px) scale(0.98); transition: opacity var(--duration-fast) var(--ym-ease-out), transform var(--duration-fast) var(--ym-ease-out); }
  .icon-button::after {
    top: calc(100% + 8px);
    transform-origin: top center;
  }
  .dock-action::after {
    bottom: calc(100% + 8px);
    transform-origin: bottom center;
  }
  .icon-button:focus-visible:not(.tooltip-suppressed)::after, .dock-action:focus-visible:not(.tooltip-suppressed)::after, .icon-button.touch-tooltip-open::after, .dock-action.touch-tooltip-open::after { opacity: 1; transform: translateX(calc(-50% + var(--tooltip-shift-x, 0px))) translateY(0) scale(1); transition-delay: 0ms; }
  .icon-button.tooltip-suppressed::after, .dock-action.tooltip-suppressed::after { opacity: 0; transition-delay: 0ms; }
  :host([data-theme="light"]) .icon-button::after, :host([data-theme="light"]) .dock-action::after { background: color-mix(in srgb, var(--bg-elevated), transparent 10%); }
  .subtitle-actions { display: inline-flex; align-items: center; gap: 8px; }
  @starting-style {
    .floating-action-dock { opacity: 0; transform: translateX(0) translateY(8px) scale(0.96); }
    .floating-action-dock .dock-action { opacity: 0; transform: translateY(4px) scale(0.96); }
    .dock-status-wing { opacity: 0; transform: translateX(6px); }
    .dock-status-divider { opacity: 0; }
  }
  @keyframes ym-dock-status-spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
  @keyframes ym-translate-icon-fade {
    0%, 100% { opacity: 0.42; }
    50% { opacity: 1; }
  }
  @keyframes ym-action-feedback-crossfade { from { opacity: 0.62; } to { opacity: 1; } }
  .panel-settings { position: relative; flex: 1 1 auto; min-height: 0; border-radius: var(--radius-panel); container-type: inline-size; container-name: panel; overflow-x: hidden; overflow-y: auto; scrollbar-gutter: stable; padding: 10px var(--rail-x) 60px; overscroll-behavior-y: contain; scrollbar-width: none; -ms-overflow-style: none; opacity: 1; transform: translateX(0); transition: opacity ${SETTINGS_ENTER_MS}ms var(--ym-ease-out), transform ${SETTINGS_ENTER_MS}ms var(--ym-ease-out); }
  .panel-settings::-webkit-scrollbar {
    width: 0;
    height: 0;
    display: none;
  }
  .settings-head-blur {
    position: absolute;
    top: -10px;
    left: 0;
    right: 0;
    height: 104px;
    z-index: -1;
    border-radius: var(--radius-panel) var(--radius-panel) 0 0;
    pointer-events: none;
    background: linear-gradient(to bottom, color-mix(in srgb, var(--bg), transparent 8%) 0%, color-mix(in srgb, var(--bg), transparent 8.3%) 10%, color-mix(in srgb, var(--bg), transparent 12.4%) 20%, color-mix(in srgb, var(--bg), transparent 22.1%) 30%, color-mix(in srgb, var(--bg), transparent 36.2%) 40%, color-mix(in srgb, var(--bg), transparent 52.8%) 50%, color-mix(in srgb, var(--bg), transparent 69.5%) 60%, color-mix(in srgb, var(--bg), transparent 83.9%) 70%, color-mix(in srgb, var(--bg), transparent 94.1%) 80%, color-mix(in srgb, var(--bg), transparent 99.1%) 90%, transparent 100%);
  }
  .panel-settings.entering { transition-duration: ${SETTINGS_ENTER_MS}ms; }
  .panel-settings.exiting {
    opacity: 0;
    transform: translateX(12px);
    transition-duration: var(--duration-exit);
    transition-timing-function: var(--ym-ease-in);
    pointer-events: none;
  }
  @starting-style { .panel-settings.entering { opacity: 0; transform: translateX(18px); } }
  .settings-head { position: sticky; top: 0; z-index: 30; isolation: isolate; display: flex; align-items: center; justify-content: space-between; margin: -10px calc(var(--rail-x) * -1) 18px; padding: 16px 22px 12px; background: transparent; border-bottom: 1px solid transparent; cursor: grab; user-select: none; transition: background var(--duration-base) var(--ym-ease-out), border-color var(--duration-base) var(--ym-ease-out); }
  .settings-head.scrolled { background: transparent; backdrop-filter: none; border-bottom-color: transparent; }
  .settings-sync-status { display: inline-flex; align-items: center; gap: 5px; padding: 5px 11px; border-radius: var(--radius-settings-icon); background: color-mix(in srgb, var(--success), transparent 86%); color: var(--success); font-size: var(--fs-xs); font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; opacity: 0; transform: translateY(-2px); pointer-events: none; transition: opacity var(--duration-base) var(--ym-ease-out), transform var(--duration-base) var(--ym-ease-out); }
  .settings-sync-status.visible { opacity: 1; transform: translateY(0); }
  .settings-sync-status svg { width: 13px; height: 13px; flex: 0 0 auto; }
  .settings-back, .settings-save, .settings-pill-action { display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; padding: 8px 16px; background: var(--btn-sec-bg); color: var(--text); font-size: var(--fs-s); font-weight: 700; white-space: nowrap; flex-shrink: 0; box-shadow: var(--btn-sec-shadow); transition-property: background, color, box-shadow, transform, scale; transition-duration: var(--duration-fast); transition-timing-function: var(--ym-ease-out); }
  .settings-back { padding: 8px 16px 8px 12px; }
  .settings-back:focus-visible, .settings-save:focus-visible, .settings-pill-action:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .settings-back:active, .settings-back.pressed, .settings-pill-action:active, .settings-pill-action.pressed { transform: translateY(1px); background: var(--btn-sec-bg-active); box-shadow: var(--btn-sec-shadow-active); }
  .settings-back svg { width: 16px; height: 16px; }
  .settings-save, .settings-pill-action { min-width: 88px; justify-content: center; }
  .settings-save, .settings-save.success, .settings-pill-action.success { background: var(--btn-pri-bg); color: var(--bg); box-shadow: var(--btn-pri-shadow); }
  .settings-pill-action.confirming { background: color-mix(in srgb, var(--danger), transparent 85%); color: var(--danger); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--danger), transparent 48%); }
  .settings-group {
    margin: 0 0 24px;
  }
  .settings-group-provider > .settings-group-web {
    margin-top: 12px;
  }
  .settings-group h2 {
    margin: 0 0 10px;
    color: var(--text);
    font-size: var(--fs-l);
    font-weight: 800;
    letter-spacing: -0.01em;
    line-height: 1.4;
    text-wrap: balance;
    scroll-margin-top: 64px;
  }
  .settings-card {
    border: 1px solid color-mix(in srgb, var(--border), transparent 20%);
    border-radius: var(--radius-settings-card);
    background: color-mix(in srgb, var(--bg-elevated), transparent 58%);
    overflow: visible;
  }
  .custom-provider-list {
    display: grid;
    gap: 10px;
    margin-top: 12px;
    overflow: visible;
  }
  .settings-group-provider .settings-group-web .settings-card + .settings-card { margin-top: 10px; }
  .custom-provider-group { position: relative; border: 1px solid color-mix(in srgb, var(--border), transparent 24%); border-radius: var(--radius-settings-card); background: color-mix(in srgb, var(--bg-elevated), transparent 64%); overflow: visible; interpolate-size: allow-keywords; }
  .custom-provider-group::details-content { block-size: 0; opacity: 0; overflow: clip; transition: block-size 240ms var(--ym-ease-out), opacity var(--duration-opacity-fast) var(--ym-ease-in), content-visibility 240ms allow-discrete; }
  .custom-provider-group[open]::details-content { block-size: auto; opacity: 1; overflow: visible; transition: block-size 240ms var(--ym-ease-out), opacity 180ms var(--ym-ease-out) 30ms, content-visibility 240ms allow-discrete; }
  .custom-provider-summary { min-height: 44px; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 0 14px; border-radius: var(--radius-settings-card); color: var(--text); font-size: var(--fs-m); font-weight: 800; list-style: none; cursor: pointer; }
  .custom-provider-summary:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .custom-provider-summary::-webkit-details-marker { display: none; }
  .custom-provider-actions { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; }
  .custom-provider-chevron { display: inline-grid; place-items: center; color: var(--muted); transition: transform var(--duration-fast) var(--ym-ease-out); }
  .custom-provider-chevron svg { transition: transform var(--duration-fast) var(--ym-ease-out); }
  details[open] .custom-provider-chevron svg { transform: rotate(180deg); }
  .custom-provider-summary svg, .provider-model-head svg, .provider-model-row svg { width: 16px; height: 16px; flex: 0 0 auto; }
  .custom-provider-card { border: 0; border-top: 1px solid color-mix(in srgb, var(--border), transparent 30%); border-radius: 0; background: transparent; overflow: visible; }
  @keyframes ym-provider-card-reveal { from { opacity: 0; transform: translateY(-4px) scale(0.985); } to { opacity: 1; transform: translateY(0) scale(1); } }
  .custom-provider-group[data-provider-revealing="true"] .custom-provider-card { transform-origin: top center; animation: ym-provider-card-reveal 160ms var(--ym-ease-out) both; }
  .provider-model-config { position: relative; display: grid; gap: 10px; padding: 12px 14px 14px; border-top: 1px solid color-mix(in srgb, var(--border), transparent 28%); contain: layout paint; }
  .provider-model-head { display: grid; grid-template-columns: 1fr auto auto; align-items: center; gap: 8px; color: var(--text); font-size: var(--fs-s); font-weight: 800; contain: layout paint; }
  .provider-model-head .icon-mini {
    width: 28px;
    height: 28px;
    min-width: 28px;
    flex: 0 0 28px;
    box-sizing: border-box;
    padding: 0;
    line-height: 0;
    overflow: hidden;
    scale: 1;
  }
  .provider-model-head .icon-mini:hover,
  .provider-model-head .icon-mini:active,
  .provider-model-head .icon-mini.loading,
  .provider-model-head .icon-mini.success,
  .provider-model-head .icon-mini.failure {
    scale: 1;
  }
  .provider-model-head .icon-mini svg { transition: transform var(--duration-fast) var(--ym-ease-out), opacity var(--duration-fast) var(--ym-ease-out); }
  .provider-model-head .icon-mini:active svg { transform: scale(0.96); }
  .provider-model-head [data-action='fetch-provider-models'] {
    appearance: none;
    display: inline-grid;
    place-items: center;
    contain: layout paint;
    position: relative;
    box-sizing: border-box;
    width: 28px;
    height: 28px;
    min-width: 28px;
    min-height: 28px;
    max-width: 28px;
    max-height: 28px;
    margin: 0;
    border: 0;
    padding: 0;
    transform: none;
    translate: 0 0;
  }
  .provider-model-head [data-action='fetch-provider-models'] svg, .provider-model-head [data-action='fetch-provider-models']:hover svg, .provider-model-head [data-action='fetch-provider-models']:active svg, .provider-model-head [data-action='fetch-provider-models'].loading svg, .provider-model-head [data-action='fetch-provider-models'].success svg, .provider-model-head [data-action='fetch-provider-models'].failure svg {
    transform: none;
  }
  .provider-fetch-icon-stack {
    position: relative;
    width: 16px;
    height: 16px;
    min-width: 16px;
    max-width: 16px;
    display: block;
    flex: 0 0 16px;
    overflow: hidden;
    pointer-events: none;
  }
  .provider-fetch-icon { position: absolute; inset: 0; display: grid; place-items: center; opacity: 0; transition: opacity var(--duration-fast) var(--ym-ease-out); }
  .provider-fetch-icon svg { display: block; width: 16px; height: 16px; min-width: 16px; max-width: 16px; }
  .provider-fetch-icon.search { opacity: 1; }
  .provider-model-head [data-action='fetch-provider-models'].success .provider-fetch-icon, .provider-model-head [data-action='fetch-provider-models'].failure .provider-fetch-icon { opacity: 0; }
  .provider-model-head [data-action='fetch-provider-models'].success .provider-fetch-icon.check, .provider-model-head [data-action='fetch-provider-models'].failure .provider-fetch-icon.failure { opacity: 1; }
  .provider-model-head [data-action='fetch-provider-models'].loading svg { animation: none; }
  .provider-model-head [data-action='fetch-provider-models'].loading .provider-fetch-icon.search { opacity: 0.74; }
  .provider-key-control { position: relative; display: inline-flex; align-items: center; width: 100%; min-width: 142px; max-width: 190px; }
  .icon-mini {
    position: relative;
    width: 28px;
    height: 28px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: 999px;
    background: var(--surface-secondary);
    color: var(--muted);
    box-shadow: inset 0 0 0 transparent;
    cursor: pointer;
    transition-property: background, color, box-shadow, transform, scale;
    transition-duration: var(--duration-fast);
    transition-timing-function: var(--ym-ease-out);
  }
  .icon-mini:not([data-action='fetch-provider-models']) svg { width: 15px; height: 15px; }
  .icon-mini:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .icon-mini:not([data-action='fetch-provider-models']):active, .icon-mini:not([data-action='fetch-provider-models']).pressed { transform: translateY(1px); box-shadow: var(--btn-ghost-well); }
  .provider-key-control .icon-mini, .shortcut-controls .shortcut-link {
    position: absolute;
    top: 4px;
    bottom: 4px;
    right: 4px;
    margin-block: auto;
    min-width: 0;
    border-radius: 999px;
    background: var(--inset-btn-bg);
    box-shadow: var(--inset-btn-shadow);
    backdrop-filter: blur(12px) saturate(1.35);
  }
  .provider-key-control .icon-mini svg, .shortcut-controls .shortcut-link svg { width: 14px; height: 14px; }
  .provider-key-control .icon-mini:active, .provider-key-control .icon-mini.pressed, .shortcut-controls .shortcut-link:active, .shortcut-controls .shortcut-link.pressed { transform: none; scale: 0.94; box-shadow: var(--btn-ghost-well); }
  .icon-mini.loading {
    color: var(--text);
  }
  .icon-mini.loading:hover,
  .icon-mini.loading:active {
    scale: 1;
    transform: none;
  }
  .icon-mini.loading svg { animation: ym-icon-pulse 900ms linear infinite; }
  .icon-mini.success { color: var(--success); background: color-mix(in srgb, var(--success), transparent 86%); }
  .icon-mini.failure { color: var(--danger); background: color-mix(in srgb, var(--danger), transparent 86%); }
  @keyframes ym-icon-pulse {
    0%, 100% { opacity: 0.52; }
    50% { opacity: 1; }
  }
  .provider-model-list { display: grid; gap: 8px; grid-auto-rows: 38px; align-content: start; height: var(--provider-model-list-height); min-height: 0; max-height: 222px; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable; padding-inline-end: 2px; contain: layout paint; transition: none; }
  .provider-model-candidates {
    box-sizing: border-box;
    position: absolute;
    z-index: 24;
    max-height: 224px;
    display: grid;
    grid-auto-rows: 34px;
    align-content: start;
    gap: 6px;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--settings-popover-pad);
    border: 1px solid color-mix(in srgb, var(--border), transparent 35%);
    border-radius: var(--radius-settings-popover);
    background: color-mix(in srgb, var(--bg-elevated), transparent 34%);
    box-shadow: inset 1.5px 1.5px 1px -1px rgba(255, 255, 255, 0.20), inset -1.5px -1.5px 1px -1px rgba(255, 255, 255, 0.07), inset 0 0 0 0.5px rgba(255, 255, 255, 0.06), 0 8px 24px rgba(40, 36, 32, 0.14);
    backdrop-filter: blur(20px) saturate(1.1);
    opacity: 1;
    transform: translateY(0) scale(1);
    transform-origin: top right;
    transition: opacity var(--duration-opacity-fast) var(--ym-ease-out), transform 220ms var(--ym-ease-spring-soft);
    will-change: opacity, transform;
  }
  .provider-model-candidates.has-search, .provider-model-candidates:has(> .provider-model-search-wrap) { display: flex; flex-direction: column; overflow: hidden; }
  @starting-style {
    .provider-model-candidates { opacity: 0; transform: translateY(-4px) scale(0.98); }
    .provider-model-candidates.flip-up { opacity: 0; transform: translateY(4px) scale(0.98); }
  }
  .provider-model-candidates.flip-up { transform-origin: bottom right; }
  .provider-model-candidates.closing {
    opacity: 0;
    transform: translateY(-4px) scale(0.98);
    pointer-events: none;
    transition: opacity var(--duration-exit) var(--ym-ease-in), transform var(--duration-exit) var(--ym-ease-in);
  }
  .provider-model-candidates.flip-up.closing { transform: translateY(4px) scale(0.98); }
  .provider-model-search-wrap { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 6px; padding: 0 0 6px; border-bottom: 1px solid color-mix(in srgb, var(--border), transparent 36%); background: color-mix(in srgb, var(--bg-elevated), transparent 12%); }
  .provider-model-search-wrap svg { width: 14px; height: 14px; flex: 0 0 auto; color: var(--soft); }
  .provider-model-search { box-sizing: border-box; width: 100%; min-width: 0; height: 30px; border: 0; border-radius: var(--radius-settings-popover-item); padding: 0 10px; background: color-mix(in srgb, var(--text), transparent 92%); color: var(--text); font: inherit; font-size: var(--fs-xs); font-weight: 600; outline: none; transition: box-shadow var(--duration-fast) var(--ym-ease-out); }
  .provider-model-search::placeholder { color: var(--soft); }
  .provider-model-search:focus { box-shadow: inset 0 0 0 1.5px var(--accent); }
  .provider-model-candidates-scroll { flex: 1 1 auto; min-height: 0; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; display: grid; grid-auto-rows: 34px; align-content: start; gap: 6px; }
  .provider-empty-hint { padding: 12px 10px; text-align: center; color: var(--soft); font-size: var(--fs-xs); font-weight: 600; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .provider-model-list .provider-empty-hint { box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 38px; padding: 0 10px; border-radius: var(--radius-settings-control); border: 1px dashed color-mix(in srgb, var(--border), transparent 15%); text-align: left; color: var(--soft); font-size: var(--fs-xs); font-weight: 600; }
  .provider-empty-action { padding: 4px 8px; border-radius: var(--radius-settings-input-icon); background: transparent; color: var(--accent); font-size: var(--fs-xs); font-weight: 700; white-space: nowrap; flex-shrink: 0; transition: background var(--duration-fast) var(--ym-ease-out), color var(--duration-fast) var(--ym-ease-out); }
  .provider-empty-action:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .provider-model-candidate { box-sizing: border-box; height: 34px; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 28px; align-items: center; gap: 8px; padding: 3px 3px 3px 10px; border-radius: var(--radius-settings-popover-item); background: color-mix(in srgb, var(--text), transparent 93%); color: var(--text); font-size: var(--fs-xs); font-weight: 700; transition: background var(--duration-fast) var(--ym-ease-out), color var(--duration-fast) var(--ym-ease-out), opacity var(--duration-fast) var(--ym-ease-out); }
  .provider-model-candidate[hidden] { display: none; }
  .provider-model-candidate:active { opacity: 0.86; }
  .provider-model-candidate .icon-mini { border-radius: var(--radius-settings-popover-item-icon); }
  .provider-model-candidate .icon-mini:active { scale: 0.96; }
  .provider-model-candidate span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .provider-model-row { min-height: 38px; display: grid; grid-template-columns: 68px minmax(0, 1fr) 28px; align-items: center; justify-content: stretch; gap: 10px; color: var(--muted); font-size: var(--fs-xs); font-weight: 700; }
  .provider-model-row[data-entering="true"] { opacity: 1; transform: translateY(0) scale(1); transition: opacity var(--duration-fast) var(--ym-ease-out), transform var(--duration-fast) var(--ym-ease-out); }
  @starting-style { .provider-model-row[data-entering="true"] { opacity: 0; transform: translateY(4px) scale(0.98); } }
  .provider-model-row input[data-panel-provider-model-id] { box-sizing: border-box; width: 142px; min-width: 142px; max-width: 142px; justify-self: end; height: 36px; border: 0; border-radius: 999px; padding: 0 14px; background: color-mix(in srgb, var(--text), transparent 90%); color: var(--text); font: inherit; font-size: var(--fs-s); font-weight: 700; outline: none; }
  .provider-model-row input[data-panel-provider-model-id][data-needs-value="true"] { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent), transparent 48%); background: color-mix(in srgb, var(--text), transparent 90%); }
  .provider-model-row input[data-panel-provider-model-id]:focus-visible { box-shadow: inset 0 0 0 1.5px var(--accent); }
  .shortcut-controls { position: relative; display: inline-flex; align-items: center; width: 142px; min-width: 142px; max-width: 142px; }
  .shortcut-display { box-sizing: border-box; width: 142px; min-width: 0; max-width: 142px; height: 36px; border: 0; border-radius: 999px; padding: 0 40px 0 14px; background: color-mix(in srgb, var(--text), transparent 90%); color: var(--text); font: inherit; font-size: var(--fs-s); font-weight: 800; outline: none; text-align: left; }
  .shortcut-display:focus-visible { box-shadow: inset 0 0 0 1.5px var(--accent); }
  .settings-row { position: relative; min-height: 58px; display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 0 14px; color: var(--text); font-size: var(--fs-m); font-weight: 700; }
  .settings-row.stacked { flex-direction: column; align-items: stretch; gap: 8px; padding: 12px 14px; }
  .settings-row > span:first-child, .settings-row > label > span:first-child { flex: 0 1 auto; min-width: 0; white-space: nowrap; }
  .panel-segmented { position: relative; display: inline-flex; align-items: center; box-sizing: border-box; min-width: 142px; height: 34px; padding: var(--settings-segmented-pad); border-radius: 999px; background: var(--surface-secondary); box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.12); isolation: isolate; overflow: visible; }
  [data-panel-segmented="subtitleTranslationTarget"] { min-width: 152px; }
  :host([data-theme="light"]) .panel-segmented { box-shadow: inset 0 1px 2px rgba(15, 23, 42, 0.08); }
  .settings-row.stacked .panel-segmented { width: 100%; }
  .panel-segmented-indicator { position: absolute; left: 0; top: var(--settings-segmented-pad); height: 28px; border-radius: 999px; background: var(--bg-elevated); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 1px 4px var(--shadow-color-light), 0 2px 6px rgba(0, 0, 0, 0.16); pointer-events: none; z-index: -1; transition-property: transform, width; transition-duration: var(--duration-base); transition-timing-function: var(--ym-ease-out); }
  :host([data-theme="light"]) .panel-segmented-indicator { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.92), 0 1px 4px var(--shadow-color-light), 0 2px 6px rgba(15, 23, 42, 0.08); }
  .panel-segmented-option { flex: 1 1 0; min-width: 0; position: relative; z-index: 1; height: 28px; border: 0; border-radius: 999px; padding: 0 12px; font: inherit; font-size: var(--fs-xs); font-weight: 700; color: var(--muted); background: transparent; white-space: nowrap; cursor: pointer; transition: color var(--duration-fast) var(--ym-ease-out); }
  .panel-segmented-option[aria-checked="true"] { color: var(--text); }
  .panel-segmented-option:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .panel-segmented-option:disabled { opacity: 0.45; cursor: default; }
  .panel-popconfirm-anchor { position: relative; display: inline-flex; align-items: center; }
  .panel-popconfirm { position: absolute; right: 0; bottom: calc(100% + 8px); z-index: 46; box-sizing: border-box; width: min(244px, calc(100vw - 48px)); margin: 0; padding: 13px 14px; border: 1px solid color-mix(in srgb, var(--border), transparent 20%); border-radius: var(--radius-settings-popover); background: color-mix(in srgb, var(--bg-elevated), transparent 10%); color: var(--text); box-shadow: var(--glass-rim-shadow); backdrop-filter: blur(18px) saturate(1.3); transform-origin: bottom right; opacity: 0; pointer-events: none; transform: translateY(6px) scale(0.96); transition: opacity var(--duration-exit) var(--ym-ease-in), transform var(--duration-exit) var(--ym-ease-in); }
  .panel-popconfirm.open { opacity: 1; pointer-events: auto; transform: translateY(0) scale(1); transition: opacity var(--duration-opacity-fast) var(--ym-ease-out), transform 200ms var(--ym-ease-spring-soft); }
  .panel-popconfirm.closing { opacity: 0; pointer-events: none; transform: translateY(4px) scale(0.97); }
  @starting-style { .panel-popconfirm.open { opacity: 0; transform: translateY(6px) scale(0.96); } }
  .panel-popconfirm-title { margin: 0 0 4px; color: var(--text); font-size: var(--fs-s); font-weight: 800; line-height: 1.35; text-wrap: balance; }
  .panel-popconfirm-desc { margin: 0 0 12px; color: var(--muted); font-size: var(--fs-xs); font-weight: 500; line-height: 1.5; text-wrap: pretty; }
  .panel-popconfirm-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
  .panel-popconfirm-cancel, .panel-popconfirm-confirm { display: inline-flex; align-items: center; justify-content: center; height: 30px; padding: 0 12px; border-radius: var(--radius-settings-icon); font-size: var(--fs-xs); font-weight: 700; white-space: nowrap; flex-shrink: 0; transition-property: background, color, box-shadow, filter, transform; transition-duration: var(--duration-fast); transition-timing-function: var(--ym-ease-out); }
  .panel-popconfirm-cancel:focus-visible, .panel-popconfirm-confirm:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .panel-popconfirm-cancel { background: var(--btn-sec-bg); color: var(--text); box-shadow: var(--btn-sec-shadow); }
  .panel-popconfirm-cancel:active, .panel-popconfirm-cancel.pressed { transform: translateY(1px); background: var(--btn-sec-bg-active); box-shadow: var(--btn-sec-shadow-active); }
  .panel-popconfirm-confirm { background: var(--btn-danger-bg); color: #ffffff; box-shadow: var(--btn-danger-shadow); }
  .panel-popconfirm-confirm:active, .panel-popconfirm-confirm.pressed { transform: translateY(1px); background: var(--btn-danger-bg-active); box-shadow: var(--btn-danger-shadow-active); }
  @container panel (max-width: 320px) {
    .settings-row { flex-wrap: wrap; gap: 6px; padding: 10px 14px; }
    .settings-row > span:first-child, .settings-row > label > span:first-child { flex: 1 1 100%; }
    .settings-select, .panel-segmented, [data-panel-segmented="subtitleTranslationTarget"], .provider-key-control, .settings-provider-control, input.settings-provider-control { flex: 1 1 100%; width: 100%; min-width: 0; max-width: none; }
  }
  .settings-row + .settings-row { border-top: 1px solid color-mix(in srgb, var(--border), transparent 28%); }
  .deepseek-web-status-row .icon-mini { margin-left: auto; }
  .settings-row input[type="number"], .settings-row input[data-panel-provider-model], .settings-row input[data-panel-provider-field] { min-width: 142px; max-width: 190px; height: 36px; border: 0; border-radius: 999px; padding: 0 14px; background: color-mix(in srgb, var(--text), transparent 90%); color: var(--text); font: inherit; font-size: var(--fs-s); font-weight: 700; outline: none; }
  .provider-key-control input[data-panel-provider-field] { box-sizing: border-box; width: 100%; min-width: 0; max-width: none; padding-right: 40px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .provider-key-control input[data-panel-provider-field]:focus { padding-right: 12px; }
  .settings-row input[type="number"]:focus-visible, .settings-row input[data-panel-provider-model]:focus-visible, .settings-row input[data-panel-provider-field]:focus-visible { box-shadow: inset 0 0 0 1.5px var(--accent); }
  .settings-row input[type="number"] { appearance: textfield; font-variant-numeric: tabular-nums; }
  .settings-row input[type="number"]::-webkit-outer-spin-button, .settings-row input[type="number"]::-webkit-inner-spin-button { appearance: none; -webkit-appearance: none; margin: 0; }
  .settings-row input[data-panel-setting="pageCacheLimit"] { box-sizing: border-box; width: 142px; min-width: 142px; max-width: 142px; }
  input.settings-provider-control { box-sizing: border-box; width: 142px; min-width: 142px; max-width: 142px; flex: 0 0 142px; }
  .custom-provider-card > .settings-row > input { box-sizing: border-box; width: 100%; }
  .settings-select { position: relative; flex: 0 1 auto; min-width: 142px; max-width: 214px; }
  @container panel (max-width: 320px) {
    .settings-select, input.settings-provider-control { flex: 1 1 100%; width: 100%; min-width: 0; max-width: none; }
  }
  .settings-select summary { list-style: none; }
  .settings-select summary::-webkit-details-marker { display: none; }
  .settings-select-trigger {
    box-sizing: border-box;
    width: 100%;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    border-radius: 999px;
    padding: 0 12px 0 14px;
    background: var(--btn-sec-bg);
    color: var(--text);
    font-size: var(--fs-s);
    font-weight: 700;
    box-shadow: var(--btn-sec-shadow);
    cursor: pointer;
    transition-property: background, color, box-shadow, transform, scale;
    transition-duration: var(--duration-fast);
    transition-timing-function: var(--ym-ease-out);
  }
  .settings-select-trigger:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .settings-select-trigger:active, .settings-select-trigger.pressed { transform: translateY(1px); background: var(--btn-sec-bg-active); box-shadow: var(--btn-sec-shadow-active); }
  .settings-select-trigger svg { width: 16px; height: 16px; flex: 0 0 auto; transition: transform var(--duration-fast) var(--ym-ease-in-out); }
  .settings-select[open] > .settings-select-trigger { background: color-mix(in srgb, var(--text), transparent 93%); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--border), transparent 20%); color: var(--text); }
  .settings-select[open] .settings-select-trigger svg { transform: rotate(180deg); }
  .settings-select-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .settings-select-menu {
    position: absolute;
    box-sizing: border-box;
    top: calc(100% + 8px);
    left: 0;
    right: 0;
    width: 100%;
    min-width: 100%;
    max-width: 100%;
    max-height: 220px;
    padding: var(--settings-select-menu-pad);
    border-radius: var(--radius-settings-menu);
    background: color-mix(in srgb, var(--bg-elevated), transparent 16%);
    backdrop-filter: blur(24px) saturate(1.2);
    overflow-y: auto;
    pointer-events: none;
    transform-origin: top right;
  }
  .settings-select-menu .liquid-option { pointer-events: auto; border-radius: var(--radius-settings-menu-option); }
  :host([data-theme="light"]) .settings-select-menu { background: color-mix(in srgb, var(--bg-elevated), transparent 16%); }
  .settings-select-up .settings-select-menu {
    top: auto;
    bottom: calc(100% + 8px);
    transform-origin: bottom right;
    transform: translateY(4px) scale(0.98);
  }
  .settings-select-up.closing .settings-select-menu {
    transform: translateY(4px) scale(0.98);
  }
  .panel-switch { cursor: pointer; }
  .panel-switch input { position: absolute; opacity: 0; pointer-events: none; }
  .switch-control { position: relative; width: 56px; height: 25px; flex: 0 0 auto; border-radius: 999px; overflow: visible; background: var(--switch-track-off); transition: background var(--duration-fast) var(--ym-ease-out); }
  .switch-control::after {
    content: "";
    position: absolute;
    left: 2px;
    top: 2px;
    width: 33px;
    height: 21px;
    border-radius: 999px;
    background: #ffffff;
    box-shadow: 0 4px 12px rgba(40, 36, 32, 0.22);
    transition: transform 220ms var(--ym-ease-overshoot), background var(--duration-fast) var(--ym-ease-out);
  }
  .panel-switch input:checked + span + .switch-control { background: #34C759; }
  .panel-switch input:checked + span + .switch-control::after { transform: translateX(19px); background: #ffffff; }
  .panel-switch input:disabled + span + .switch-control { background: var(--switch-track-off); opacity: 0.48; cursor: default; }
  .subtitle-view { padding: 0 var(--rail-x) 18px; scrollbar-gutter: stable; }
  .subtitle-track { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .subtitle-item { position: relative; display: flex; gap: 14px; align-items: baseline; cursor: pointer; margin: 0 -10px; padding: 8px 10px 8px 13px; border-radius: var(--radius-control); transition-property: background, box-shadow, opacity, color; transition-duration: var(--duration-fast); transition-timing-function: var(--ym-ease-out); }
  .subtitle-item::before { content: ""; position: absolute; left: 3px; top: 9px; bottom: 9px; width: 2px; border-radius: 999px; background: var(--accent); opacity: 0; pointer-events: none; transition: opacity var(--duration-fast) var(--ym-ease-out); }
  .subtitle-item.active { background: color-mix(in srgb, var(--accent), transparent 72%); opacity: 1; }
  .subtitle-item.active::before { opacity: 1; }
  :host([data-theme="light"]) .subtitle-item.active { background: color-mix(in srgb, var(--accent), transparent 82%); }
  .subtitle-time { flex: 0 0 auto; min-width: 42px; color: color-mix(in srgb, var(--soft), transparent 8%); font-size: var(--fs-xs); font-weight: 600; font-variant-numeric: tabular-nums; }
  .subtitle-text {
    flex: 1 1 auto;
    color: color-mix(in srgb, var(--muted), var(--soft) 18%);
    font-size: var(--fs-s);
    font-weight: 400;
    line-height: 1.42;
    text-wrap: pretty;
  }
  .subtitle-original { color: color-mix(in srgb, var(--muted), var(--soft) 16%); }
  .subtitle-bilingual { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
  .subtitle-bilingual .subtitle-translated { color: color-mix(in srgb, var(--text), var(--muted) 18%); font-weight: 500; text-decoration-line: underline; text-decoration-style: dashed; text-decoration-thickness: 1px; text-underline-offset: 4px; text-decoration-color: color-mix(in srgb, var(--text), transparent 42%); }
  .subtitle-item.active .subtitle-time { color: var(--accent); }
  .subtitle-item.active .subtitle-text { color: var(--text); font-weight: 400; }
  .subtitle-fallback { margin: 12px 0; color: var(--muted); font-size: var(--fs-s); }
  .subtitle-plain { margin: 0; padding: 16px; border-radius: var(--radius-block); background: var(--bg-elevated); color: var(--text); font-size: var(--fs-s); line-height: 1.6; white-space: pre-wrap; word-wrap: break-word; overflow-x: hidden; overflow-y: auto; overscroll-behavior-y: contain; }
  .overview { display: flex; flex-direction: column; gap: 12px; margin: 0 0 22px; padding: 0 var(--summary-edge-pad, 12px) 0 var(--summary-rail-x, 8px); }
  .overview-text { font-family: var(--ym-font-sans); color: var(--muted); font-size: var(--fs-s); font-weight: 400; line-height: 1.5; text-wrap: pretty; }
  .summary-stream-overview .overview { padding-top: 8px; margin-bottom: 12px; }
  .summary-stream-overview .overview-text { font-variant-numeric: tabular-nums; }
  .summary-stream-overview .summary-tree-loading { min-height: 18px; padding: 0 var(--summary-edge-pad, 12px) 0 var(--summary-rail-x, 8px); }
  .summary-stream-overview .summary-tree-loading .streaming-sparkle { margin-left: 0; }
  .summary-stream-pending .overview-text { min-height: 24px; display: flex; align-items: center; }
  .summary-stream-pending .streaming-sparkle { margin-left: 0; }
  .streaming-sparkle { position: relative; display: inline-block; width: 22px; height: 18px; margin-left: 6px; vertical-align: -3px; color: color-mix(in srgb, var(--text), var(--accent) 18%); }
  .streaming-sparkle-star {
    position: absolute;
    display: block;
    width: var(--spark-size);
    height: var(--spark-size);
    opacity: 0.48;
    transform: scale(0.88);
    transform-origin: center;
    animation: ym-sparkle-breathe 900ms linear var(--spark-delay, 0ms) infinite;
  }
  .streaming-sparkle-star.large { --spark-size: 14px; --spark-delay: 0ms; right: 0; top: 2px; }
  .streaming-sparkle-star.medium { --spark-size: 9.5px; --spark-delay: -600ms; left: 2px; bottom: 1px; }
  .streaming-sparkle-star.small { --spark-size: 7px; --spark-delay: -300ms; left: 5px; top: 0; }
  @keyframes ym-sparkle-breathe {
    0%, 100% { opacity: 0.24; }
    42% { opacity: 0.98; }
    68% { opacity: 0.5; }
  }
  .tree-section[data-stream-entering="true"], li[data-stream-entering="true"] { opacity: 1; transform: translateY(0); transition: opacity var(--duration-fast) var(--ym-ease-out), transform var(--duration-fast) var(--ym-ease-out); }
  @starting-style { .tree-section[data-stream-entering="true"], li[data-stream-entering="true"] { opacity: 0; transform: translateY(5px); } }
  .tree { box-sizing: border-box; --summary-rail-x: 8px; --summary-edge-pad: 12px; padding-right: var(--summary-edge-pad); }
  .summary-followup { min-height: 30px; max-width: 100%; box-sizing: border-box; padding: 6px 10px; border-radius: 999px; background: color-mix(in srgb, var(--text), transparent 93%); color: color-mix(in srgb, var(--muted), var(--text) 18%); font-size: var(--fs-xs); font-weight: 700; line-height: 1.35; text-align: left; overflow-wrap: anywhere; transition: background var(--duration-fast) var(--ym-ease-out), color var(--duration-fast) var(--ym-ease-out), scale var(--duration-fast) var(--ym-ease-out); }
  .tree-section {
    position: relative;
    --rail-x: var(--summary-rail-x);
    --content-x: 28px;
    --line-w: 2px;
    --dot: 7px;
    --branch-y: 13px;
    --branch-radius: 10px;
    padding: 0 0 0 var(--content-x);
    margin-left: 0;
    --branch: var(--line-a);
    scroll-margin-top: 20px;
  }
  .tree-section + .tree-section { margin-top: 34px; }
  .tree-section::before {
    content: "";
    position: absolute;
    left: var(--rail-x);
    top: 10px;
    bottom: 0;
    width: var(--line-w);
    border-radius: 999px;
    background: var(--branch);
    background-image: linear-gradient(180deg, var(--branch) 0%, color-mix(in srgb, var(--branch), transparent 24%) 100%);
    transform: translateX(-50%);
  }
  .tree-section.section-1 {
    --branch: var(--line-b);
  }
  .tree-section.section-2 {
    --branch: var(--line-c);
  }
  .tree-section.section-3 { --branch: var(--line-d); }
  .tree-section h3 { margin: 0; color: var(--text); font-size: var(--fs-l); font-weight: 600; letter-spacing: -0.01em; line-height: 1.4; text-wrap: balance; }
  .tree-section-title { display: flex; align-items: center; gap: 8px; margin: 0 0 14px; }
  .node {
    position: absolute;
    border-radius: 50%;
    background: var(--branch);
  }
  .major { width: var(--dot); height: var(--dot); left: calc(var(--rail-x) - var(--dot) / 2); top: 7px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { position: relative; font-family: var(--ym-font-sans); color: var(--text); font-size: var(--fs-m); font-weight: 400; line-height: 1.5; margin: 6px 0; padding-left: 16px; text-wrap: pretty; }
  li::before {
    content: "";
    position: absolute;
    left: calc(var(--rail-x) - var(--content-x) - var(--line-w) / 2);
    top: 0;
    width: calc(var(--content-x) - var(--rail-x));
    height: var(--branch-y);
    border-left: var(--line-w) solid var(--branch);
    border-bottom: var(--line-w) solid var(--branch);
    border-bottom-left-radius: var(--branch-radius);
  }
  li:last-child { margin-bottom: 0; }
  li .minor { width: var(--dot); height: var(--dot); left: calc(var(--dot) / -2); top: calc(var(--branch-y) - var(--dot) / 2); }
  .children { margin-top: 10px; padding-left: 0; border-left: 0; }
  .children li { font-family: var(--ym-font-sans); color: var(--soft); font-size: var(--fs-s); font-weight: 400; padding-left: 24px; margin: 7px 0; }
  :host([data-theme="light"]) .children li { color: color-mix(in srgb, var(--soft), var(--text) 18%); }
  .children li::before, .children .minor { display: none; }
  .children li::after { content: ""; position: absolute; left: 1px; top: 50%; width: 5px; height: 5px; border-radius: 50%; background: var(--soft); transform: translateY(-50%); }
  :host([data-theme="light"]) .children li::after { background: color-mix(in srgb, var(--soft), var(--text) 18%); }
  .summary-child-jump { display: inline; color: inherit; }
  .summary-child-jump-text { transition: color var(--duration-fast) var(--ym-ease-out), opacity var(--duration-fast) var(--ym-ease-out); }
  .summary-child-timestamp { margin-left: 5px; color: var(--soft); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .summary-child-jump-button { position: relative; width: 18px; height: 18px; display: inline-flex; align-items: center; justify-content: center; margin-left: 2px; padding: 0; border-radius: 999px; background: color-mix(in srgb, var(--text), transparent 88%); color: var(--soft); vertical-align: middle; transition: background var(--duration-fast) var(--ym-ease-out), color var(--duration-fast) var(--ym-ease-out), scale var(--duration-fast) var(--ym-ease-out); }
  .summary-child-jump-button:active, .summary-child-jump-button.pressed { scale: 0.97; }
  .summary-child-jump-button svg { width: 10px; height: 10px; stroke: currentColor; stroke-width: 0; stroke-linecap: round; stroke-linejoin: round; fill: currentColor; transition: transform var(--duration-fast) var(--ym-ease-out); }
  .summary-child-jump-button svg path { fill: currentColor; stroke-width: 0; }
  .selection-ask-button {
    position: absolute;
    z-index: 8;
    height: 32px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 0 11px;
    border: 1px solid color-mix(in srgb, var(--border), transparent 34%);
    border-radius: 999px;
    background: color-mix(in srgb, var(--bg-elevated), transparent 24%);
    color: var(--text);
    font-size: var(--fs-xs);
    font-weight: 800;
    line-height: 1;
    box-shadow: 0 6px 18px rgba(40, 36, 32, 0.14);
    backdrop-filter: blur(12px) saturate(1.1);
    opacity: 1;
    transform: translateX(-50%) translateY(0) scale(1);
    transform-origin: bottom center;
    transition-property: opacity, transform, background, scale;
    transition-duration: var(--duration-fast);
    transition-timing-function: var(--ym-ease-out);
  }
  @starting-style { .selection-ask-button { opacity: 0; transform: translateX(-50%) translateY(4px) scale(0.96); } }
  textarea { flex: 1; min-width: 0; resize: none; border: 0; outline: 0; background: transparent; color: var(--text); font: inherit; font-size: var(--fs-s); }
  textarea::placeholder { color: var(--soft); }
  .overview-text, .tree-section h3, .tree-section li, .subtitle-text, .source-text-view .md-body, .setup-desc, .error-box, .panel-popconfirm-desc { text-autospace: normal; text-spacing-trim: trim-start; }
  .source-text-view .md-body pre, .source-text-view .md-body code, .diagnostic-modal-body, input, textarea { text-autospace: no-autospace; text-spacing-trim: space-all; }
  :is(.liquid-menu, .cascade-submenu, .provider-model-candidates, .provider-model-candidates-scroll, .provider-model-list)[data-more-above="true"]:not([data-more-below="true"]) { mask-image: linear-gradient(to bottom, transparent 0, #000 18px, #000 100%); }
  :is(.liquid-menu, .cascade-submenu, .provider-model-candidates, .provider-model-candidates-scroll, .provider-model-list)[data-more-below="true"]:not([data-more-above="true"]) { mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - 18px), transparent 100%); }
  :is(.liquid-menu, .cascade-submenu, .provider-model-candidates, .provider-model-candidates-scroll, .provider-model-list)[data-more-above="true"][data-more-below="true"] { mask-image: linear-gradient(to bottom, transparent 0, #000 18px, #000 calc(100% - 18px), transparent 100%); }
  @container panel (max-width: 340px) {
    .topbar { gap: 6px; grid-template-columns: minmax(0, 1fr) auto auto; }
    .model-select-wrap, .model-current { max-width: 100%; }
    .model-menu .liquid-menu { min-width: 180px; }
    .thinking-slot, .thinking-toggle, .thinking-menu, .thinking-trigger { width: fit-content; max-width: 100%; justify-self: start; flex: 0 0 auto; }
    .thinking-toggle { padding: 4px 6px; gap: 5px; }
    .thinking-toggle .thinking-current { display: none; }
  }
  @container panel (max-width: 330px) {
    .source-text-count { font-size: 11px; }
  }
  @container panel (min-width: 360px) {
    .source-text-view .md-body p { text-align: justify; }
  }
  @media (hover: hover) and (pointer: fine) {
    .model-menu:not([open]) > .model-trigger:hover, .thinking-menu:not([open]) > .thinking-trigger:hover, .thinking-toggle:hover { background: var(--surface-secondary); color: var(--text); }
    .liquid-option:hover { background: color-mix(in srgb, var(--text), transparent 94%); color: var(--text); }
    .liquid-option.active:hover { background: color-mix(in srgb, var(--text), transparent 94%); }
    .liquid-option.cascade-parent-row:hover:not(.is-hovered):not(.is-expanded):not(.is-focused) { background: transparent; color: var(--muted); }
    .icon-button:hover { background: var(--bg-elevated); color: var(--text); }
    .page-row.is-clickable:hover { border-color: color-mix(in srgb, var(--accent), transparent 58%); background: color-mix(in srgb, var(--text), transparent 96%); }
    .page-row.is-clickable.is-source-open:hover { border-color: color-mix(in srgb, var(--accent), transparent 36%); background: color-mix(in srgb, var(--accent), transparent 92%); }
    .page-row.is-clickable:hover .page-source-hint, .page-source-hint:hover { border-color: color-mix(in srgb, var(--border), transparent 12%); background: color-mix(in srgb, var(--text), transparent 88%); color: var(--text); }
    .page-row.is-source-open:hover .page-source-hint, .page-row.is-source-open .page-source-hint:hover { border-color: color-mix(in srgb, var(--accent), transparent 28%); background: color-mix(in srgb, var(--accent), transparent 82%); color: var(--accent); }
    .inline-action:hover { background: color-mix(in srgb, var(--text), transparent 84%); }
    .setup-action:hover { border-color: color-mix(in srgb, var(--accent), transparent 30%); background: var(--btn-sec-bg-hover); box-shadow: var(--btn-sec-shadow-hover); }
    .error-box button:not(.error-secondary):not(.error-ghost):hover { background: var(--btn-pri-bg-hover); box-shadow: var(--btn-pri-shadow-hover); }
    .error-box button.error-secondary:hover { background: var(--btn-sec-bg-hover); box-shadow: var(--btn-sec-shadow-hover); }
    .error-box button.error-ghost:hover { background: var(--surface-secondary); color: var(--text); }
    .empty button[data-action="generate"]:hover { background: color-mix(in srgb, var(--text), transparent 10%); box-shadow: var(--btn-pri-shadow-hover); transform: translateY(-1px); }
    .empty:has(button[data-action="generate"]:hover) .ec .ec-back { transform: translate(-5px, 2px) rotate(-2.2deg); }
    .empty:has(button[data-action="generate"]:hover) .ec .ec-front { transform: translate(2px, -3px) rotate(1deg); }
    .empty:has(button[data-action="generate"]:hover) .ec .ec-spark { transform: translate(1.5px, -2px) rotate(14deg) scale(1.08); }
    .tab:not(.active):hover { opacity: 0.85; scale: 1.02; }
    .dock-action:hover { background: color-mix(in srgb, var(--bg-elevated), transparent 44%); color: var(--text); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18), inset 0 0 0 1px color-mix(in srgb, var(--text), transparent 78%); }
    .settings-back:hover,
    .settings-pill-action:hover {
      background: var(--btn-sec-bg-hover);
      box-shadow: var(--btn-sec-shadow-hover);
    }
    .settings-pill-action.confirming:hover { background: color-mix(in srgb, var(--danger), transparent 78%); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--danger), transparent 40%); }
    .settings-save:hover { background: var(--btn-pri-bg-hover); color: var(--bg); box-shadow: var(--btn-pri-shadow-hover); }
    .icon-mini:hover { background: var(--surface-secondary-hover); color: var(--text); }
    .provider-key-control .icon-mini:hover, .shortcut-controls .shortcut-link:hover { background: var(--inset-btn-bg-hover); color: var(--text); box-shadow: var(--inset-btn-shadow-hover); }
    .icon-mini.danger:hover { background: color-mix(in srgb, var(--danger), transparent 86%); color: var(--danger); }
    .provider-model-candidate:hover { background: color-mix(in srgb, var(--text), transparent 88%); }
    .provider-empty-action:hover { background: color-mix(in srgb, var(--accent), transparent 88%); }
    .settings-select:not([open]) > .settings-select-trigger:hover { background: var(--btn-sec-bg-hover); box-shadow: var(--btn-sec-shadow-hover); }
    .panel-segmented-option:not([aria-checked="true"]):not(:disabled):hover { color: var(--text); }
    .panel-popconfirm-cancel:hover { background: var(--btn-sec-bg-hover); box-shadow: var(--btn-sec-shadow-hover); }
    .panel-popconfirm-confirm:hover { filter: brightness(1.06); }
    .subtitle-item:hover { background: color-mix(in srgb, var(--text), transparent 94%); color: var(--text); opacity: 0.92; }
    .summary-followup:hover { background: color-mix(in srgb, var(--text), transparent 88%); color: var(--text); }
    .source-text-view .md-body a:hover { text-decoration: underline; }
    .children li:hover {
      color: var(--text);
      font-weight: 400;
    }
    :host([data-theme="light"]) .children li:hover, :host([data-theme="light"]) .summary-child-jump:hover .summary-child-jump-text {
      color: #111111;
    }
    .summary-child-jump:hover .summary-child-jump-text { color: var(--text); opacity: 1; text-decoration: none; }
    .summary-child-jump-button:hover { background: color-mix(in srgb, var(--text), transparent 90%); color: var(--text); }
    .summary-child-jump:hover .summary-child-jump-button > svg { transform: translateX(1.5px); }
    .selection-ask-button:hover { background: color-mix(in srgb, var(--bg-elevated), transparent 8%); }
    .icon-button:hover::after, .dock-action:hover::after { opacity: 1; transform: translateX(calc(-50% + var(--tooltip-shift-x, 0px))) translateY(0) scale(1); transition-delay: var(--duration-tooltip-delay); }
    .tooltip-group-warm .icon-button:hover::after, .tooltip-group-warm .dock-action:hover::after { transition-delay: 0ms; }
  }
  @media (hover: none), (pointer: coarse) {
    .tab:not(.active):hover, .subtitle-item:hover, .provider-model-candidate:hover { scale: 1; transform: none; }
    .subtitle-item:hover, .summary-child-jump:hover .summary-child-jump-text { color: inherit; opacity: 1; }
    .provider-model-head .icon-mini:hover svg, .provider-model-head [data-action='fetch-provider-models']:hover svg, .provider-model-candidate:hover { transform: none; }
    .icon-button:hover::after, .dock-action:hover::after { opacity: 0; transform: translateX(calc(-50% + var(--tooltip-shift-x, 0px))) translateY(4px) scale(0.98); }
  }
  @media (pointer: coarse) {
    .icon-button::before, .dock-action::before, .icon-mini:not([data-action='fetch-provider-models'])::before { content: ""; position: absolute; inset: -6px; }
    .summary-child-jump-button::before { content: ""; position: absolute; inset: -11px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .empty button[data-action="generate"]:hover { transform: none; }
    .ec .ec-back, .ec .ec-front, .ec .ec-spark { transform: none !important; transition: none !important; }
    .summary-child-jump:hover .summary-child-jump-button > svg { transform: none; }
    .icon-button.spinning svg, .icon-button.success, .icon-button.failure, .icon-button.loading svg, .icon-button.is-busy svg, .dock-action.source-refresh-loading svg, .dock-action.source-refresh-success, .dock-action.source-refresh-failure, .dock-action.success, .dock-action.failure, .dock-action.loading svg, .dock-status-ring svg, .settings-save.success, .settings-pill-action.success, .panel-settings.entering, .panel-settings.exiting, .icon-mini.loading svg, .provider-model-candidates, .provider-model-candidate, .streaming-sparkle-star, .tree-section[data-stream-entering="true"], li[data-stream-entering="true"], .selection-ask-button, .provider-model-row[data-entering="true"], .custom-provider-group[data-provider-revealing="true"] .custom-provider-card, :is(.model-menu, .thinking-menu, .settings-select):is([open], .closing) .liquid-menu { animation: none !important; }
    .thinking-thumb, .thinking-track, .thinking-icon, .thinking-current, .switch-control::after, .panel-segmented-indicator, .warning-slot, .tabs-indicator, .custom-provider-group::details-content, .dock-status-wing, .dock-status-divider { transition: none !important; }
    .panel.has-modal > * { transform: none !important; filter: none !important; transition: none !important; }
    .source-text-view-wrapper, .source-text-view-header, .source-text-view, .warning-line, .empty-stack, .empty-stack::before, .empty-stack::after, .setup-card, .error-box, .content-view, .content-view.entering, .diagnostic-overlay, .dock-status-wing, details[open] > *:not(summary):not(.liquid-menu) {
      opacity: 1 !important;
      transform: none !important;
    }
    .empty-stack::before { transform: translate(-50%, calc(-50% + 24px)) !important; }
    .empty-stack::after { transform: translate(-50%, calc(-50% + 48px)) !important; }
    .diagnostic-overlay.closing { opacity: 0 !important; transition: opacity var(--duration-exit) linear !important; }
    .diagnostic-modal {
      opacity: 1 !important;
      transform: none !important;
      scale: 1 !important;
    }
    .icon-button::after, .dock-action::after {
      transform: translateX(calc(-50% + var(--tooltip-shift-x, 0px))) !important;
      transition-property: opacity !important;
    }
    .cascade-submenu, .panel-popconfirm, .settings-sync-status {
      transform: none !important;
      transition-property: opacity !important;
    }
    .thinking-trigger, .thinking-toggle, .model-trigger, .liquid-option, .icon-button, .icon-mini, .tab, .settings-back, .settings-save, .settings-pill-action, .settings-select-trigger, .panel-segmented-option, .panel-popconfirm-cancel, .panel-popconfirm-confirm, .setup-action, .inline-action, .ocr-primary-action, .summary-followup, .summary-child-jump-button, .selection-ask-button, .subtitle-item, .empty button, .error-box button, .provider-model-candidate, .provider-model-head .icon-mini svg, .provider-model-head [data-action='fetch-provider-models'], .provider-model-head [data-action='fetch-provider-models'] svg, .page-source-hint, button.page-title-text {
      transition-property: opacity, background, color, border-color, box-shadow !important;
    }
    .provider-key-control .icon-mini:active, .provider-key-control .icon-mini.pressed, .shortcut-controls .shortcut-link:active, .shortcut-controls .shortcut-link.pressed { transform: none !important; scale: 1 !important; }
    .floating-action-dock { transform: none !important; transition: opacity var(--duration-exit) linear, background var(--duration-fast) linear, border-color var(--duration-fast) linear !important; }
    .panel.dock-hidden .floating-action-dock, .floating-action-dock.dock-hidden { transform: none !important; transition: opacity var(--duration-exit) linear, visibility 0ms linear var(--duration-exit) !important; }
    .floating-action-dock .dock-action, .floating-action-dock .dock-action.pressed {
      transition: background var(--duration-fast) var(--ym-ease-out), color var(--duration-fast) var(--ym-ease-out), opacity var(--duration-fast) var(--ym-ease-out) !important;
    }
    .content-view, .content-view.entering, .content-view.exiting, .source-text-view-wrapper, .panel-settings.entering, .panel-settings.exiting, .provider-model-row[data-entering="true"], .provider-model-candidates, .provider-model-candidates.closing, .custom-provider-group[data-provider-revealing="true"] .custom-provider-card, :is(.model-menu, .thinking-menu, .settings-select):is([open], .closing) .liquid-menu, .summary-stream-overview, .tree-section[data-stream-entering="true"], li[data-stream-entering="true"] { transition: none !important; }
  }
  .source-text-view-wrapper { display: flex; flex-direction: column; flex: 1; min-height: 0; opacity: 1; transform: translateX(0); transition: opacity ${SOURCE_TEXT_VIEW_ENTER_MS}ms var(--ym-ease-out), transform ${SOURCE_TEXT_VIEW_ENTER_MS}ms var(--ym-ease-out); }
  .source-text-view-wrapper.entering { transition: opacity ${SOURCE_TEXT_VIEW_ENTER_MS}ms var(--ym-ease-out), transform ${SOURCE_TEXT_VIEW_ENTER_MS}ms var(--ym-ease-out); }
  @starting-style {
    .source-text-view-wrapper.entering { opacity: 0; transform: translateX(18px); }
  }
  .source-text-view-wrapper.exiting {
    opacity: 0;
    transform: translateX(14px);
    transition-duration: var(--duration-exit);
    transition-timing-function: var(--ym-ease-in);
    pointer-events: none;
  }
  .source-text-view-header { box-sizing: border-box; flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; padding: 14px var(--rail-x) 12px; border-bottom: 1px solid color-mix(in srgb, var(--border), transparent 20%); transition: border-color var(--duration-base) var(--ym-ease-out); }
  .source-text-view-header.scrolled { border-bottom-color: color-mix(in srgb, var(--border), transparent 12%); }
  .panel.scrolled .source-text-view-header {
    height: 0;
    max-height: 0;
    padding: 0 var(--rail-x);
    border-bottom-width: 0;
    border-bottom-color: transparent;
    overflow: hidden;
  }
  .source-text-view-header h2 { margin: 0; font-size: var(--fs-s); font-weight: 700; color: var(--text); }
  .source-text-view { position: relative; flex: 1; min-height: 0; padding: 0 calc(var(--rail-x) - 8px) 72px var(--rail-x); overflow-x: hidden; overflow-y: auto; overscroll-behavior-y: contain; scrollbar-gutter: stable; }
  .source-text-view::-webkit-scrollbar-button {
    display: none;
    height: 0;
  }
  .source-text-view::-webkit-scrollbar-track {
    margin-bottom: 14px;
  }
  .source-text-view .md-body { padding-top: 16px; font-family: var(--ym-font-sans); font-size: var(--fs-s); line-height: 1.62; color: var(--text); }
  .source-text-view .md-body h1 { font-size: var(--fs-l); font-weight: 700; color: var(--text); margin: 2px 0 10px; text-wrap: balance; }
  .source-text-view .md-body h2 { font-size: var(--fs-m); font-weight: 700; color: var(--text); margin: 16px 0 6px; letter-spacing: -0.005em; text-wrap: balance; }
  .source-text-view .md-body h3 { font-size: var(--fs-s); font-weight: 700; color: var(--text); margin: 12px 0 4px; text-wrap: balance; }
  .source-text-view .md-body h4, .source-text-view .md-body h5, .source-text-view .md-body h6 { font-size: var(--fs-xs); font-weight: 700; color: var(--text); margin: 10px 0 4px; }
  .source-text-view .md-body p { margin: 0 0 10px; text-wrap: pretty; }
  .source-text-view .md-body strong { color: var(--text); font-weight: 700; }
  .source-text-view .md-body a { color: var(--accent); text-decoration: none; transition: text-decoration var(--duration-fast) var(--ym-ease-out); }
  .source-text-view .md-body ul, .source-text-view .md-body ol { margin: 0 0 8px; padding-left: 18px; }
  .source-text-view .md-body li { margin: 2px 0; text-wrap: pretty; }
  .source-text-view .md-body li::marker { color: var(--soft); }
  .source-text-view .md-body blockquote { margin: 0 0 10px; padding: 8px 12px; border-left: 2px solid var(--border); color: var(--muted); background: var(--bg-elevated); border-radius: 0 var(--radius-block) var(--radius-block) 0; text-wrap: pretty; }
  .source-text-view .md-body pre { margin: 0 0 10px; padding: 10px 12px; background: var(--bg-elevated); border-radius: var(--radius-block); overflow-x: auto; }
  :host([data-theme="light"]) .provider-model-candidates { background: color-mix(in srgb, var(--bg-elevated), transparent 22%); box-shadow: inset 1.5px 1.5px 1px -1px rgba(255, 255, 255, 0.92), inset -1.5px -1.5px 1px -1px rgba(255, 255, 255, 0.52), inset 0 0 0 0.5px rgba(255, 255, 255, 0.34), 0 8px 24px rgba(15, 23, 42, 0.14); }
  :host([data-theme="light"]) .selection-ask-button {
    box-shadow: 0 6px 18px rgba(15, 23, 42, 0.14);
  }
  :host([data-theme="light"]) .switch-control::after {
    box-shadow: 0 4px 12px rgba(15, 23, 42, 0.22);
  }
  @supports (corner-shape: squircle) {
    .panel, .panel *, .panel::before, .diagnostic-overlay, .empty-stack::before, .empty-stack::after { corner-shape: squircle; }
    .switch-control, .switch-control::after, .thinking-track, .thinking-thumb, .thinking-toggle, .model-trigger, .thinking-trigger, .liquid-menu, .liquid-menu *, .cascade-submenu, .cascade-submenu *, .panel-popconfirm, .panel-popconfirm *, .floating-action-dock, .dock-action, .dock-action::after, .icon-button::after, .inline-action, .empty button, .summary-followup, .summary-child-jump-button, .selection-ask-button, .page-source-hint, .page-title img, .leaf, .node, .error-badge, .settings-sync-status, .tabs-indicator, .panel-segmented, .panel-segmented *, .panel-segmented-indicator, .panel-segmented-option, .settings-back, .settings-save, .settings-pill-action, .settings-select-trigger, .panel-popconfirm-cancel, .panel-popconfirm-confirm, .panel-settings, .panel-settings *, .provider-model-candidates, .provider-model-candidates *, .subtitle-item::before, .children li::after, .tree-section::before, .tree-section::after, .tree-section li::before { corner-shape: round; }
    .settings-head-blur, .settings-head.scrolled, .settings-card, .custom-provider-group { corner-shape: squircle; }
  }
  .source-text-view .md-body code { font-family: ui-monospace, 'Cascadia Code', 'Source Code Pro', Menlo, Consolas, monospace; font-size: 0.9em; }
  .source-text-view .md-body pre code { font-size: var(--fs-xs); line-height: 1.5; color: var(--text); }
  .source-text-view .md-body :not(pre) > code { background: var(--bg-elevated); padding: 1px 5px; border-radius: var(--radius-inline); color: var(--text); font-size: 0.88em; }
  .source-text-view .md-body hr { border: 0; border-top: 1px solid var(--border); margin: 14px 0; }
  @media (prefers-reduced-transparency: reduce), (forced-colors: active) {
    .settings-head-blur { background: var(--bg) !important; }
    .liquid-menu, .cascade-submenu, .provider-model-candidates, .floating-action-dock, .panel-popconfirm, .icon-button::after, .dock-action::after, .provider-key-control .icon-mini, .shortcut-controls .shortcut-link { backdrop-filter: none !important; background: var(--bg-elevated) !important; border-color: var(--border) !important; }
    .diagnostic-overlay { backdrop-filter: none !important; background: rgba(0, 0, 0, 0.72) !important; }
  }
  @media (forced-colors: active) {
    .provider-key-control .icon-mini, .shortcut-controls .shortcut-link { box-shadow: inset 0 0 0 1px ButtonText; }
    .panel-segmented { background: Canvas; color: CanvasText; border: 1px solid CanvasText; }
    .panel-segmented-indicator { background: Highlight; box-shadow: none; }
    .panel-segmented-option[aria-checked="true"] { color: HighlightText; }
  }
`;
