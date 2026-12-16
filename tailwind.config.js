/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#FAF9F6',
        paper: '#FFFFFF',
        subtle: '#F4F2EC',
        hairline: '#E7E5E4',
        'hairline-strong': '#D6D3D1',
        ink: '#111111',
        'ink-secondary': '#44403C',
        'ink-muted': '#78716C',
        risev: '#FFC700',
        'risev-hover': '#F0BA00',
        'risev-soft': '#FFF8DB',
        'risev-ink': '#713F12',
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'Inter', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(17, 17, 17, 0.04), 0 4px 16px -4px rgba(17, 17, 17, 0.04)',
        'card-hover': '0 2px 4px rgba(17, 17, 17, 0.05), 0 12px 28px -8px rgba(17, 17, 17, 0.08)',
        float: '0 10px 36px -6px rgba(17, 17, 17, 0.14), 0 2px 8px -2px rgba(17, 17, 17, 0.06)',
        drawer: '-16px 0 48px -12px rgba(17, 17, 17, 0.14)',
      },
      borderRadius: {
        xl: '0.875rem',
        '2xl': '1.125rem',
        '3xl': '1.5rem',
      },
    },
  },
  plugins: [],
};
