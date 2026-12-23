import type { KubaiLineFx } from "./kubaiMotion";

export type KubaiIconName =
  | "circle-alert" | "subtitles" | "check" | "chevron-down" | "chevron-left" | "chevron-right"
  | "copy" | "download" | "external-link" | "eye" | "eye-off" | "globe" | "info"
  | "languages" | "loader-circle" | "locate-fixed" | "navigation" | "plus" | "rotate-cw"
  | "search" | "settings" | "sparkle" | "sparkles" | "trash" | "x";

const SPARKLE_PATH = "M10.446 4.981C11.088 2.811 11.327 2 12 2C12.673 2 12.912 2.811 13.554 4.981L14.661 8.73C14.719 8.924 14.759 9.061 14.849 9.151C14.939 9.241 15.076 9.281 15.27 9.339L19.019 10.446C21.189 11.088 22 11.327 22 12C22 12.673 21.189 12.912 19.019 13.554L15.27 14.661C15.076 14.719 14.939 14.759 14.849 14.849C14.759 14.939 14.719 15.076 14.661 15.27L13.554 19.019C12.912 21.189 12.673 22 12 22C11.327 22 11.088 21.189 10.446 19.019L9.339 15.27C9.281 15.076 9.241 14.939 9.151 14.849C9.061 14.759 8.924 14.719 8.73 14.661L4.981 13.554C2.811 12.912 2 12.673 2 12C2 11.327 2.811 11.088 4.981 10.446L8.73 9.339C8.924 9.281 9.061 9.241 9.151 9.151C9.241 9.061 9.281 8.924 9.339 8.73Z";

export interface StaticKubaiIconData {
  readonly name: KubaiIconName;
  readonly viewBox?: string;
  readonly markup: string;
  readonly fx: KubaiLineFx | readonly KubaiLineFx[];
}

