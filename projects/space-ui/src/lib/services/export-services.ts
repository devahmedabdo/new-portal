import { inject, Injectable } from "@angular/core";
// import { RetmService } from "./retm-services";
import * as XLSXS from "xlsx-js-style";
import { LayoutService } from "./layout.service";
import { Lang } from "../interfaces/lang";
import { ExportItem } from "../interfaces/route-data";
import { LangPipe } from "../../modules/shared/pipes/lang-pipe";
import { TranslatePipe } from "@ngx-translate/core";

@Injectable({
  providedIn: "root",
})
export class ExportServices {
  layout_s = inject(LayoutService)
  // translate_p = new TranslatePipe()
  // lang_p =  new LangPipe()
  // translate_p = new TranslatePipe()
  lang_s = inject(LayoutService)
  private resolver!: (data: any) => void;
  private rejecter!: () => void;
  // showModal(): Promise<any> {
  //   this.retm.data.export.data.next(true)
  //   return new Promise((resolve, reject) => {
  //     this.resolver = resolve;
  //     this.rejecter = reject;
  //   });
  // }
  resolve(data: any) {
    this.resolver?.(data);
  }
  reject() {
    this.rejecter?.();
  }

  // old
  generateExcelColumns(limit = 702) {
    const columns = [];
    let n = 1;
    while (columns.length < limit) {
      for (let i = 0; i < Math.pow(26, n) && columns.length < limit; i++) {
        let col = '';
        let num = i;
        for (let j = 0; j < n; j++) {
          col = String.fromCharCode(65 + (num % 26)) + col;
          num = Math.floor(num / 26);
        }
        columns.push(col);
      }
      n++;
    }
    return columns;
  }
  font_family: string = 'Noto Kufi Arabic'
  alignment = {
    vertical: "center",
    horizontal: "center",
  }
  exportExcelFinal(title: string, labels: string[], data: any[], exported_items: ExportItem[]): void {

    // before start need the first row is title  it will be object {ar,en}
console.log(exported_items)

    const wb = XLSXS.utils.book_new();
    // const lang = localStorage.getItem('lang') || 'ar'
    wb.Workbook = {
      Views: [{ RTL: this.layout_s.isRTL() }],
    };



    // STEP 2: Create data rows and styles
    let rows: any[] = [];
    let header_row: XLSXS.CellObject[] = [{
      v: title,
      t: "s",
      s: {
        font: {
          name: this.font_family,
          sz: 20,
          color: { rgb: "007aff" },
        },
        fill: { fgColor: { rgb: "e6f2ff" } },
        alignment: this.alignment,
      },
    },];
    let colWidth: any[] = [];

    let labels_row: XLSXS.CellObject[] = labels.map((label: any, keyIndex: any) => {
      colWidth.push({ wch: Math.max(label.length * 2, String(data[0][keyIndex]).length + 10) });
      return {
        v: label,
        t: "s",
        s: {
          font: {
            name: this.font_family,
            sz: 16,
            color: { rgb: "525252" },
          },
          fill: { fgColor: { rgb: "E9E9E9" } },
          alignment: this.alignment,
        },
      }
    });
    rows = [header_row, labels_row,
      ...data.map((e, i) => {
        return e.map((item: any,j:number) => {
          return {
            v: this.handel_data(item, exported_items[j]),
            t: "s",
            s: {
              font: {
                name: this.font_family,
                sz: 12,
              },
              fill: {
                fgColor: {
                  rgb: i % 2
                    ? "f5f5f5"
                    : "FFFFFF",
                },
              },
              alignment: this.alignment,
            },
          }
        })

      })
    ]

    console.log(rows)
    const ws = XLSXS.utils.aoa_to_sheet(rows);
    ws["!merges"] = [
      {
        s: { r: 0, c: 0 }, // Start of the merge: row 0, column 0 (top-left cell)
        e: { r: 0, c: rows[1].length - 1 }  // End of the merge: row 0, last column of second row (rows[1])
      }
    ];


    ws["!margins"] = { top: 15, bottom: 15, left: 15, right: 15 };
    ws["!cols"] = colWidth;
    ws["!rows"] = [{ hpx: 50 }, { hpx: 40 }];
    XLSXS.utils.book_append_sheet(wb, ws, title);
    XLSXS.writeFile(
      wb,
      `${title}.xlsx`,
    );
  }
  handel_data(value: any, label: ExportItem) {
    if(label.label == 'createdAt'){
      value = new Date(value).toUTCString()
    }else if(label.label == 'status'){
      value = value ? '✅': '❌'
    }
    return value || '-'
  }
}
