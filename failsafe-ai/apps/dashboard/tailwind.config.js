/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        mono: ["'JetBrains Mono'", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
        sans: ["'Inter'", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      colors: {
        base: {
          950: "#0a0e14",
          900: "#0f1520",
          800: "#161d2b",
          700: "#212a3d",
          600: "#334059",
        },
        signal: {
          ok: "#3ecf8e",
          warn: "#f5b955",
          down: "#ef5a6f",
          info: "#5aa9f5",
        },
      },
    },
  },
  plugins: [],
};
