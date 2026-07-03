import { Signal, WritableSignal } from "@angular/core";

interface DataItem<T> {
  data?: WritableSignal<T>;
  link?: string;
}

interface ChachData {
  [key:string]: DataItem<any>; // Replace `any` with a more specific type if you know it
}

export type { ChachData}