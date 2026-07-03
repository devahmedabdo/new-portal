import { Injectable } from "@angular/core";
import { StorageType, Storage } from "../interfaces/storage";
import { utils, Counter, ModeOfOperation } from "aes-js";

@Injectable({
  providedIn: "root",
})
export class StorageServices {
  private key: Uint8Array=crypto.getRandomValues(new Uint8Array(32));

  // ----------------- Storage Methods -----------------
  setItem(
    key: string,
    value: any,
    expiresin: number = 7 * 24 * 60 * 60 * 1000,
    type: StorageType = "localStorage",
    encrypt: boolean = true
  ) {
    try {
      const strValue: string = JSON.stringify({
        value,
        expiresin: Date.now() + expiresin,
      });
      const savedValue = encrypt ? this.encrypt(strValue) : strValue;
      window[type].setItem(this.getKey(key), savedValue);
    } catch (err) {
      console.error("Error while saving data in storage", err);
    }
  }

  getItem(key: string, type: StorageType = "localStorage", encrypt: boolean = true) {
    try {
      const _key = this.getKey(key);
      const value = window[type].getItem(_key);
      if (!value) return null;
      const savedValue = encrypt ? this.decrypt(value) : value;
      const parsed: Storage = JSON.parse(savedValue);
      if (Date.now() > parsed.expiresin) {
        this.removeItem(key);
        return null;
      }
      return parsed.value;
    } catch (err) {
      console.warn("Error while retrieving storage item", err);
      return null;
    }
  }

  removeItem(key: string): void {
    localStorage.removeItem(this.getKey(key));
    sessionStorage.removeItem(this.getKey(key));
  }

  removeMany(...items: string[]): void {
    items.forEach((item) => this.removeItem(item));
  }

  private getKey(key: string): string {
    return `retm.${key.split("").reverse().join("")}`;
  }

  // ----------------- AES Methods -----------------

  encrypt(text: string): string {
    const iv = crypto.getRandomValues(new Uint8Array(16)); 
    const counter = new Counter(iv);
    const textBytes = utils.utf8.toBytes(text);
    const aesCtr = new ModeOfOperation.ctr(this.key, counter);
    const encryptedBytes = aesCtr.encrypt(textBytes);
    const combined = new Uint8Array(iv.length + encryptedBytes.length);
    combined.set(iv, 0);
    combined.set(encryptedBytes, iv.length);
    return utils.hex.fromBytes(combined);
  }

  decrypt(encryptedHex: string): string {
    const combined = utils.hex.toBytes(encryptedHex);
    const iv = combined.slice(0, 16); // أول 16 بايت = IV
    const encryptedBytes = combined.slice(16);
    const counter = new Counter(iv);
    const aesCtr = new ModeOfOperation.ctr(this.key, counter);
    const decryptedBytes = aesCtr.decrypt(encryptedBytes);
    return utils.utf8.fromBytes(decryptedBytes);
  }
}
