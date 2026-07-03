import { Injectable } from "@angular/core";

@Injectable({
  providedIn: "root",
})
export class DateService {
  lm: Date = new Date(new Date().setDate(new Date().getDate() - 29))  // last 30 day
  fdom: Date = new Date(
    new Date().getFullYear() +
    "-" +
    (new Date().getMonth() + 1).toString().padStart(2, "0") +
    "-01"
  )  // first day of month
  cdom: Date = new Date(
    new Date().getFullYear() +
    "-" +
    (new Date().getMonth() + 1).toString().padStart(2, "0") +
    "-" +
    new Date().getDate().toString().padStart(2, "0")
  )  // current day of month
  lw: Date = new Date( new Date().setDate(new Date().getDate() - 7) );  // last week

  dateReformat(unFormatedDate: any,inView=true) {
    if (!unFormatedDate || !inView) return null
    let newDate = new Date(unFormatedDate);
    let formatedDate =
      newDate.getFullYear() +
      "-" +
      (newDate.getMonth() + 1).toString().padStart(2, "0") +
      "-" +
      newDate.getDate().toString().padStart(2, "0");
    return formatedDate;
  }
  dft(time: string) {
    // date from time
    if (!time) return null
    let date: Date = new Date();
    let dateContent: string[] = time.split(":")
    date.setHours(+dateContent[0], +dateContent[1], +dateContent[2]|| 0);
    return date;
  }
  tfd(date: any,inView=true,withSec=false): string|null {
    // time from date
    if (!date || !inView) return null
    const newDate = new Date(date);
    const tfd = `${newDate.getHours().toString().padStart(2, "0")}:${newDate.getMinutes().toString().padStart(2, "0")}${ withSec ?":"+ newDate.getSeconds().toString().padStart(2, "0"):""}`
    return tfd;
  }
}
