 
import { Breadcrumb } from '../components/breadcrumbs/interfaces/breadcrumbs';
import { Lang } from './lang';

export interface IMenuList {
  permission:boolean
  title:Lang
  items:{
     name:Lang
     icon:string
     description:Lang
     link:string
     permission:boolean
  }[]
}

export interface RouteData {
   titles: Breadcrumb[]
   page?: PageConfig
   menu?: IMenuList[]
}
export interface ExportItem {
   label:string
   value?:string
}
export interface PageConfig {
   url?: string
   search?: boolean
   no_pagination?: boolean
   tabel_checkbox?: boolean
   has_search?: boolean
   no_add?: boolean
   popup?: boolean
   export?: ExportItem[] 
   print?: boolean
   bulk_delete?: boolean
   filter?: FilterConfig
   bulk_add?: boolean
   bulk_config?: BulkConfig[]
   permissions: {
      read?: boolean,
      add?: boolean,
      edit?: boolean,
      permanent_delete?: boolean,
      undo_delete?: boolean,
      delete?: boolean,
   }
   empty?: {
      header?: Lang
      description?: Lang
   }
}
export interface BulkConfig {
   key: string
   type?: boolean // "text"|"number"|"select"
   required?: boolean
   api?: string
}
export interface FilterConfig {
   view: number[]
   plus?: number[]
   required?: number[]
   not_multiple?: number[]
}
 