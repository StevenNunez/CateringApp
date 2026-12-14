/** @type {import('tailwindcss').Config} */
// Sistema de diseño de CateringApp: ver docs/DESIGN.md antes de agregar colores
// o estilos nuevos. Regla corta: el naranja (`primary`) es para rellenos
// (botones, chips activos); para texto naranja usa `primary-ink`.
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Marca
        primary: {
          DEFAULT: 'hsl(25 60% 61%)', // #D79260 naranja: rellenos de botones y chips (texto oscuro encima)
          ink: 'hsl(22 70% 36%)', //     #9C4B1C naranja oscuro: precios, links y texto destacado (5,3:1)
          soft: 'hsl(28 70% 92%)', //    #F8E7D7 fondo suave de avisos de la marca
        },
        accent: {
          DEFAULT: 'hsl(67 33% 45%)', // #90994D oliva: detalles, ilustraciones
          ink: 'hsl(67 40% 28%)', //     #5D642B oliva oscuro: texto y rellenos con texto blanco (6,3:1)
        },
        // Superficies y texto
        background: 'hsl(41 33% 93%)', // #F3EFE7 fondo de la página
        surface: 'hsl(40 40% 97%)', //    #FAF8F4 tarjetas y paneles
        secondary: 'hsl(41 20% 88%)', //  #E7E3DA rellenos suaves, bordes y botones secundarios
        line: 'hsl(38 18% 82%)', //       #DAD4C8 bordes
        foreground: 'hsl(20 14% 4%)', //  #0C0A09 texto principal
        muted: 'hsl(25 8% 38%)', //       #696059 texto secundario (5,4:1)
        // Estados
        success: { DEFAULT: 'hsl(140 45% 30%)', soft: 'hsl(140 35% 92%)' },
        warning: { DEFAULT: 'hsl(32 80% 30%)', soft: 'hsl(43 90% 93%)' },
        danger: { DEFAULT: 'hsl(0 65% 45%)', soft: 'hsl(0 70% 95%)' },
        info: { DEFAULT: 'hsl(205 60% 32%)', soft: 'hsl(205 60% 94%)' },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        headline: ['"Playfair Display"', 'Georgia', 'serif'],
      },
      borderRadius: {
        card: '0.75rem',
      },
      boxShadow: {
        card: '0 1px 2px rgb(45 30 15 / 0.06), 0 4px 14px rgb(45 30 15 / 0.06)',
        'card-hover': '0 2px 4px rgb(45 30 15 / 0.08), 0 10px 24px rgb(45 30 15 / 0.10)',
      },
    },
  },
  plugins: [],
};
