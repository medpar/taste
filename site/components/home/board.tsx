/** An artboard as the canvas draws it: the name above a sheet that clips. `over` is drawn on top, unclipped. */
export function Board({ name, meta, over, children, className = '', ...rest }: { name: string; meta?: string; over?: React.ReactNode; children: React.ReactNode } & React.ComponentProps<'div'>) {
  return (
    <div className={`board ${className}`} {...rest}>
      <div className="board-label"><span>{name}</span>{meta && <i>{meta}</i>}</div>
      <div className="sheet">{children}</div>
      {over}
    </div>
  );
}
