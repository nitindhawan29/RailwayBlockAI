/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Your existing custom colors
        railway: {
          deepBrown: '#3B1F16',
          brown: '#6B3418',
          orange: '#F97316',
          deepOrange: '#EA580C',
          goldenYellow: '#F4B942',
          warmCream: '#FFF8EE',
          mainText: '#2B211E',
        },
        // Stitch AI Theme colors (kept at root so class names match exactly)
        "inverse-primary": "#f4b7b6",
        "surface": "#fbf9f8",
        "on-primary-container": "#c38b8a",
        "secondary-container": "#fc820c",
        "secondary-fixed": "#ffdcc6",
        "on-primary-fixed-variant": "#663b3a",
        "background": "#fbf9f8",
        "tertiary-container": "#412f00",
        "on-error": "#ffffff",
        "outline-variant": "#d5c2c1",
        "primary-fixed-dim": "#f4b7b6",
        "error": "#ba1a1a",
        "tertiary-fixed": "#ffdf9e",
        "on-background": "#1b1c1c",
        "secondary-fixed-dim": "#ffb786",
        "primary-container": "#4d2626",
        "on-tertiary-container": "#c39200",
        "error-container": "#ffdad6",
        "on-secondary-container": "#5e2c00",
        "on-secondary": "#ffffff",
        "outline": "#837373",
        "secondary": "#964900",
        "on-surface": "#1b1c1c",
        "tertiary-fixed-dim": "#fabd00",
        "on-primary-fixed": "#331111",
        "tertiary": "#271b00",
        "on-tertiary-fixed-variant": "#5b4300",
        "surface-tint": "#815251",
        "surface-container-lowest": "#ffffff",
        "on-secondary-fixed-variant": "#723600",
        "surface-container": "#f0eded",
        "primary": "#341212",
        "inverse-on-surface": "#f3f0f0",
        "surface-container-high": "#eae8e7",
        "on-surface-variant": "#514443",
        "on-tertiary": "#ffffff",
        "surface-container-low": "#f6f3f2",
        "surface-bright": "#fbf9f8",
        "surface-container-highest": "#e4e2e1",
        "on-tertiary-fixed": "#261a00",
        "on-secondary-fixed": "#311300",
        "inverse-surface": "#303030",
        "on-error-container": "#93000a",
        "surface-dim": "#dcd9d9",
        "primary-fixed": "#ffdad8",
        "surface-variant": "#e4e2e1"
      },
      fontFamily: {
        sans: ['Plus Jakarta Sans', 'Inter', 'sans-serif'],
        // Added fonts from Stitch AI
        "body-md": ["Inter", "sans-serif"],
        "label-md": ["Inter", "sans-serif"],
        "title-lg": ["Inter", "sans-serif"],
        "display-lg": ["Inter", "sans-serif"],
        "body-lg": ["Inter", "sans-serif"],
        "headline-lg": ["Inter", "sans-serif"],
        "headline-md": ["Inter", "sans-serif"],
        "mono-data": ["JetBrains Mono", "monospace"],
      },
      keyframes: {
        pulseGlow: {
          '0%, 100%': { opacity: '0.4', transform: 'scale(1)' },
          '50%': { opacity: '0.8', transform: 'scale(1.05)' },
        },
        floatSlow: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-6px)' },
        }
      },
      animation: {
        'pulse-glow': 'pulseGlow 4s ease-in-out infinite',
        'float-slow': 'floatSlow 5s ease-in-out infinite',
      }
    },
  },
  plugins: [],
}