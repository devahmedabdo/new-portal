import { Lang } from "../../../interfaces/lang";

interface ControlErrors {
  [key: string]: {
    message: Lang;
    extra?: string;
  };
}
type InputType =
  | 'email'
  | 'number'
  | 'password'
  | 'textarea'
  | 'search'
  | 'tel'
  | 'text'
  | 'url'
export type { ControlErrors, InputType };