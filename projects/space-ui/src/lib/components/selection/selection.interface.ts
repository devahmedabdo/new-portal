 

type Size =  "xs" | "s" | "l" | "xl" |"xxl" ;
type SelectionType =  "switch" | "checkbox" | "radio" ;
type Sizes = {
  [key in Size]: number;
};

export type { Size,Sizes, SelectionType};