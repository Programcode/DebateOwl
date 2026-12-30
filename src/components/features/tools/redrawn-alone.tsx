import { memo, useLayoutEffect, useRef, useState, type ComponentType } from 'react';

/**
 * A tool page redraws on every letter typed in its form. This keeps the form
 * out of that: it is redrawn only when its own state or another prop changes,
 * and its `onSubmit` still calls the newest one the page passed.
 */
export function redrawnAlone<Data, Props>(Form: ComponentType<Props & { onSubmit: (data: Data) => void }>) {
  const Still = memo(Form) as unknown as typeof Form;
  return function RedrawnAlone(props: Props & { onSubmit: (data: Data) => void }) {
    const newest = useRef(props.onSubmit);
    useLayoutEffect(() => { newest.current = props.onSubmit; });
    const [onSubmit] = useState(() => (data: Data) => newest.current(data));
    return <Still {...props} onSubmit={onSubmit} />;
  };
}
