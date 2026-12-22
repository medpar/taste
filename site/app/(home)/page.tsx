import { CanvasSection } from '@/components/home/canvas/section';
import { EndSection } from '@/components/home/end';
import { FilesSection } from '@/components/home/files/section';
import { Hero } from '@/components/home/hero/hero';
import { MoreSection } from '@/components/home/more';
import { ThreeSection } from '@/components/home/three/section';
import { TokensSection } from '@/components/home/tokens/section';
import '@/components/home/css/home.css';

/** Runs before the first paint, so a reader who turned motion on here (motion.ts) gets it from the start. */
const MOTION = `try{if(localStorage.getItem('taste-motion')==='on')document.documentElement.dataset.motion='on'}catch(e){}`;

export default function HomePage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: MOTION }} />
      <Hero />
      <ThreeSection />
      <CanvasSection />
      <TokensSection />
      <FilesSection />
      <MoreSection />
      <EndSection />
    </>
  );
}
