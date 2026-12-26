import { NavLink as RouterNavLink, type NavLinkProps } from "react-router-dom";
import { forwardRef, type FocusEvent, type PointerEvent } from "react";
import { cn } from "@/lib/utils";
import { useRoutePrefetch } from "@/hooks/use-route-prefetch";

interface NavLinkCompatProps extends Omit<NavLinkProps, "className" | "onPointerEnter" | "onTouchStart"> {
  className?: string;
  activeClassName?: string;
}

const NavLink = forwardRef<HTMLAnchorElement, NavLinkCompatProps>(
  ({
    className,
    activeClassName,
    to,
    onPointerLeave,
    onFocus,
    onBlur,
    onPointerDown,
    ...props
  }, ref) => {
    const intentHandlers = useRoutePrefetch(to);

    return (
      <RouterNavLink
        ref={ref}
        to={to}
        className={({ isActive }) => cn(className, isActive && activeClassName)}
        {...props}
        onPointerEnter={intentHandlers.onPointerEnter}
        onPointerLeave={(event: PointerEvent<HTMLAnchorElement>) => {
          onPointerLeave?.(event);
          intentHandlers.onPointerLeave(event);
        }}
        onFocus={(event: FocusEvent<HTMLAnchorElement>) => {
          onFocus?.(event);
          if (!event.defaultPrevented) intentHandlers.onFocus(event);
        }}
        onBlur={(event: FocusEvent<HTMLAnchorElement>) => {
          onBlur?.(event);
          intentHandlers.onBlur(event);
        }}
        onPointerDown={(event: PointerEvent<HTMLAnchorElement>) => {
          onPointerDown?.(event);
          if (!event.defaultPrevented) intentHandlers.onPointerDown(event);
        }}
        onTouchStart={intentHandlers.onTouchStart}
      />
    );
  },
);

NavLink.displayName = "NavLink";

export { NavLink };
