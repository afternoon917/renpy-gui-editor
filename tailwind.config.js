/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        studio: {
          bg: "#0b0e14",
          panel: "#111622",
          surface: "#182032",
          elevated: "#1f2940",
          border: "#26324b",
          text: "#e2e8f0",
          muted: "#8ea0bd",
          accent: "#6366f1",
          cyan: "#22d3ee",
        },
      },
      fontFamily: {
        sans: ['"Pretendard"', '"Noto Sans KR"', '"Malgun Gothic"', '"Segoe UI"', "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', '"Cascadia Code"', '"D2Coding"', "ui-monospace", "monospace"],
      },
      transitionDuration: {
        DEFAULT: "var(--motion-fast)",
      },
    },
  },
  plugins: [],
};
