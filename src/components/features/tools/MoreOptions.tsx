import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** The settings most students never change, one tap away. Open from the start when `inUse`, so nothing set earlier is hidden. */
export function MoreOptions({ id, inUse = false, children }: { id: string; inUse?: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(inUse);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Closed, it is only squashed to no height, so Tab would still reach what is inside.
    if (content.current) content.current.inert = !open;
  }, [open]);

  return (
    <div className="space-y-4">
      <Button type="button" variant="outline" className="h-10 w-full justify-between" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          {t('common.moreOptions')}
        </span>
        <ChevronDown className={`h-4 w-4 transition-transform duration-150 ease-out-strong ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </Button>
      <div ref={content} id={id} className="motion-expand" data-open={open} aria-hidden={!open}>
        <div className="space-y-4 pt-1">{children}</div>
      </div>
    </div>
  );
}
