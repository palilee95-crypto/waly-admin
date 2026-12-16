/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#F6F6F9',
        paper: '#FFFFFF',
        subtle: '#F2F2F6',
        hairline: '#ECECEF',
        'hairline-strong': '#DCDCE2',
        ink: '#141416',
        'ink-secondary': '#4B4B55',
        'ink-muted': '#7C7C88',
        risev: '#FFD014',
        'risev-hover': '#F3C200',
        'risev-soft': '#FFF7CC',
        'risev-ink': '#713F12',
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'Inter', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        card: '0 2px 10px -2px rgba(20, 20, 22, 0.04), 0 12px 32px -12px rgba(20, 20, 22, 0.06)',
        'card-hover': '0 4px 16px -2px rgba(20, 20, 22, 0.06), 0 20px 42px -14px rgba(20, 20, 22, 0.10)',
        rail: '0 8px 32px -8px rgba(20, 20, 22, 0.08), 0 1px 3px rgba(20, 20, 22, 0.04)',
        float: '0 16px 48px -10px rgba(20, 20, 22, 0.16), 0 2px 10px -2px rgba(20, 20, 22, 0.06)',
        drawer: '-20px 0 56px -14px rgba(20, 20, 22, 0.16)',
        pill: '0 4px 14px -2px rgba(255, 208, 20, 0.45)',
      },
      borderRadius: {
        xl: '0.875rem',
        '2xl': '1.25rem',
        '3xl': '1.625rem',
      },
    },
  },
  plugins: [],
};
