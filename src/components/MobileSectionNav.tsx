import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A thumb-friendly section switcher for pages whose desktop sections live in
 * the sidebar. Each child is a real router link, so sharing, refresh and the
 * browser back button keep working exactly as they do on desktop.
 */
export function MobileSectionNav({
  label,
  activeId,
  children,
}: {
  label: string;
  activeId: string;
  children: ReactNode;
}) {
  const navRef = useRef<HTMLElement | null>(null);

  // A shared link can open directly on the last section. Bring that selection
  // into view without scrolling the page itself or adding motion on every tap.
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector('[aria-current="page"]');
    if (!nav || !(active instanceof HTMLElement)) return;
    const left = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
    nav.scrollTo({ left: Math.max(0, left) });
  }, [activeId]);

  return (
    <nav
      ref={navRef}
      aria-label={label}
      data-mobile-section-nav=""
      className="-mx-1 mb-3 flex gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:hidden"
    >
      {children}
    </nav>
  );
}

export function mobileSectionNavItemClass(active: boolean): string {
  return cn(
    "flex min-h-11 shrink-0 touch-manipulation items-center gap-2 whitespace-nowrap rounded-lg border px-3.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
    active
      ? "border-primary bg-accent text-accent-foreground"
      : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
  );
}
