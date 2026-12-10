import { useEffect, useState, type CSSProperties } from 'react';
import type { NavTab } from './GlassSidebar';

const artwork = {
  overview: { file: 'overview.webp', palette: ['#23754b', '#284f4e'] },
  activity: { file: 'activity.webp', palette: ['#69485e', '#744c47'] },
  planning: { file: 'planning.webp', palette: ['#285a71', '#454969'] },
};

export type Artwork = keyof typeof artwork;

export function artworkForTab(tab: NavTab): Artwork {
  switch (tab) {
    case 'income':
    case 'expenses':
    case 'transfers':
    case 'account-adjustment':
    case 'credit-cards':
      return 'activity';
    case 'budget':
    case 'emi':
    case 'recurring-bills':
    case 'savings-goals':
    case 'net-worth':
    case 'tax-saver':
    case 'flow-planner':
    case 'runway':
      return 'planning';
    default:
      return 'overview';
  }
}

function sampleArtwork(image: HTMLImageElement, fallback: string[]): string[] {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 24;
  const context = canvas.getContext('2d');
  if (!context) return fallback;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);

  const midpoint = canvas.width / 2;
  return fallback.map((color, side) => {
    const channels = [0, 0, 0];
    let totalWeight = 0;
    for (let y = 0; y < canvas.height; y++) {
      for (let x = side * midpoint; x < (side + 1) * midpoint; x++) {
        const offset = (y * canvas.width + x) * 4;
        const red = data[offset];
        const green = data[offset + 1];
        const blue = data[offset + 2];
        const saturation = Math.max(red, green, blue) - Math.min(red, green, blue);
        channels[0] += red * saturation;
        channels[1] += green * saturation;
        channels[2] += blue * saturation;
        totalWeight += saturation;
      }
    }
    if (!totalWeight) return color;
    const peak = Math.max(...channels);
    return `rgb(${channels.map((channel) => Math.round((channel / peak) * 132)).join(' ')})`;
  });
}

export function useAmbientArtwork(activeArtwork: Artwork) {
  const imageUrl = `${import.meta.env.BASE_URL}artwork/${artwork[activeArtwork].file}`;
  const [sample, setSample] = useState<{ artwork: Artwork; palette: string[] }>();

  useEffect(() => {
    const image = new Image();
    image.onload = () => {
      const palette = sampleArtwork(image, artwork[activeArtwork].palette);
      setSample({ artwork: activeArtwork, palette });
    };
    image.src = imageUrl;
    return () => { image.onload = null; };
  }, [activeArtwork, imageUrl]);

  const palette = sample?.artwork === activeArtwork ? sample.palette : artwork[activeArtwork].palette;
  return {
    '--ambient-image': `url("${imageUrl}")`,
    '--ambient-primary': palette[0],
    '--ambient-secondary': palette[1],
  } as CSSProperties;
}
