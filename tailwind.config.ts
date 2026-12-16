import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "Inter", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        /* ── Brand palette ── */
        bunker: "rgb(var(--pf-bunker) / <alpha-value>)",
        "bg-soft": "rgb(var(--pf-bg-soft) / <alpha-value>)",
        surface: "rgb(var(--pf-surface) / <alpha-value>)",
        "surface-elevated": "rgb(var(--pf-surface-elevated) / <alpha-value>)",
        "surface-strong": "rgb(var(--pf-surface-strong) / <alpha-value>)",
        ebony: "rgb(var(--pf-surface-strong) / <alpha-value>)",
        canary: "#0e5a3c",
        "brand-light": "rgb(var(--pf-brand-light) / <alpha-value>)",
        "canary-hover": "#0b4a31",
        "canary-active": "#093d29",
        tidal: "rgb(var(--pf-tidal) / <alpha-value>)",
        geyser: "rgb(var(--pf-geyser) / <alpha-value>)",
        slate: "rgb(var(--pf-slate) / <alpha-value>)",
        heading: "rgb(var(--pf-heading) / <alpha-value>)",
        ink: "rgb(var(--pf-ink) / <alpha-value>)",
        line: "rgb(var(--pf-line) / <alpha-value>)",
        "sidebar-bg": "rgb(var(--pf-sidebar) / <alpha-value>)",

        /* ── Semantic ── */
        success: "rgb(var(--pf-success) / <alpha-value>)",
        warning: "rgb(var(--pf-warning) / <alpha-value>)",
        danger: "rgb(var(--pf-danger) / <alpha-value>)",
        info: "rgb(var(--pf-info) / <alpha-value>)",

        /* Tons claros que mudam com o tema (ver globals.css). */
        red: { 200: "rgb(var(--tw-red-200) / <alpha-value>)", 300: "rgb(var(--tw-red-300) / <alpha-value>)", 400: "rgb(var(--tw-red-400) / <alpha-value>)" },
        orange: { 200: "rgb(var(--tw-orange-200) / <alpha-value>)", 300: "rgb(var(--tw-orange-300) / <alpha-value>)", 400: "rgb(var(--tw-orange-400) / <alpha-value>)" },
        amber: { 200: "rgb(var(--tw-amber-200) / <alpha-value>)", 300: "rgb(var(--tw-amber-300) / <alpha-value>)", 400: "rgb(var(--tw-amber-400) / <alpha-value>)" },
        yellow: { 200: "rgb(var(--tw-yellow-200) / <alpha-value>)", 300: "rgb(var(--tw-yellow-300) / <alpha-value>)", 400: "rgb(var(--tw-yellow-400) / <alpha-value>)" },
        lime: { 200: "rgb(var(--tw-lime-200) / <alpha-value>)", 300: "rgb(var(--tw-lime-300) / <alpha-value>)", 400: "rgb(var(--tw-lime-400) / <alpha-value>)" },
        green: { 200: "rgb(var(--tw-green-200) / <alpha-value>)", 300: "rgb(var(--tw-green-300) / <alpha-value>)", 400: "rgb(var(--tw-green-400) / <alpha-value>)" },
        emerald: { 200: "rgb(var(--tw-emerald-200) / <alpha-value>)", 300: "rgb(var(--tw-emerald-300) / <alpha-value>)", 400: "rgb(var(--tw-emerald-400) / <alpha-value>)" },
        teal: { 200: "rgb(var(--tw-teal-200) / <alpha-value>)", 300: "rgb(var(--tw-teal-300) / <alpha-value>)", 400: "rgb(var(--tw-teal-400) / <alpha-value>)" },
        cyan: { 200: "rgb(var(--tw-cyan-200) / <alpha-value>)", 300: "rgb(var(--tw-cyan-300) / <alpha-value>)", 400: "rgb(var(--tw-cyan-400) / <alpha-value>)" },
        sky: { 200: "rgb(var(--tw-sky-200) / <alpha-value>)", 300: "rgb(var(--tw-sky-300) / <alpha-value>)", 400: "rgb(var(--tw-sky-400) / <alpha-value>)" },
        blue: { 200: "rgb(var(--tw-blue-200) / <alpha-value>)", 300: "rgb(var(--tw-blue-300) / <alpha-value>)", 400: "rgb(var(--tw-blue-400) / <alpha-value>)" },
        indigo: { 200: "rgb(var(--tw-indigo-200) / <alpha-value>)", 300: "rgb(var(--tw-indigo-300) / <alpha-value>)", 400: "rgb(var(--tw-indigo-400) / <alpha-value>)" },
        violet: { 200: "rgb(var(--tw-violet-200) / <alpha-value>)", 300: "rgb(var(--tw-violet-300) / <alpha-value>)", 400: "rgb(var(--tw-violet-400) / <alpha-value>)" },
        purple: { 200: "rgb(var(--tw-purple-200) / <alpha-value>)", 300: "rgb(var(--tw-purple-300) / <alpha-value>)", 400: "rgb(var(--tw-purple-400) / <alpha-value>)" },
        fuchsia: { 200: "rgb(var(--tw-fuchsia-200) / <alpha-value>)", 300: "rgb(var(--tw-fuchsia-300) / <alpha-value>)", 400: "rgb(var(--tw-fuchsia-400) / <alpha-value>)" },
        pink: { 200: "rgb(var(--tw-pink-200) / <alpha-value>)", 300: "rgb(var(--tw-pink-300) / <alpha-value>)", 400: "rgb(var(--tw-pink-400) / <alpha-value>)" },
        rose: { 200: "rgb(var(--tw-rose-200) / <alpha-value>)", 300: "rgb(var(--tw-rose-300) / <alpha-value>)", 400: "rgb(var(--tw-rose-400) / <alpha-value>)" },

        /* ── shadcn/ui CSS-var tokens ── */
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
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
        chart: {
          "1": "hsl(var(--chart-1))",
          "2": "hsl(var(--chart-2))",
          "3": "hsl(var(--chart-3))",
          "4": "hsl(var(--chart-4))",
          "5": "hsl(var(--chart-5))",
        },
      },
      borderRadius: {
        xs: "6px",
        sm: "8px",
        DEFAULT: "12px",
        md: "12px",
        lg: "16px",
        xl: "20px",
        "2xl": "24px",
        full: "9999px",
        /* keep var(--radius) alias */
        r: "var(--radius)",
      },
      boxShadow: {
        card: "0 12px 32px rgba(0, 0, 0, 0.18)",
        floating: "0 24px 64px rgba(0, 0, 0, 0.42)",
        focus: "0 0 0 4px rgba(76, 195, 151, 0.14)",
        "inset-border": "inset 0 0 0 1px rgba(214, 219, 217, 0.10)",
      },
      fontSize: {
        "2xs": ["11px", { lineHeight: "16px" }],
        xs:    ["12px", { lineHeight: "16px" }],
        sm:    ["13px", { lineHeight: "18px" }],
        base:  ["14px", { lineHeight: "20px" }],
        md:    ["15px", { lineHeight: "22px" }],
        lg:    ["16px", { lineHeight: "24px" }],
        xl:    ["20px", { lineHeight: "28px" }],
        "2xl": ["24px", { lineHeight: "32px" }],
        "3xl": ["28px", { lineHeight: "36px" }],
        "4xl": ["32px", { lineHeight: "40px" }],
      },
      spacing: {
        "4.5": "1.125rem",
        "13": "3.25rem",
        "18": "4.5rem",
        "72": "18rem",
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
        "fade-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "fade-in": "fade-in 0.18s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
