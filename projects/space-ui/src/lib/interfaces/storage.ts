interface Storage {
  value: any;
  expiresin: number;
}

type StorageType = "localStorage" | "sessionStorage";

export type { Storage, StorageType };