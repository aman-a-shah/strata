/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: "#0A0A0A", // primary background — near black
          surface: "#0E0E0E",
          card: "#111111",
          elevated: "#16161A",
          hover: "#1A1A1A",
        },
        line: {
          subtle: "#1C1C1F",
          DEFAULT: "#242428",
          strong: "#2E2E33",
        },
        fg: {
          DEFAULT: "#FFFFFF",
          secondary: "#8A8A8E",
          tertiary: "#56565C",
          faint: "#3A3A3F",
        },
        sev: {
          critical: "#E5484D",
          high: "#F76B15",
          medium: "#E0B015",
          low: "#7C7C85",
          info: "#4C8DF5",
        },
        ok: "#30A46C",
        warn: "#F76B15",
        bad: "#E5484D",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        mono: ["'JetBrains Mono'", "'SF Mono'", "ui-monospace", "Menlo", "monospace"],
      },
      letterSpacing: { tightest: "-0.04em", tighter: "-0.025em" },
      borderRadius: { card: "12px", btn: "8px", pill: "6px" },
      boxShadow: {
        card: "0 0 0 1px rgba(255,255,255,0.04), 0 24px 48px -16px rgba(0,0,0,0.6)",
        glow: "inset 0 1px 0 rgba(255,255,255,0.06)",
        pop: "0 12px 32px -8px rgba(0,0,0,0.7), 0 0 0 1px rgba(255,255,255,0.06)",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(12px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
        shimmer: { "100%": { transform: "translateX(100%)" } },
        "pulse-ring": {
          "0%": { boxShadow: "0 0 0 0 rgba(48,164,108,0.45)" },
          "70%": { boxShadow: "0 0 0 7px rgba(48,164,108,0)" },
          "100%": { boxShadow: "0 0 0 0 rgba(48,164,108,0)" },
        },
        "count-blip": { "0%": { transform: "scale(1)" }, "40%": { transform: "scale(1.25)" }, "100%": { transform: "scale(1)" } },
      },
      animation: {
        "fade-up": "fade-up 0.5s cubic-bezier(0.16,1,0.3,1) both",
        "fade-in": "fade-in 0.4s ease both",
        "pulse-ring": "pulse-ring 1.8s cubic-bezier(0.16,1,0.3,1) infinite",
        "count-blip": "count-blip 0.35s ease",
      },
    },
  },
  plugins: [],
};
