import {  inject, Injectable } from "@angular/core";
import { LayoutService } from "./layout.service";

@Injectable({
  providedIn: "root",
})
export class PrintService {
  isRTL = inject(LayoutService).isRTL()
  print2(id: string) {
    const element = document.getElementById(id)!.cloneNode(true);
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    if (!element) return;

    // Open print window
    const printWindow = window.open('', '_blank', 'width=800,height=600');
    if (!printWindow) return;

    // Create base HTML
    const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>Print</title>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        ${document.head.innerHTML}
        <style>
          body { padding: 20px; }
        </style>
        <link rel="stylesheet" href="styles/variables.css">
      </head>
      <body ${this.isRTL ? 'dir="rtl"' : ''}>

       <script>
        const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
        if(isMobile){
          window.print();
          window.alert('awdawd')
          setTimeout(() => {
          }, 100);
    
        }
        </script>
      </body>
      
    </html>
  `;

    // Write HTML
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.body.appendChild(element);
    // printWindow.document.close();


    if (!isMobile) {
      printWindow.onload = () => {
        printWindow.print();
      }
      printWindow.onafterprint = () => {
        // printWindow.close();
      }
    } else {
    }
  }
  print(id: string) {
    const original = document.getElementById(id);
    if (!original) return;

    // Clone content so original stays untouched
    const content = original.cloneNode(true) as HTMLElement;

    // Remove old iframe if exists
    const oldIframe = document.getElementById("print-frame") as HTMLIFrameElement;
    if (oldIframe) oldIframe.remove();

    // Create hidden iframe
    const iframe = document.createElement("iframe");
    iframe.id = "print-frame";
    iframe.style.position = "fixed";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "none";
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) return;

    // Write base HTML
    doc.open();
    doc.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>Print</title>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        ${document.head.innerHTML}
        <style>
          body { padding:8px; margin:0; }
        </style>
      </head>
      <body></body>
    </html>
  `);
    doc.close();

    // Wait until iframe finishes rendering
    iframe.onload = () => {
      if (!doc.body) return;

      // Set text direction
      doc.body.dir = this.isRTL ? "rtl" : "ltr";

      // Append cloned content AFTER doc is ready
      doc.body.appendChild(content);

      // Small delay before print
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      }, 200);
    };
  }

}
