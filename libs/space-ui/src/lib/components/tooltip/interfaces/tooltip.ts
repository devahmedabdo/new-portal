import { ConnectedPosition } from "@angular/cdk/overlay";
type TooltipPosition = "s" | "e" | "c"
type TooltipPositions = { [key in TooltipPosition]: ConnectedPosition[]; }

export type { TooltipPosition, TooltipPositions };