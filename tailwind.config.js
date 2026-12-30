/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      // Tailwind only ships a coarse opacity scale (multiples of 5). Design tokens in this
      // app use fine-grained alphas like text-white/24 or bg-white/12, so provide every integer.
      opacity: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [String(i), String(i / 100)])),
      fontFamily: {
        sans: [
          '"SF Pro Display"',
          '"Segoe UI Variable Display"',
          '"PingFang SC"',
          '"Microsoft YaHei UI"',
          'system-ui',
          'sans-serif',
        ],
      },
      colors: {
        ink: {
          primary: '#121826',
          secondary: '#455166',
          muted: '#6c7990',
        },
      },
      boxShadow: {
        glass:
          '0 18px 45px rgba(24, 39, 75, 0.10), 0 4px 12px rgba(24, 39, 75, 0.05), inset 0 1px 0 rgba(255, 255, 255, 0.88), inset 0 -1px 0 rgba(255, 255, 255, 0.35)',
        'glass-float':
          '0 24px 60px rgba(20, 32, 66, 0.15), 0 6px 18px rgba(20, 32, 66, 0.07), inset 0 1.5px 0 rgba(255, 255, 255, 0.94), inset 0 -1px 0 rgba(255, 255, 255, 0.42)',
        'glass-sm':
          '0 8px 24px rgba(24, 39, 75, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.85)',
      },
    },
  },
  plugins: [],
};