export const KUBAI_ICONS: Record<KubaiIconName, StaticKubaiIconData> = {
  "circle-alert": {
    name: "circle-alert",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"ring\"><path d=\"M2 12A10 10 0 1 1 22 12A10 10 0 1 1 2 12Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"stem\"><path d=\"M12 6.25L12 12.75\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"dot\"><path d=\"M10.4 17A1.6 1.6 0 1 1 13.6 17A1.6 1.6 0 1 1 10.4 17Z\" fill=\"currentColor\"/></g></g>",
    fx: { t: "shake", on: ["stem", "dot"], x: 0.8 }
  },
  subtitles: {
    name: "subtitles",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"frame\"><path d=\"M2 9.85C2 7.435 2 5.904 2.952 4.952C3.904 4 5.435 4 7.85 4L16.15 4C18.565 4 20.096 4 21.048 4.952C22 5.904 22 7.435 22 9.85L22 14.15C22 16.565 22 18.096 21.048 19.048C20.096 20 18.565 20 16.15 20L7.85 20C5.435 20 3.904 20 2.952 19.048C2 18.096 2 16.565 2 14.15Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"r1\"><path d=\"M6 12L10 12M15 12L18 12\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"r2\"><path d=\"M6 16L15 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "draw", on: ["r1", "r2"] }
  },
  check: {
    name: "check",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"check\"><path d=\"M2.991 11.784L9.316 18.11L20.991 5.29\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "draw", on: ["check"] }
  },
  "chevron-down": {
    name: "chevron-down",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"chev\"><path d=\"M4 8L12 16L20 8\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "keys", on: "all", x: [0, 0], y: [1.6, -0.3] }
  },
  "chevron-left": {
    name: "chevron-left",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"chev\"><path d=\"M16 4L8 12L16 20\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "keys", on: "all", x: [-1.6, 0.3], y: [0, 0] }
  },
  "chevron-right": {
    name: "chevron-right",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"chev\"><path d=\"M8 20L16 12L8 4\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "keys", on: "all", x: [1.6, -0.3], y: [0, 0] }
  },
  copy: {
    name: "copy",
    viewBox: "0 0 24 24",
    markup: "<defs><mask id=\"__K__-m0\" maskUnits=\"userSpaceOnUse\" x=\"-6\" y=\"-6\" width=\"36\" height=\"36\"><rect x=\"-6\" y=\"-6\" width=\"36\" height=\"36\" fill=\"#fff\"/><g data-l=\"front\"><path d=\"M9 13.5C9 11.643 9 10.464 9.732 9.732C10.464 9 11.643 9 13.5 9L16.5 9C18.357 9 19.536 9 20.268 9.732C21 10.464 21 11.643 21 13.5L21 16.5C21 18.357 21 19.536 20.268 20.268C19.536 21 18.357 21 16.5 21L13.5 21C11.643 21 10.464 21 9.732 20.268C9 19.536 9 18.357 9 16.5Z\" fill=\"#000\" stroke=\"#000\" stroke-width=\"5.5\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></mask></defs><g data-l=\"all\"><g mask=\"url(#__K__-m0)\"><g data-l=\"back\"><path d=\"M3 7.5C3 5.643 3 4.464 3.732 3.732C4.464 3 5.643 3 7.5 3L10.5 3C12.357 3 13.536 3 14.268 3.732C15 4.464 15 5.643 15 7.5L15 10.5C15 12.357 15 13.536 14.268 14.268C13.536 15 12.357 15 10.5 15L7.5 15C5.643 15 4.464 15 3.732 14.268C3 13.536 3 12.357 3 10.5Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g><g data-l=\"front\"><path d=\"M9 13.5C9 11.643 9 10.464 9.732 9.732C10.464 9 11.643 9 13.5 9L16.5 9C18.357 9 19.536 9 20.268 9.732C21 10.464 21 11.643 21 13.5L21 16.5C21 18.357 21 19.536 20.268 20.268C19.536 21 18.357 21 16.5 21L13.5 21C11.643 21 10.464 21 9.732 20.268C9 19.536 9 18.357 9 16.5Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: [{ t: "keys", on: ["front"], x: [1], y: [1] }, { t: "keys", on: ["back"], x: [-0.9], y: [-0.9] }]
  },
  download: {
    name: "download",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"tray\"><path d=\"M3 14.5V18A3 3 0 0 0 6 21H18A3 3 0 0 0 21 18V14.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"shaft\"><path d=\"M12 3L12 16.2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"head\"><path d=\"M6.5 10.7L12 16.2L17.5 10.7\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "draw", on: ["shaft", "head"] }
  },
  "external-link": {
    name: "external-link",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"box\"><path d=\"M11 6H6A3 3 0 0 0 3 9V18A3 3 0 0 0 6 21H15A3 3 0 0 0 18 18V13\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"arrow\"><path d=\"M10 14L21 3M14.636 3L21 3L21 9.364\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "keys", on: ["arrow"], x: [1.2, -0.2], y: [-1.2, 0.2] }
  },
  eye: {
    name: "eye",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"eye\"><path d=\"M2 12A10.522 10.522 0 0 1 22 12A10.522 10.522 0 0 1 2 12Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"iris\"><path d=\"M9.75 12A2.25 2.25 0 1 1 14.25 12A2.25 2.25 0 1 1 9.75 12Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "keys", on: "all", o: [12, 12], sy: [0.12, 1], ms: 420 }
  },
  "eye-off": {
    name: "eye-off",
    viewBox: "0 0 24 24",
    markup: "<defs><mask id=\"__K__-m0\" maskUnits=\"userSpaceOnUse\" x=\"-6\" y=\"-6\" width=\"36\" height=\"36\"><rect x=\"-6\" y=\"-6\" width=\"36\" height=\"36\" fill=\"#fff\"/><g data-l=\"slash\"><path d=\"M4.119 2.881L21.119 19.881\" fill=\"none\" stroke=\"#000\" stroke-width=\"3.75\" stroke-linecap=\"round\" pathLength=\"1\"/></g></mask><mask id=\"__K__-m1\" maskUnits=\"userSpaceOnUse\" x=\"-6\" y=\"-6\" width=\"36\" height=\"36\"><rect x=\"-6\" y=\"-6\" width=\"36\" height=\"36\" fill=\"#fff\"/><g data-l=\"slash\"><path d=\"M4.119 2.881L21.119 19.881\" fill=\"none\" stroke=\"#000\" stroke-width=\"3.75\" stroke-linecap=\"round\" pathLength=\"1\"/></g></mask></defs><g data-l=\"all\"><g mask=\"url(#__K__-m0)\"><g data-l=\"eye\"><path d=\"M2 12A10.522 10.522 0 0 1 22 12A10.522 10.522 0 0 1 2 12Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g><g mask=\"url(#__K__-m1)\"><g data-l=\"iris\"><path d=\"M13.591 13.591A2.25 2.25 0 0 1 10.409 10.409\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g><g data-l=\"slash\"><path d=\"M4.207 4.207L19.793 19.793\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: [{ t: "draw", on: ["slash"] }, { t: "keys", on: ["eye", "iris"], o: [12, 12], sy: [0.2], ms: 260 }]
  },
  globe: {
    name: "globe",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"ring\"><path d=\"M2 12A10 10 0 1 1 22 12A10 10 0 1 1 2 12Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"west\"><path d=\"M12 2A4.95 10 0 0 0 12 22\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"east\"><path d=\"M12 2A4.95 10 0 0 1 12 22\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"equator\"><path d=\"M2.25 12L21.75 12\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"back\" opacity=\"0\"><path d=\"M12 2A9.747 10 0 0 0 12 22\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "turn", on: ["west", "east", "back"], at: [-30.51, 30.51, -91.53], step: 61.02, ms: 900, o: [12, 12], edge: [66, 90], fill: { edge: [38, 54] } }
  },
  info: {
    name: "info",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"ring\"><path d=\"M2 12A10 10 0 1 1 22 12A10 10 0 1 1 2 12Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"dot\"><path d=\"M10.4 7A1.6 1.6 0 1 1 13.6 7A1.6 1.6 0 1 1 10.4 7Z\" fill=\"currentColor\"/></g><g data-l=\"stem\"><path d=\"M12 11.25L12 17.75\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "bounce", on: ["dot", "stem"], by: true, amp: 1.1, o: [12, 17.75] }
  },
  languages: {
    name: "languages",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"dot\"><path d=\"M9 2L9 5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"bar\"><path d=\"M2 5L15.5 5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"pie\"><path d=\"M12.5 5C11 9.25 7.6 13.75 2.4 17\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"na\"><path d=\"M5.1 8.5L11 15.25\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"A\"><path d=\"M12.5 22L17.25 10.5L22 22M14.152 18L20.348 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "draw", on: ["dot", "bar", "pie", "na", "A"], stagger: 110 }
  },
  "loader-circle": {
    name: "loader-circle",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"arc\"><path d=\"M21.659 9.412A10 10 0 1 1 14.588 2.341\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "rotate", on: "all", deg: 360, o: [12, 12] }
  },
  "locate-fixed": {
    name: "locate-fixed",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"ring\"><path d=\"M5 12A7 7 0 1 1 19 12A7 7 0 1 1 5 12Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"ticks\"><path d=\"M12 2.25L12 5M12 19L12 21.75M2.25 12L5 12M19 12L21.75 12\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"dot\"><path d=\"M9.92 12A2.08 2.08 0 1 1 14.08 12A2.08 2.08 0 1 1 9.92 12Z\" fill=\"currentColor\"/></g></g>",
    fx: [{ t: "rotate", on: ["ticks"], o: [12, 12], deg: 90 }, { t: "keys", on: ["dot"], o: [12, 12], s: [1.5, 0.9], ms: 300 }]
  },
  navigation: {
    name: "navigation",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"arrow\"><path d=\"M9.995 5.012C10.822 2.943 11.188 2.03 12 2.03C12.812 2.03 13.178 2.943 14.005 5.012L18.94 17.343C19.887 19.71 20.276 20.682 19.634 21.242C18.992 21.802 18.082 21.284 15.866 20.023L12.445 18.077C12.261 17.973 12.132 17.899 12 17.899C11.868 17.899 11.739 17.973 11.555 18.077L8.134 20.023C5.918 21.284 5.008 21.802 4.366 21.242C3.724 20.682 4.113 19.71 5.06 17.343Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "keys", on: "all", y: [-0.8, 0.3], ms: 320 }
  },
  plus: {
    name: "plus",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"plus\"><path d=\"M12 2L12 22M2 12L22 12\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "rotate", on: ["plus"], deg: 90, o: [12, 12] }
  },
  "rotate-cw": {
    name: "rotate-cw",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"arc\"><path d=\"M18.985 8.785A8.25 8.25 0 1 1 16.482 5.992\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"head\"><path d=\"M15.2 2.362L16.482 5.992L12.852 7.274\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "rotate", on: "all", deg: 360, dip: 0.07 }
  },
  search: {
    name: "search",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"lens\"><path d=\"M2.5 11A8.5 8.5 0 1 1 19.5 11A8.5 8.5 0 1 1 2.5 11Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"handle\"><path d=\"M17.01 17.01L21 21\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "orbit", on: "all", R: 0.9 }
  },
  settings: {
    name: "settings",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"gear\"><path d=\"M9.191 5.218C9.063 5.271 8.933 5.146 8.981 5.016L9.716 3.034C9.819 2.758 9.954 2.394 10.237 2.197C10.52 2 10.909 2 11.203 2L12.797 2C13.091 2 13.48 2 13.763 2.197C14.046 2.394 14.181 2.758 14.284 3.034L15.019 5.016C15.067 5.146 14.937 5.271 14.809 5.218L14.809 5.218C14.681 5.165 14.678 4.985 14.804 4.927L16.725 4.045C16.992 3.923 17.346 3.761 17.685 3.822C18.025 3.883 18.3 4.157 18.507 4.365L19.635 5.493C19.843 5.7 20.117 5.975 20.178 6.315C20.239 6.654 20.077 7.008 19.955 7.275L19.073 9.196C19.015 9.322 18.835 9.319 18.782 9.191L18.782 9.191C18.729 9.063 18.854 8.933 18.984 8.981L20.966 9.716C21.242 9.819 21.606 9.954 21.803 10.237C22 10.52 22 10.909 22 11.203L22 12.797C22 13.091 22 13.48 21.803 13.763C21.606 14.046 21.242 14.181 20.966 14.284L18.984 15.019C18.854 15.067 18.729 14.937 18.782 14.809L18.782 14.809C18.835 14.681 19.015 14.678 19.073 14.804L19.955 16.725C20.077 16.992 20.239 17.346 20.178 17.685C20.117 18.025 19.843 18.3 19.635 18.507L18.507 19.635C18.3 19.843 18.025 20.117 17.685 20.178C17.346 20.239 16.992 20.077 16.725 19.955L14.804 19.073C14.678 19.015 14.681 18.835 14.809 18.782L14.809 18.782C14.937 18.729 15.067 18.854 15.019 18.984L14.284 20.966C14.181 21.242 14.046 21.606 13.763 21.803C13.48 22 13.091 22 12.797 22L11.203 22C10.909 22 10.52 22 10.237 21.803C9.954 21.606 9.819 21.242 9.716 20.966L8.981 18.984C8.933 18.854 9.063 18.729 9.191 18.782L9.191 18.782C9.319 18.835 9.322 19.015 9.196 19.073L7.275 19.955C7.008 20.077 6.654 20.239 6.315 20.178C5.975 20.117 5.7 19.843 5.493 19.635L4.365 18.507C4.157 18.3 3.883 18.025 3.822 17.685C3.761 17.346 3.923 16.992 4.045 16.725L4.927 14.804C4.985 14.678 5.165 14.681 5.218 14.809L5.218 14.809C5.271 14.937 5.146 15.067 5.016 15.019L3.034 14.284C2.758 14.181 2.394 14.046 2.197 13.763C2 13.48 2 13.091 2 12.797L2 11.203C2 10.909 2 10.52 2.197 10.237C2.394 9.954 2.758 9.819 3.034 9.716L5.016 8.981C5.146 8.933 5.271 9.063 5.218 9.191L5.218 9.191C5.165 9.319 4.985 9.322 4.927 9.196L4.045 7.275C3.923 7.008 3.761 6.654 3.822 6.315C3.883 5.975 4.157 5.7 4.365 5.493L5.493 4.365C5.7 4.157 5.975 3.883 6.315 3.822C6.654 3.761 7.008 3.923 7.275 4.045L9.196 4.927C9.322 4.985 9.319 5.165 9.191 5.218Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"hole\"><path d=\"M9.125 12A2.875 2.875 0 1 1 14.875 12A2.875 2.875 0 1 1 9.125 12Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "rotate", on: "all", deg: 90 }
  },
  sparkle: {
    name: "sparkle",
    viewBox: "0 0 24 24",
    markup: `<g data-l="all"><g data-l="spark"><path d="${SPARKLE_PATH}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/></g></g>`,
    fx: [{ t: "rotate", on: "all", deg: 90 }, { t: "keys", on: "all", o: [12, 12], s: [0.82, 1.06] }]
  },
  sparkles: {
    name: "sparkles",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"big\"><path d=\"M9.344 7.244C9.986 5.021 10.223 4.2 10.9 4.2C11.577 4.2 11.814 5.021 12.456 7.244L13.282 10.103C13.339 10.3 13.379 10.439 13.47 10.53C13.561 10.621 13.7 10.661 13.897 10.718L16.756 11.544C18.979 12.186 19.8 12.423 19.8 13.1C19.8 13.777 18.979 14.014 16.756 14.656L13.897 15.482C13.7 15.539 13.561 15.579 13.47 15.67C13.379 15.761 13.339 15.9 13.282 16.097L12.456 18.956C11.814 21.179 11.577 22 10.9 22C10.223 22 9.986 21.179 9.344 18.956L8.518 16.097C8.461 15.9 8.421 15.761 8.33 15.67C8.239 15.579 8.1 15.539 7.903 15.482L5.044 14.656C2.821 14.014 2 13.777 2 13.1C2 12.423 2.821 12.186 5.044 11.544L7.903 10.718C8.1 10.661 8.239 10.621 8.33 10.53C8.421 10.439 8.461 10.3 8.518 10.103Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"small\"><path d=\"M19.098 2.104C19.347 1.307 19.442 1 19.7 1C19.958 1 20.053 1.307 20.302 2.104L20.624 3.139C20.647 3.214 20.663 3.267 20.698 3.302C20.733 3.337 20.786 3.353 20.861 3.376L21.896 3.698C22.693 3.947 23 4.042 23 4.3C23 4.558 22.693 4.653 21.896 4.902L20.861 5.224C20.786 5.247 20.733 5.263 20.698 5.298C20.663 5.333 20.647 5.386 20.624 5.461L20.302 6.496C20.053 7.293 19.958 7.6 19.7 7.6C19.442 7.6 19.347 7.293 19.098 6.496L18.776 5.461C18.753 5.386 18.737 5.333 18.702 5.298C18.667 5.263 18.614 5.247 18.539 5.224L17.504 4.902C16.707 4.653 16.4 4.558 16.4 4.3C16.4 4.042 16.707 3.947 17.504 3.698L18.539 3.376C18.614 3.353 18.667 3.337 18.702 3.302C18.737 3.267 18.753 3.214 18.776 3.139Z\" fill=\"currentColor\"/></g></g>",
    fx: [{ t: "keys", on: ["big"], o: [10.9, 13.1], s: [0.82, 1.05] }, { t: "keys", on: ["small"], o: [19.7, 4.3], s: [1.3, 0.6], ms: 380 }]
  },
  trash: {
    name: "trash",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"can\"><path d=\"M5 9V19.5A2.5 2.5 0 0 0 7.5 22H16.5A2.5 2.5 0 0 0 19 19.5V9\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"r1\"><path d=\"M10 12L10 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"r2\"><path d=\"M14 12L14 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g><g data-l=\"lid\"><path d=\"M9 5V3A1 1 0 0 1 10 2H14A1 1 0 0 1 15 3V5M4 5L20 5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "keys", on: ["lid"], o: [20.5, 5.1], y: [-1.6, -1.3], r: [-12, -10] }
  },
  x: {
    name: "x",
    viewBox: "0 0 24 24",
    markup: "<g data-l=\"all\"><g data-l=\"x\"><path d=\"M4 4L20 20M20 4L4 20\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" pathLength=\"1\"/></g></g>",
    fx: { t: "rotate", on: ["x"], deg: 90, o: [12, 12] }
  }
};

