import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/cn";

const badgeVariants = cva("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium", {
  variants: {
    variant: {
      default: "border-border bg-muted text-foreground",
      ok: "border-[rgba(12,255,214,0.28)] bg-[rgba(12,255,214,0.12)] text-[rgba(12,255,214,0.95)]",
      warn: "border-[rgba(255,210,110,0.25)] bg-[rgba(255,210,110,0.12)] text-[rgba(255,210,110,0.95)]",
      bad: "border-[rgba(255,82,82,0.25)] bg-[rgba(255,82,82,0.12)] text-[rgba(255,82,82,0.95)]"
    }
  },
  defaultVariants: {
    variant: "default"
  }
});

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

