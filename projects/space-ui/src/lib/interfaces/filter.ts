export type ParamsName = "search"|"page"|"limit"
export type Params = {
  [key in ParamsName]?: any;
};

export interface FilterParams {
  params: Params;
  used: boolean;
}
export interface Filter {
  search?: string;
  tags?: string;
  key?: string;
  start_date?: string;
  type_id?: string;
  device_type?: string;
  from?: string;
  to?: string;
  user_branch?: string;
}