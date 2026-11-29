"use client";

import { cva, type VariantProps } from "class-variance-authority";
import { Tabs as TabsPrimitive } from "radix-ui";
import * as React from "react";
import { flushSync } from "react-dom";

import { cn } from "@/utils/cn";

function Tabs({ className, orientation = "horizontal", ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      orientation={orientation}
      className={cn("group/tabs flex gap-2 data-[orientation=horizontal]:flex-col", className)}
      {...props}
    />
  );
}

const tabsListVariants = cva(
  "group/tabs-list relative inline-flex w-fit items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-[orientation=horizontal]/tabs:h-9 group-data-[orientation=vertical]/tabs:h-fit group-data-[orientation=vertical]/tabs:flex-col data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        default: "bg-muted",
        capsule:
          "bg-background text-foreground h-full rounded-full p-1 shadow-xs [corner-shape:round] group-data-[orientation=horizontal]/tabs:h-full [&_[data-slot=tabs-trigger]]:text-foreground",
        line: "gap-1 bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function TabsList({
  className,
  variant = "default",
  children,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & VariantProps<typeof tabsListVariants>) {
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const [indicator, setIndicator] = React.useState({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    ready: false,
    slide: false,
  });

  const updateIndicator = React.useCallback((slide: boolean) => {
    const active = listRef.current?.querySelector<HTMLElement>('[data-state="active"]');
    if (!active) {
      setIndicator((prev) => ({ ...prev, ready: false }));
      return;
    }
    setIndicator({
      left: active.offsetLeft,
      top: active.offsetTop,
      width: active.offsetWidth,
      height: active.offsetHeight,
      ready: true,
      slide,
    });
  }, []);

  React.useEffect(() => {
    const list = listRef.current;
    if (!list) return;

    const place = requestAnimationFrame(() => updateIndicator(false));
    // 滑动只留给切换标签。标签栏自己变宽变窄时（拖侧栏、改窗口大小）底框要在同一帧贴上去，
    // 否则它会用那 0.3 秒去追标签，看着慢半拍
    const follow = () => flushSync(() => updateIndicator(false));

    const resizeObserver = new ResizeObserver(follow);
    resizeObserver.observe(list);

    const mutationObserver = new MutationObserver(() => requestAnimationFrame(() => updateIndicator(true)));
    mutationObserver.observe(list, {
      attributes: true,
      attributeFilter: ["data-state"],
      childList: true,
      subtree: true,
    });

    window.addEventListener("resize", follow);

    return () => {
      cancelAnimationFrame(place);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener("resize", follow);
    };
  }, [updateIndicator]);

  return (
    <TabsPrimitive.List
      ref={listRef}
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    >
      <div
        aria-hidden
        data-slot="tabs-indicator"
        className={cn(
          "pointer-events-none absolute rounded-md border border-transparent",
          indicator.slide ? "transition-all duration-300 ease-in-out" : "transition-none",
          variant === "capsule"
            ? "bg-accent rounded-full [corner-shape:round]"
            : "bg-background dark:border-input dark:bg-input/30 shadow-sm",
          "group-data-[variant=line]/tabs-list:border-b-foreground group-data-[variant=line]/tabs-list:rounded-none group-data-[variant=line]/tabs-list:border-b-2 group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:shadow-none group-data-[variant=line]/tabs-list:dark:bg-transparent",
          !indicator.ready && "opacity-0",
        )}
        style={{
          left: indicator.left,
          top: indicator.top,
          width: indicator.width,
          height: indicator.height,
        }}
      />
      {children}
    </TabsPrimitive.List>
  );
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "group-data-[variant=capsule]/tabs-list:rounded-full group-data-[variant=capsule]/tabs-list:[corner-shape:round] group-data-[variant=capsule]/tabs-list:focus-visible:border-transparent group-data-[variant=capsule]/tabs-list:focus-visible:ring-2 group-data-[variant=capsule]/tabs-list:focus-visible:outline-none group-data-[variant=capsule]/tabs-list:focus-visible:ring-inset",
        "text-foreground/60 hover:text-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-ring data-[state=active]:text-foreground dark:text-muted-foreground dark:hover:text-foreground dark:data-[state=active]:text-foreground relative z-10 inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-sm font-medium whitespace-nowrap transition-colors group-data-[orientation=vertical]/tabs:w-full group-data-[orientation=vertical]/tabs:justify-start focus-visible:ring-[3px] focus-visible:outline-1 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content data-slot="tabs-content" className={cn("flex-1 outline-none", className)} {...props} />;
}

export { Tabs, TabsContent, TabsList, tabsListVariants, TabsTrigger };
