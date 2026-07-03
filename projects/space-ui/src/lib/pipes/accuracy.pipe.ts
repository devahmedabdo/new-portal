import { inject, Pipe, PipeTransform } from "@angular/core";
import { StorageServices } from "../services/storage-services";

@Pipe({
  name: "accuracy",
})
export class AccuracyPipe implements PipeTransform {
  storage = inject(StorageServices)
  accuracy: number = this.storage.getItem("auth").settings?.accuracy || 2;
  transform(value: unknown): any {
    let num = Number(value).toFixed(this.accuracy);
    return num;
  }
}
