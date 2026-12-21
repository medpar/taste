import { Icon } from '../icons';

/** The app around the canvas: the toolbar and the page list. A picture of it, so it is hidden from readers' tools. */
export function Toolbar({ ref, zoom }: { ref: React.Ref<HTMLDivElement>; zoom: React.Ref<HTMLSpanElement> }) {
  return (
    <div className="tools" ref={ref} aria-hidden="true">
      <b>Taste site</b>
      <div className="tools-set">
        <span data-on><Icon name="select" /></span>
        <span><Icon name="frame" /></span>
        <span><Icon name="text" /></span>
        <span><Icon name="comment" /></span>
        <span><Icon name="note" /></span>
      </div>
      <span className="tools-zoom" ref={zoom}>100%</span>
    </div>
  );
}

const SCREENS = ['Home', 'Home, as generated', 'Home, big type', 'Home, dark', 'Home phone', 'Home phone, dark'];

export function Layers({ ref }: { ref: React.Ref<HTMLDivElement> }) {
  return (
    <div className="layers" ref={ref} aria-hidden="true">
      <small>Pages</small>
      <span data-on>Website</span>
      <span>Moodboard</span>
      <small>On this page</small>
      {SCREENS.map((name, i) => <span key={name} data-pick={i === 0 || undefined}><Icon name="frame" size={13} />{name}</span>)}
    </div>
  );
}
