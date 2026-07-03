import { Lang } from "./lang";

export type HttpMethod = 'get' | 'post' | 'patch' | 'put'| 'delete_data' | 'delete';
export interface Request {
  message?: Lang| null;
  errors?: {
    [key: string]: string
  }
}