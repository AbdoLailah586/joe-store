import type { Order, Product } from "../types";
import type { DetailRow, DetailSpec } from "../components/DetailsDialog";
import { formatDeliveryAddress } from "./deliveryAddress";
import { priceLabel, productNotice, publicSpecs } from "./amazonEnricher";
import {
  recordedStock,
  hasCostPrice,
  hasSellingPrice,
  hasImage,
  needsReview,
} from "./inventoryReports";

export const orderStatusNames: Record<string, string> = {
  pending: "قيد المراجعة",
  confirmed: "مؤكد",
  processing: "قيد التجهيز",
  shipped: "تم الشحن",
  out_for_delivery: "خرج للتوصيل",
  delivered: "تم التسليم",
  cancelled: "ملغى",
};
export const paymentStatusNames: Record<string, string> = {
  unpaid: "غير مدفوع",
  paid: "مسجل كمدفوع",
  verified: "مؤكد من المحل",
};
export const paymentMethodNames: Record<string, string> = {
  cod: "عند الاستلام",
  instapay: "إنستاباي",
  vodafone_cash: "فودافون كاش",
  credit_card: "بطاقة",
};
type FormatPrice = (value: number) => string;

export function inventoryMetricProducts(
  rows: Product[],
  index: number,
): Product[] {
  return rows.filter((p) =>
    index === 1
      ? (recordedStock(p) ?? 0) > 0
      : index === 2
        ? recordedStock(p) === 0
        : index === 3
          ? needsReview(p)
          : index === 4
            ? (recordedStock(p) ?? 0) > 0 && hasCostPrice(p)
            : index === 5
              ? (recordedStock(p) ?? 0) > 0 && hasSellingPrice(p)
              : index === 6
                ? !hasSellingPrice(p)
                : index === 7
                  ? !hasImage(p)
                  : true,
  );
}

export function analyticsMetricOrders(rows: Order[], index: number): Order[] {
  return rows.filter((o) =>
    index === 1 || index >= 4
      ? o.order_status === "delivered"
      : index === 2
        ? o.order_status === "cancelled"
        : index === 3
          ? !["delivered", "cancelled"].includes(o.order_status)
          : true,
  );
}

export function orderDetail(
  order: Order,
  formatPrice: FormatPrice,
  onProduct?: (product: Product) => void,
): DetailSpec {
  return {
    title: `الطلب #${order.order_number}`,
    description:
      "تفاصيل هذا الطلب كما هي مسجلة. عرض البيانات لا يغيّر حالة الطلب أو الدفع.",
    facts: [
      {
        label: "حالة الطلب",
        value: orderStatusNames[order.order_status] || order.order_status,
      },
      {
        label: "حالة الدفع",
        value: paymentStatusNames[order.payment_status] || order.payment_status,
      },
      {
        label: "طريقة الدفع",
        value: paymentMethodNames[order.payment_method] || order.payment_method,
      },
      {
        label: "تاريخ الطلب",
        value: new Date(order.created_at).toLocaleString("ar-EG-u-nu-latn"),
      },
      { label: "العميل", value: order.customer_name },
      {
        label: "عنوان التوصيل",
        value:
          formatDeliveryAddress(order) ||
          [order.governorate, order.city].filter(Boolean).join(" - "),
      },
      { label: "قيمة المنتجات", value: formatPrice(order.subtotal) },
      { label: "الشحن", value: formatPrice(order.shipping_fee) },
      { label: "الخصم المسجل", value: formatPrice(order.discount || 0) },
      { label: "الإجمالي المسجل", value: formatPrice(order.total) },
      ...(order.courier_name
        ? [{ label: "المندوب / شركة الشحن", value: order.courier_name }]
        : []),
      ...(order.tracking_number
        ? [{ label: "رقم التتبع", value: order.tracking_number }]
        : []),
      ...(order.cancellation_reason
        ? [{ label: "سبب الإلغاء", value: order.cancellation_reason }]
        : []),
    ],
    rows: order.items.map((item, i) => ({
      id: `${item.product.id}-${i}`,
      label: item.product.name_ar,
      subtitle: [item.selected_storage, item.selected_color]
        .filter(Boolean)
        .join(" / "),
      value: formatPrice(item.product.price * item.quantity),
      facts: [
        { label: "الكمية", value: item.quantity },
        {
          label: "سعر القطعة المسجل في الطلب",
          value: formatPrice(item.product.price),
        },
      ],
      ...(onProduct ? { onOpen: () => onProduct(item.product) } : {}),
    })),
  };
}

export function orderRows(
  orders: Order[],
  formatPrice: FormatPrice,
  onOrder: (order: Order) => void,
): DetailRow[] {
  return orders.map((order) => ({
    id: order.id,
    label: `#${order.order_number} — ${order.customer_name}`,
    subtitle: `${orderStatusNames[order.order_status] || order.order_status} • ${paymentStatusNames[order.payment_status] || order.payment_status}`,
    value: formatPrice(order.total),
    onOpen: () => onOrder(order),
  }));
}

