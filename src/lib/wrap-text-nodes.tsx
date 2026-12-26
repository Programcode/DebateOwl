import { Children, type ReactNode } from "react";

/**
 * Puts each run of bare text among `children` inside a <span>.
 *
 * A page translator (Chrome's, for one) replaces every text node with its own
 * <font> copy. React still holds the original node, so removing it, or
 * inserting a sibling before it, throws "NotFoundError: removeChild" /
 * "insertBefore" and the route falls into its error boundary. The translator
 * leaves elements in place, so text React may later swap (a label beside a
 * spinner, an item portaled into a Select) must sit inside one. Adjacent
 * strings share one span, so `{count} items` keeps its space.
 */
export function wrapTextNodes(children: ReactNode): ReactNode {
  // Radix SelectValue tells "no children" apart from an empty list.
  if (children === null || children === undefined) return children;
  // Always the keyed array, so siblings keep their keys when text comes and goes.
  const parts = Children.toArray(children);

  const wrapped: ReactNode[] = [];
  let text: string | null = null;
  let runs = 0;
  const closeRun = () => {
    if (text === null) return;
    // Keyed by run order, so a spinner appearing before the label keeps this span.
    wrapped.push(<span key={`text-${runs++}`}>{text}</span>);
    text = null;
  };
  for (const part of parts) {
    if (isText(part)) {
      text = (text ?? "") + String(part);
      continue;
    }
    closeRun();
    wrapped.push(part);
  }
  closeRun();
  return wrapped;
}

function isText(node: ReactNode): node is string | number {
  return typeof node === "string" || typeof node === "number";
}
