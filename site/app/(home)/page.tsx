import { Picker } from '@/components/home/comment/picker';
import { CommentSection } from '@/components/home/comment/section';
import { DelegateSection } from '@/components/home/delegate/section';
import { EndSection } from '@/components/home/end';
import { FilesSection } from '@/components/home/files/section';
import { Hero } from '@/components/home/hero/hero';
import { InstallSection, MoreSection } from '@/components/home/more';
import { TokensSection } from '@/components/home/tokens/section';
import '@/components/home/css/home.css';

/**
 * Runs before the first paint, so the page opens on its generated self without a flash of the
 * finished one. If the rest of the script never arrives, the finished page comes back on its own.
 */
const OPENING = `(function(){var d=document.documentElement,on;try{on=localStorage.getItem('taste-motion')==='on'}catch(e){}if(on)d.dataset.motion='on';if(!on&&matchMedia('(prefers-reduced-motion: reduce)').matches||scrollY>80||location.hash)return;d.dataset.hero='slop';setTimeout(function(){delete d.dataset.hero},5000)})()`;

/** The page is itself a design under review in Taste: generated, commented on, fixed, then seen on its canvas. */
export default function HomePage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: OPENING }} />
      <noscript><style>{'.track{height:auto!important}'}</style></noscript>
      <Hero />
      <CommentSection />
      <DelegateSection />
      <TokensSection />
      <FilesSection />
      <MoreSection />
      <InstallSection />
      <EndSection />
      <Picker />
    </>
  );
}
