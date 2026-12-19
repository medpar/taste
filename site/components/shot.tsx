import { asset } from '@/lib/shared';

/**
 * A screenshot of the canvas in the theme the reader is using. The light and
 * dark files come from scripts/shots.mjs.
 */
export function Shot({ name, alt, className = '' }: { name: string; alt: string; className?: string }) {
  const box = `block w-full h-auto rounded-xl border border-fd-border shadow-sm ${className}`;
  return (
    <>
      <img className={`shot-light ${box}`} src={asset(`/shots/${name}-light.webp`)} alt={alt} width={2880} height={1800} loading="lazy" decoding="async" />
      <img className={`shot-dark ${box}`} src={asset(`/shots/${name}-dark.webp`)} alt={alt} width={2880} height={1800} loading="lazy" decoding="async" />
    </>
  );
}

/** A diagram drawn for both themes. */
export function Diagram({ name, alt }: { name: string; alt: string }) {
  return (
    <>
      <img className="shot-light block w-full h-auto" src={asset(`/diagrams/${name}-light.svg`)} alt={alt} />
      <img className="shot-dark block w-full h-auto" src={asset(`/diagrams/${name}-dark.svg`)} alt={alt} />
    </>
  );
}