export function productDetail(
  product: Product,
  language: string,
  formatPrice: FormatPrice,
  admin = false,
): DetailSpec {
  const ar = language === "ar";
  return {
    title: (ar ? product.name_ar : product.name_en) || product.name_ar,
    description:
      [
        ar ? product.description_ar : product.description_en,
        productNotice(product, language),
      ]
        .filter(Boolean)
        .join("\n\n") ||
      (ar
        ? "لا يوجد وصف إضافي مسجل لهذا المنتج."
        : "No further product description is recorded."),
    facts: [
      { label: ar ? "الماركة" : "Brand", value: product.brand || "—" },
      { label: ar ? "الموديل" : "Model", value: product.model_name || "—" },
      {
        label: ar ? "السعر" : "Price",
        value: priceLabel(product, language, formatPrice),
      },
      {
        label: ar ? "التوافر" : "Availability",
        value:
          product.in_stock !== false && product.stock > 0
            ? ar
              ? "متوفر"
              : "In stock"
            : ar
              ? "غير متوفر"
              : "Unavailable",
      },
      {
        label: ar ? "الضمان المسجل" : "Recorded warranty",
        value: formatProductWarranty(
          product,
          ar,
          "غير محدد (بدون ضمان)",
          "Not specified (no warranty)"
        ),
      },
      { label: "SKU", value: product.sku || product.id },
      ...(admin
        ? [
            {
              label: "الكمية المسجلة",
              value: recordedStock(product) ?? "غير محددة",
            },
            {
              label: "حالة الظهور",
              value: product.is_active === false ? "مخفي" : "معروض",
            },
            {
              label: "تكلفة القطعة",
              value:
                product.cost_price > 0
                  ? formatPrice(product.cost_price)
                  : "غير محددة",
            },
          ]
        : []),
      ...filterDisplaySpecs(publicSpecs(product.specs), hasProductWarranty(product)).map(([label, value]) => ({
        label,
        value,
      })),
    ],
  };
}

export function productRows(
  products: Product[],
  formatPrice: FormatPrice,
  onProduct: (product: Product) => void,
  admin = false,
): DetailRow[] {
  return products.map((product) => ({
    id: product.id,
    label: product.name_ar,
    subtitle: `${product.sku || product.id} • ${product.brand || "—"}`,
    value: product.price > 0 ? formatPrice(product.price) : "السعر غير محدد",
    ...(admin
      ? {
          facts: [
            {
              label: "الكمية المسجلة",
              value: recordedStock(product) ?? "غير محددة",
            },
          ],
        }
      : {}),
    onOpen: () => onProduct(product),
  }));
}

const NON_WARRANTY_SPEC_REGEX = /^(?:[-—.\s]*|n\/a|none|null|0)$/i;
const EXPLICIT_NO_WARRANTY_REGEX =
  /بدون\s*ضمان|لا\s*يوجد\s*ضمان|بلا\s*ضمان|no\s*warranty|without\s*warranty/i;
const UNSPECIFIED_WARRANTY_REGEX =
  /لا\s*يوجد|غير\s*محدد|غير\s*متوفر|لم\s*تُ?حدد|اسأل\s*المحل|اسأل\s*عن\s*الضمان|ask\s*(?:the\s*)?store|ask\s*about\s*warranty|unspecified|not\s*specified/i;

export function getExplicitWarrantySpec(
  product: Pick<Product, "specs" | "quick_specs">
): string {
  const raw =
    product.specs?.["الضمان"] ??
    product.specs?.["warranty"] ??
    product.quick_specs?.["الضمان"] ??
    product.quick_specs?.["warranty"] ??
    "";
  return typeof raw === "string" ? raw.trim() : "";
}

export function isWarrantyPlaceholderSpec(value: string): boolean {
  const trimmed = String(value || "").trim();
  if (!trimmed) return true;
  return (
    NON_WARRANTY_SPEC_REGEX.test(trimmed) ||
    UNSPECIFIED_WARRANTY_REGEX.test(trimmed)
  );
}

export function isExplicitNoWarranty(
  product: Pick<Product, "warranty_months" | "specs" | "quick_specs">
): boolean {
  if (Number(product.warranty_months || 0) > 0) return false;
  const explicit = getExplicitWarrantySpec(product);
  return Boolean(explicit) && EXPLICIT_NO_WARRANTY_REGEX.test(explicit);
}

export function hasProductWarranty(
  product: Pick<Product, "warranty_months" | "specs" | "quick_specs">
): boolean {
  if (Number(product.warranty_months || 0) > 0) return true;
  const explicit = getExplicitWarrantySpec(product);
  if (!explicit) return false;
  if (EXPLICIT_NO_WARRANTY_REGEX.test(explicit)) return false;
  if (isWarrantyPlaceholderSpec(explicit)) return false;
  return true;
}

export function filterDisplaySpecs(
  specs: Record<string, string> | undefined,
  hasWarranty: boolean
): [string, string][] {
  return Object.entries(specs || {}).filter(([key, val]) => {
    if (typeof val !== "string") return false;
    const lowerKey = key.trim().toLowerCase();
    if ((lowerKey === "الضمان" || lowerKey === "warranty") && !hasWarranty && isWarrantyPlaceholderSpec(val)) {
      return false;
    }
    return true;
  });
}

export function formatProductWarranty(
  product: Pick<Product, "warranty_months" | "specs" | "quick_specs">,
  ar: boolean,
  fallbackAr: string,
  fallbackEn: string,
  unitAr = "شهر",
  unitEn = "months"
): string {
  const months = Number(product.warranty_months || 0);
  if (months > 0) {
    return `${months} ${ar ? unitAr : unitEn}`;
  }
  const explicit = getExplicitWarrantySpec(product);
  if (explicit && EXPLICIT_NO_WARRANTY_REGEX.test(explicit)) {
    return ar ? "بدون ضمان" : "No warranty";
  }
  if (explicit && !isWarrantyPlaceholderSpec(explicit)) {
    return explicit;
  }
  return ar ? fallbackAr : fallbackEn;
}
