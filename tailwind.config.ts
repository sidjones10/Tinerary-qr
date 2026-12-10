import type { Config } from "tailwindcss"

const config = {
  darkMode: ["class"],
  content: [
    "./pages/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./app/**/*.{ts,tsx}",
    "./src/**/*.{ts,tsx}",
    "*.{js,ts,jsx,tsx,mdx}",
  ],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        brand: {
          orange: "var(--brand-orange)",
          pink: "var(--brand-pink)",
          ink: "var(--brand-ink)",
          muted: "var(--brand-muted)",
          tint: "var(--brand-tint)",
          line: "var(--brand-line)",
        },
        tinerary: {
          dark: "#1f150c",
          salmon: "#ff9a8b",
          peach: "#ffecd2",
          gold: "#f59e0b",
        },
      },
      fontFamily: {
        // `font-sans` is the default on <body>, so it has to be the brand body font.
        sans: ["var(--brand-font-body)"],
        display: ["var(--brand-font-display)"],
      },
      fontSize: {
        "brand-display": ["var(--brand-text-display)", { lineHeight: "var(--brand-leading-display)" }],
        "brand-title": ["var(--brand-text-title)", { lineHeight: "var(--brand-leading-title)" }],
        "brand-heading": ["var(--brand-text-heading)", { lineHeight: "var(--brand-leading-heading)" }],
        "brand-subheading": ["var(--brand-text-subheading)", { lineHeight: "var(--brand-leading-subheading)" }],
        "brand-body": ["var(--brand-text-body)", { lineHeight: "var(--brand-leading-body)" }],
        "brand-small": ["var(--brand-text-small)", { lineHeight: "var(--brand-leading-small)" }],
        "brand-label": ["var(--brand-text-label)", { lineHeight: "var(--brand-leading-label)" }],
      },
      boxShadow: {
        "brand-card": "var(--brand-shadow-card)",
        "brand-card-active": "var(--brand-shadow-card-active)",
      },
      borderRadius: {
        "brand-card": "var(--brand-radius-card)",
        "brand-inner": "var(--brand-radius-inner)",
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
} satisfies Config

export default config
