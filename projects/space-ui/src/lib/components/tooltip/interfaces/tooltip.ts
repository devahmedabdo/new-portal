import { ConnectedPosition } from "@angular/cdk/overlay";
type TooltipPostion = "s" | "e" | "c"
type TooltipPositions = { [key in TooltipPostion]: ConnectedPosition[]; }

export type { TooltipPostion, TooltipPositions };