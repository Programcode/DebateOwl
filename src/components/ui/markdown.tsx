import { Suspense, type ComponentType } from 'react';
import { lazyChunk, namedChunk } from '@/lib/lazy-chunk';
import { cn } from '@/lib/utils';

export interface MarkdownProps {
  children: string;
  className?: string;
  /** Render inside a line of text (label: value rows): paragraphs become spans. */
  inline?: boolean;
}

function PlainText({ children, className, inline }: MarkdownProps) {
  return <span className={cn(inline ? 'inline' : 'block', 'whitespace-pre-wrap wrap-anywhere', className)}>{children}</span>;
}

// The Markdown library is bigger than any page that uses it, and an empty form
// needs none of it. It starts loading with the page and is there long before an
// answer is. If it cannot load, the text shows without formatting.
const library: Promise<{ default: ComponentType<MarkdownProps> }> =
  namedChunk(() => import('./rendered-markdown'), 'RenderedMarkdown').catch(() => ({ default: PlainText }));
const RenderedMarkdown = lazyChunk(() => library);

export function Markdown(props: MarkdownProps) {
  return (
    // Holds the text's space, unseen, so saved work does not flash its asterisks.
    <Suspense fallback={<PlainText {...props} className={cn(props.className, 'invisible')} />}>
      <RenderedMarkdown {...props} />
    </Suspense>
  );
}
