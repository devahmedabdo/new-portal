import { Lang } from "../../../interfaces/lang";

type ToastType = "primary" | "warning" | "success" | "error" | "info";
interface ToastData {
  id: number;
  type?: ToastType
  message?: Lang | string;
  header?: Lang | string;
  icon?: string;
  duration?: number;
}
interface ToastOption {
  type? : ToastType
  message? : Lang | string;
  header?: Lang | string;
  icon ?: string;
  mini ?: boolean;
  duration?: number;
}

export type { ToastType, ToastData, ToastOption };