let iconUid = 0;

export function renderKubaiIcon(
  nameOrData: KubaiIconName | StaticKubaiIconData,
  options: { className?: string; size?: number; motion?: boolean; attrs?: Record<string, string> } = {}
): string {
  const icon = typeof nameOrData === "string" ? KUBAI_ICONS[nameOrData] : nameOrData;
  const id = `ki${(++iconUid).toString(36)}`;
  const inner = icon.markup.includes("__K__") ? icon.markup.replace(/__K__/g, id) : icon.markup;
  const cls = ["kubai-icon", "kubai-line", `kubai-icon-${icon.name}`, options.className].filter(Boolean).join(" ");
  const extraAttrs = {
    ...(options.motion === false ? { "data-kubai-motion": "off" } : {}),
    ...(options.attrs ?? {})
  };
  const attrs = Object.entries(extraAttrs).map(([k, v]) => ` ${k}="${v}"`).join("");
  return `<svg class="${cls}" xmlns="http://www.w3.org/2000/svg" width="${options.size ?? 24}" height="${options.size ?? 24}" viewBox="${icon.viewBox ?? "0 0 24 24"}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" overflow="visible" aria-hidden="true" focusable="false" data-kubai="${icon.name}"${attrs}>${inner}</svg>`;
}

const ACTION_ICONS: Record<string, KubaiIconName> = {
  "copy-summary": "copy",
  "copy-source-text": "copy",
  "download-summary": "download",
  "download-source-text": "download",
  "open-translation-targets": "languages",
  "translate-subtitles": "languages",
  "locate-subtitle": "locate-fixed",
  "refresh-deepseek-web": "rotate-cw"
};

