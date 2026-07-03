import { WritableSignal } from '@angular/core';

type LoadingKey =  "page" |  "details" | "toggle" |"confirm" | "form"  ;
type Loading = {
  [key in LoadingKey]?: WritableSignal<boolean>;
};

export type { Loading};