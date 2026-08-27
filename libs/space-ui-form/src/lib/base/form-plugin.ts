// form/base/form-plugin.ts (ملف جديد صغير، مفيهوش أي import من @core)
import { Provider, Type } from '@angular/core';

export interface FormPluginItem {
  component: Type<unknown>;
  order?: number;
  slot?: 'start' | 'end';
}

/** How the host app mounts a component into its own chrome (toolbar, header...). */
export type FormMountFn = (
  component: Type<unknown>,
  order: number,
  slot?: 'start' | 'end',
) => Provider[];