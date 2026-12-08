/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Plus Jakarta Sans", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["Plus Jakarta Sans", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      colors: {
        ink: "#202622",
        muted: "#5c665d",
        canvas: "#f7f8f6",
        forest: "#315b49",
        mint: "#eaf2ec",
        line: "#e9ece8",
      },
      boxShadow: {
        soft: "0 10px 40px rgba(37, 55, 45, 0.06)",
      },
    },
  },
  plugins: [],
};
