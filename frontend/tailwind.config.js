/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        cmd: {
          abyss: '#050814',
          bg: '#0a0e1a',
          surface: '#0f131f',
          panel: '#171b28',
          elevated: '#1b1f2c',
          high: '#262937',
          highest: '#313442',
          border: '#3b494c',
          ink: '#dfe1f4',
          muted: '#bac9cc',
          outline: '#849396',
          cyan: '#00e5ff',
          'cyan-soft': '#c3f5ff',
          emerald: '#05e777',
          'emerald-soft': '#62ff96',
          crimson: '#ff3d71',
          amber: '#ffb300',
        },
      },
      fontFamily: {
        display: ['"Space Grotesk"', 'Inter', 'system-ui', 'sans-serif'],
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        'glow-cyan': '0 0 24px -4px rgba(0, 229, 255, 0.28)',
        'glow-emerald': '0 0 24px -4px rgba(5, 231, 119, 0.28)',
        'glow-crimson': '0 0 24px -4px rgba(255, 61, 113, 0.28)',
      },
    },
  },
  plugins: [],
};
