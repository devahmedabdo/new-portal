import { inject, Injectable } from "@angular/core";
import { TranslateService } from "@ngx-translate/core";

@Injectable({
  providedIn: "root",
})
export class MessageService {

  // notification: MessageService = inject(MessageService);
  translate: TranslateService = inject(TranslateService);

  messages: any = {
    add: {
      success: "addedSuccessfully",
      error: "addedFaild",
    },
    edit: {
      success: "editedSuccessfully",
      error: "editedFaild",
    },
    delete: {
      success: "deletedSuccessfully",
      error: "deletedFaild",
    },
    get: {
      success: "",
      error: "errorWhileFeching",
    },
    collect: {
      success: "cellectSuccess",
      error: "",
    },
    debit: {
      success: "debitSuccess",
      error: "",
    },
    cancele: {
      success: "cancleSuccess",
      error: "",
    },
    marketPlace: {
      success: "",
      error: "faildGetApp",
    },
    link: {
      success: "linkappsuccess",
      error: "",
    },
    revoke: {
      success: "revokedappsuccess",
      error: "",
    },
    revokeDevice: {
      success: "revokeDevicesuccess",
      error: "",
    },
    sync: {
      success: "syncSuccess",
      error: "syncError",
    },
    img: {
      success: "",
      error: "unspportedImg",
    },
    upload: {
      success: "uploadSuccess",
      error: "uploadFaild",
    },
    merchantAdd: {
      success: "addMarchantSucc",
      error: "",
    },
    merchantSwitch: {
      success: "switchSucc",
      error: "",
    },
    merchantDelete: {
      success: "deleteMarchantSucc",
      error: "",
    },
    dataUpdated: {
      success: "dataUpdatedSuccess",
      error: "dataUpdatedFaild",
    },
    integrte: {
      success: "integrteBranch",
      error: "",
    },
    revokeBranch: {
      success: "revokeBranchSuc",
      error: "",
    },
    copy: {
      success: "copySuccess",
      error: "",
    },
    chunk: {
      warning: "chunkErr",
    },
    update: {
      warning: "plsUpdate",
    },
    errors: {
      error: "frontError",
    },
  };
  message(message: any, type: any, duration: number = 2000) {
    // let sounds: any = {
    //   error: new Audio("assets/sounds/error.wav"),
    //   warning: new Audio("assets/sounds/error.wav"),
    // };
    // this.notification.create(
    //   type,
    //   this.translate.instant(
    //     this.messages[message] ? this.messages[message][type] : message
    //   ),
    //   this.messages[message] ? this.translate.instant(message) : null,
    //   {
    //     Position: "-right",
    //     Style: "simple",
    //     Duration: duration,
    //   }
    // );
    // try {
    //   // if (sounds[type]) sounds[type].play();
    // } catch (err) { }
  }
}