export function renderActionIcon(action: string): string {
  const icon = Object.hasOwn(ACTION_ICONS, action) ? ACTION_ICONS[action] : undefined;
  return icon ? renderKubaiIcon(icon) : "";
}

export function renderSummaryStarIcon(): string {
  return `<svg class="summary-star-icon kubai-icon kubai-line kubai-icon-sparkle" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-kubai="sparkle"><g data-l="all"><g data-l="spark"><path d="${SPARKLE_PATH}" fill="currentColor" stroke="none"/></g></g></svg>`;
}

export function renderTranslationLoadingIcon(): string {
  return renderKubaiIcon("languages", { motion: false });
}

function renderSparkleStarSvg(sizeClass: "large" | "medium" | "small"): string {
  return `<svg class="streaming-sparkle-star ${sizeClass} kubai-icon kubai-line kubai-icon-sparkle" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-kubai="sparkle" data-kubai-motion="off"><path d="${SPARKLE_PATH}" fill="currentColor" stroke="none"/></svg>`;
}

export function renderStreamingSparkle(): string {
  return `<span class="streaming-sparkle" aria-hidden="true">${renderSparkleStarSvg("large")}${renderSparkleStarSvg("medium")}${renderSparkleStarSvg("small")}</span>`;
}

const EMPTY_COVER_MARKUP = `<defs><pattern id="__EC__d" width="12" height="12" patternUnits="userSpaceOnUse"><circle class="dt" cx="6" cy="6" r="0.72"/></pattern><radialGradient id="__EC__m" cx="50%" cy="50%" r="54%"><stop offset="0%" stop-color="#fff" stop-opacity="1"/><stop offset="72%" stop-color="#fff" stop-opacity="0.45"/><stop offset="100%" stop-color="#fff" stop-opacity="0"/></radialGradient><mask id="__EC__mk"><rect width="232" height="172" fill="url(#__EC__m)"/></mask></defs><rect width="232" height="172" fill="url(#__EC__d)" mask="url(#__EC__mk)"/><g class="ec-back"><g transform="rotate(-6.2 74 92)"><rect class="bc" x="23" y="33" width="100" height="112" rx="12"/><circle class="cd" cx="35" cy="43" r="1.5"/><circle class="cd" cx="41" cy="43" r="1.5"/><circle class="cd" cx="47" cy="43" r="1.5"/><path class="cb" d="M55.5 43H90.5"/><path class="rl" d="M31 51.5H115"/><path class="bl" d="M34.5 60.5H101.5M34.5 69.5H91.5M34.5 78.5H103.5M34.5 91.5H85.5M34.5 100.5H97.5M34.5 109.5H75.5"/></g></g><g class="ec-front"><g transform="rotate(1.2 133 86)"><rect class="fc" x="71" y="21" width="124" height="130" rx="14"/><rect class="bg" x="83" y="33" width="18" height="18" rx="5.5"/><g transform="translate(86 36) scale(0.5)"><path class="af" d="${SPARKLE_PATH}"/></g><path class="ls" d="M109.2 38.2H158.8"/><path class="lm" d="M108.5 45.9H141.5"/><path class="mc" d="M172.6 38.2H181.4"/><path class="dv" d="M83 59H183"/><circle class="ha" cx="88" cy="71.5" r="5.2"/><circle class="na" cx="88" cy="71.5" r="2.6"/><path class="lt" d="M99 71.3H167M99 115.3H155"/><path class="ba" d="M88 75.5V95Q88 99 92 99H97M88 82.5Q88 86.5 92 86.5H97"/><path class="lu" d="M102.6 86.5H153.4M102.6 99H143.4M102.6 130.5H151.4"/><rect class="pa" x="159" y="83.9" width="14" height="5.2" rx="2.6"/><circle class="hb" cx="88" cy="115.5" r="5.2"/><circle class="nb" cx="88" cy="115.5" r="2.6"/><path class="bb" d="M88 119.5V126.5Q88 130.5 92 130.5H97"/><circle class="dd" cx="159.5" cy="130.5" r="2.1"/></g></g><g class="ec-spark"><g transform="translate(198 15) scale(0.72)"><path class="sm" d="${SPARKLE_PATH}"/></g><g transform="translate(207 30) scale(0.36)"><path class="ss" d="${SPARKLE_PATH}"/></g></g>`;

export function renderEmptyCoverArt(): string {
  const id = `ec${(++iconUid).toString(36)}`;
  return `<svg class="empty-cover-art ec" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 232 172" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" data-cover-art="editorial-distill" data-kubai-motion="off">${EMPTY_COVER_MARKUP.replace(/__EC__/g, id)}</svg>`;
}

export function renderDockStatusRing(): string {
  return `<span class="dock-status-ring" aria-hidden="true">${renderKubaiIcon("loader-circle", { size: 14, motion: false })}</span>`;
}
