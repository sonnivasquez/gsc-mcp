import { MoveHorizontal } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

/** The scroll hint and keyboard stop follow the same overflow measurement. */
export function TableWithScrollHint({ label, className, children }: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const regionRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const region = regionRef.current;
    const table = region?.querySelector("table");
    if (!region || !table) return;
    const measure = () => setOverflowing(region.scrollWidth > region.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(region);
    observer.observe(table);
    measure();
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div
        ref={regionRef}
        className={className}
        tabIndex={overflowing ? 0 : undefined}
        role={overflowing ? "region" : undefined}
        aria-label={overflowing ? `${label} example data, scrollable table` : undefined}
      >
        {children}
      </div>
      <p hidden={!overflowing} className="home-table-hint">
        <MoveHorizontal aria-hidden="true" />Scroll sideways to see every column.
      </p>
    </>
  );
}
