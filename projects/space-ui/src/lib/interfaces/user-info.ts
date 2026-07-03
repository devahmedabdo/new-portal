import { Lang } from "../../layout/components/lang/lang";

interface Executed {
  creator: {
    name:Lang
  }
  updater: {
    name:Lang
  }
  deleter: {
    name:Lang
  }
  at: Date
}
 
export type { Executed };