// Drawn with CSS, so nothing is fetched and the security policy stays as it is.
export const WALLPAPERS = [
  { id: 'none', label: 'Plain', style: undefined },
  { id: 'dots', label: 'Dots', style: { backgroundImage: 'radial-gradient(rgb(var(--c-accent) / 0.25) 1px, transparent 1px)', backgroundSize: '18px 18px' } },
  { id: 'blush', label: 'Blush', style: { backgroundImage: 'linear-gradient(160deg, rgb(var(--c-accent) / 0.22), transparent 70%)' } },
  { id: 'stripes', label: 'Stripes', style: { backgroundImage: 'repeating-linear-gradient(45deg, rgb(var(--c-accent) / 0.08) 0 12px, transparent 12px 24px)' } },
];

export const wallpaperStyle = (id) => WALLPAPERS.find(w => w.id === id)?.style;
