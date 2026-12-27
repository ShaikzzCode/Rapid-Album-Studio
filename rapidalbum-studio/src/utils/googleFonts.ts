// Curated catalog of popular Google Fonts for wedding albums + arbitrary online font loading
export const POPULAR_GOOGLE_FONTS: string[] = [
  'Cormorant Garamond',
  'Playfair Display',
  'Great Vibes',
  'Allura',
  'Alex Brush',
  'Pinyon Script',
  'Parisienne',
  'Sacramento',
  'Tangerine',
  'Italianno',
  'Cinzel',
  'Bodoni Moda',
  'Libre Baskerville',
  'Lora',
  'Merriweather',
  'EB Garamond',
  'Fraunces',
  'Crimson Pro',
  'Spectral',
  'Prata',
  'Yeseva One',
  'Abril Fatface',
  'Marcellus',
  'Forum',
  'Tenor Sans',
  'Josefin Sans',
  'Montserrat',
  'Raleway',
  'Lato',
  'Poppins',
  'Manrope',
  'Plus Jakarta Sans',
  'DM Sans',
  'Outfit',
  'Work Sans',
  'Nunito',
  'Quicksand',
  'Oswald',
  'Bebas Neue',
  'Anton',
  'Barlow Condensed',
  'Dancing Script',
  'Pacifico',
  'Satisfy',
  'Kaushan Script',
  'Courgette',
  'Amatic SC',
  'Caveat',
  'Shadows Into Light',
  'Rozha One',
  'Noto Serif',
  'Noto Sans Devanagari',
  'Poppins',
  'Kalam',
  'Tiro Devanagari Hindi',
  'Yatra One',
];

const loadedFonts = new Set<string>(['Manrope', 'Cormorant Garamond', 'JetBrains Mono']);

export function loadGoogleFont(fontFamily: string): void {
  const clean = fontFamily.trim();
  if (!clean || loadedFonts.has(clean)) return;
  loadedFonts.add(clean);

  const familyParam = clean.replace(/\s+/g, '+');
  const href = `https://fonts.googleapis.com/css2?family=${familyParam}:ital,wght@0,400;0,500;0,600;0,700;1,400;1,600&display=swap`;

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.dataset.googleFont = clean;
  document.head.appendChild(link);
}
