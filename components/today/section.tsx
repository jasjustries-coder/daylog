import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function Section({
  title,
  action,
  children,
  className,
  id,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <Card className={cn("gap-2", className)} aria-labelledby={id ? `${id}-title` : undefined} role="region">
      <CardHeader className="flex items-center justify-between gap-2">
        <CardTitle id={id ? `${id}-title` : undefined} className="text-base">
          {title}
        </CardTitle>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
