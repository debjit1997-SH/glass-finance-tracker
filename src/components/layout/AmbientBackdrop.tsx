import type { Artwork } from './useAmbientArtwork';

export function AmbientBackdrop({ activeArtwork }: { activeArtwork: Artwork }) {
  return <div className="ambient-backdrop" data-artwork={activeArtwork} aria-hidden="true" />;
}
