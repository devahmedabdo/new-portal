import { Lang } from "./lang";

export interface Supplier{
  name: Lang;
  phone: string;
  status: number;
  due_invoices: string[]; // IDs الفواتير الغير مسددة
  email: string;
  tax_number: string;
  address: string;
  max_limit: number; // الحد الأقصى للمسحوبات
  discount_cash?: number; // نسبة الخصم على الدفع الكاش
  code: number;
  vat: number; // نسبة ضريبة الإضافة
  debit: number;
  balance: number;
  credit: number; // رصيد دائن (فلوس المورد ليك)
  current_withdrawals: number; // المسحوبات الحالية
  return_period: number; // فترة المرتجعات بالأيام
  manager_name: string; // اسم المدير المسؤول عند المورد
  pharmacy_code: string; // اسم المدير المسؤول عند المورد
  deleted: boolean; // اسم المدير المسؤول عند المورد
  creator: {
    creator: string;
    at: Date;
  };
  updater: {
    updater: string;
    at: Date;
  };
  deleter: {
    deleter: string;
    at: Date;
  };
}
 
