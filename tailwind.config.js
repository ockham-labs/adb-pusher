/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#0d1210',
        panel: '#141b18',
        line: '#233029',
        phosphor: '#5ee6a0',
        phosphorDim: '#2f6b4f',
        amber: '#e0a35c',
        rust: '#c9614a',
        paper: '#c9d6cf'
      },
      fontFamily: {
        mono: ['"JetBrains Mono"', '"SF Mono"', 'ui-monospace', 'monospace'],
        sans: ['Inter', 'system-ui', 'sans-serif']
      }
    }
  },
  plugins: []
};
