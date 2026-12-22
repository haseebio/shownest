import type { Config } from "tailwindcss";

/**
 * ShowNest design tokens — premium Dubai real-estate theme.
 * Deep ink navy + clean light surfaces + teal accent; brass is a tiny
 * highlight only. `accent-ink` / `brass-ink` flip via CSS variables so
 * text/icons stay WCAG AA on both light and dark surfaces, while the
 * fixed `accent` fill always carries white text at AA contrast.
 */
const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#F6F9F9", // light surface / light text on dark
        navy: "#0A1E38", // deep ink navy (hero, headings, dark chips)
        harbor: "#123152", // navy gradient partner
        ink: "#132433", // body text on light
        accent: {
          DEFAULT: "#0B6B6F", // teal fill (white text = 6.3:1)
          deep: "#084F54", // gradient partner / hover
          soft: "#E2F2F1", // tinted light fill
          ink: "rgb(var(--accent-ink) / <alpha-value>)",
        },
        brass: {
          DEFAULT: "#B98A2F", // tiny highlight only
          ink: "rgb(var(--brass-ink) / <alpha-value>)",
        },
        abyss: "#06121F", // dark-mode page background
        deep: "#0D2438", // dark-mode surface / border
        line: "#DCE7E7", // light border / muted fill
      },
      fontFamily: {
        sans: [
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
        mono: [
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Consolas",
          "monospace",
        ],
      },
      // Alpha borders (not painted grey): the line takes on whatever
      // surface it sits on — white, paper, tinted, navy. `deep` is
      // overridden for borders only; bg-deep surfaces stay solid.
      borderColor: {
        line: "color-mix(in srgb, #0B6B6F 20%, transparent)",
        deep: "color-mix(in srgb, #F6F9F9 14%, transparent)",
      },
      // Motion craft token: one strong ease-out for every transition
      // utility by default (hover/press/panel), named for explicit use.
      transitionTimingFunction: {
        DEFAULT: "cubic-bezier(0.22, 1, 0.36, 1)",
        "out-strong": "cubic-bezier(0.22, 1, 0.36, 1)",
      },
      boxShadow: {
        card: "0 1px 2px rgb(10 30 56 / 0.05), 0 8px 24px -12px rgb(10 30 56 / 0.14)",
        lift: "0 2px 4px rgb(10 30 56 / 0.06), 0 16px 36px -14px rgb(10 30 56 / 0.24)",
        glow: "0 8px 28px -8px rgb(11 107 111 / 0.55)",
        panel:
          "0 24px 64px -16px rgb(6 18 31 / 0.38), 0 4px 16px rgb(6 18 31 / 0.14)",
      },
      keyframes: {
        shimmer: {
          "0%": { backgroundPosition: "-400px 0" },
          "100%": { backgroundPosition: "400px 0" },
        },
        "pulse-ring": {
          "0%": { transform: "scale(0.6)", opacity: "0.7" },
          "100%": { transform: "scale(1.9)", opacity: "0" },
        },
        "check-draw": {
          to: { strokeDashoffset: "0" },
        },
        "mask-reveal": {
          from: { clipPath: "inset(0 0 100% 0)", opacity: "0" },
          to: { clipPath: "inset(0 0 0 0)", opacity: "1" },
        },
        typing: {
          "0%, 60%, 100%": { transform: "translateY(0)", opacity: "0.45" },
          "30%": { transform: "translateY(-3px)", opacity: "1" },
        },
      },
      animation: {
        shimmer: "shimmer 1.6s linear infinite",
        "pulse-ring": "pulse-ring 0.7s cubic-bezier(0.22,1,0.36,1) forwards",
        "check-draw":
          "check-draw 0.45s cubic-bezier(0.22,1,0.36,1) 0.1s forwards",
        "mask-reveal": "mask-reveal 0.55s cubic-bezier(0.22,1,0.36,1) both",
        typing: "typing 1.1s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
