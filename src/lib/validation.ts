// Synchronized verbatim with firebase-blueprint.json & firestore.rules

export const BLUEPRINT_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  STORE_CODE_PATTERN: /^[A-Z0-9-]+$/,
  SKU_PATTERN: /^[A-Z0-9_-]+$/,
  INVITE_CODE_PATTERN: /^[A-Z0-9-]+$/,
  PREFIX_PATTERN: /^[A-Z0-9-]+$/,
  COMPANY_NAME_MIN: 2,
  COMPANY_NAME_MAX: 100,
  LOGO_DATA_URL_MAX: 80_000,
  SIGNATURE_PATH_MAX: 20_000,
  STORE_NAME_MIN: 2,
  STORE_NAME_MAX: 80,
  STORE_CODE_MIN: 2,
  STORE_CODE_MAX: 16,
  STORE_ADDRESS_MIN: 2,
  STORE_ADDRESS_MAX: 160,
  STORE_PHONE_MIN: 4,
  STORE_PHONE_MAX: 32,
  SKU_MIN: 2,
  SKU_MAX: 40,
  PRODUCT_NAME_MIN: 2,
  PRODUCT_NAME_MAX: 120,
  BRAND_MIN: 1,
  BRAND_MAX: 60,
  SPECS_MAX: 160,
  CUSTOMER_NAME_MAX: 80,
  CUSTOMER_CONTACT_MAX: 100,
  REFERENCE_MAX: 80,
  NOTES_MAX: 240,
  DISPLAY_NAME_MIN: 1,
  DISPLAY_NAME_MAX: 80,
  BACKUP_TITLE_MIN: 2,
  BACKUP_TITLE_MAX: 100,
  MAX_ASSIGNED_STORES: 20,
  MAX_PRICE: 1_000_000,
  MAX_THRESHOLD: 10_000,
  MAX_QUANTITY: 1_000_000,
} as const;

export function sanitizeId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned.slice(0, 128) || `id_${Date.now()}`;
}

export function sanitizeCode(raw: string, maxLen: number): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, maxLen);
}

export function sanitizeSku(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '-')
    .slice(0, BLUEPRINT_LIMITS.SKU_MAX);
}

export function clampText(raw: string, maxLen: number): string {
  return raw.trim().slice(0, maxLen);
}

export function validateBusinessInput(input: {
  companyName: string;
  currencySymbol: string;
  taxRatePct: number;
  invoicePrefix: string;
  receiptPrefix: string;
}): string | null {
  const name = input.companyName.trim();
  if (name.length < BLUEPRINT_LIMITS.COMPANY_NAME_MIN || name.length > BLUEPRINT_LIMITS.COMPANY_NAME_MAX) {
    return 'Company name must be 2–100 characters.';
  }
  if (input.currencySymbol.trim().length < 1 || input.currencySymbol.trim().length > 8) {
    return 'Currency symbol must be 1–8 characters.';
  }
  if (!Number.isFinite(input.taxRatePct) || input.taxRatePct < 0 || input.taxRatePct > 50) {
    return 'Tax rate must be between 0% and 50%.';
  }
  if (!BLUEPRINT_LIMITS.PREFIX_PATTERN.test(input.invoicePrefix) || input.invoicePrefix.length > 12) {
    return 'Invoice prefix must be 1–12 uppercase letters, numbers, or hyphens.';
  }
  if (!BLUEPRINT_LIMITS.PREFIX_PATTERN.test(input.receiptPrefix) || input.receiptPrefix.length > 12) {
    return 'Receipt prefix must be 1–12 uppercase letters, numbers, or hyphens.';
  }
  return null;
}

export function validateStoreInput(input: {
  name: string;
  code: string;
  address: string;
  phone: string;
}): string | null {
  const name = input.name.trim();
  const code = input.code.trim().toUpperCase();
  const address = input.address.trim();
  const phone = input.phone.trim();

  if (name.length < BLUEPRINT_LIMITS.STORE_NAME_MIN || name.length > BLUEPRINT_LIMITS.STORE_NAME_MAX) {
    return `Store name must be ${BLUEPRINT_LIMITS.STORE_NAME_MIN}–${BLUEPRINT_LIMITS.STORE_NAME_MAX} characters.`;
  }
  if (
    code.length < BLUEPRINT_LIMITS.STORE_CODE_MIN ||
    code.length > BLUEPRINT_LIMITS.STORE_CODE_MAX ||
    !BLUEPRINT_LIMITS.STORE_CODE_PATTERN.test(code)
  ) {
    return 'Store code must be 2–16 uppercase letters, numbers, or hyphens (e.g., DT-01).';
  }
  if (address.length < BLUEPRINT_LIMITS.STORE_ADDRESS_MIN || address.length > BLUEPRINT_LIMITS.STORE_ADDRESS_MAX) {
    return 'Store address is required (max 160 characters).';
  }
  if (phone.length < BLUEPRINT_LIMITS.STORE_PHONE_MIN || phone.length > BLUEPRINT_LIMITS.STORE_PHONE_MAX) {
    return 'Store phone number must be 4–32 characters.';
  }
  return null;
}

export function validateProductInput(input: {
  sku: string;
  name: string;
  brand: string;
  costPrice: number;
  sellingPrice: number;
  defaultLowStockThreshold: number;
}): string | null {
  const sku = input.sku.trim().toUpperCase();
  const name = input.name.trim();
  const brand = input.brand.trim();

  if (
    sku.length < BLUEPRINT_LIMITS.SKU_MIN ||
    sku.length > BLUEPRINT_LIMITS.SKU_MAX ||
    !BLUEPRINT_LIMITS.SKU_PATTERN.test(sku)
  ) {
    return 'SKU must be 2–40 uppercase alphanumeric characters, hyphens, or underscores.';
  }
  if (name.length < BLUEPRINT_LIMITS.PRODUCT_NAME_MIN || name.length > BLUEPRINT_LIMITS.PRODUCT_NAME_MAX) {
    return 'Product name must be 2–120 characters.';
  }
  if (brand.length < BLUEPRINT_LIMITS.BRAND_MIN || brand.length > BLUEPRINT_LIMITS.BRAND_MAX) {
    return 'Brand name must be 1–60 characters.';
  }
  if (!Number.isFinite(input.costPrice) || input.costPrice < 0 || input.costPrice > BLUEPRINT_LIMITS.MAX_PRICE) {
    return 'Cost price must be between 0 and 1,000,000.';
  }
  if (!Number.isFinite(input.sellingPrice) || input.sellingPrice < 0 || input.sellingPrice > BLUEPRINT_LIMITS.MAX_PRICE) {
    return 'Selling price must be between 0 and 1,000,000.';
  }
  if (
    !Number.isInteger(input.defaultLowStockThreshold) ||
    input.defaultLowStockThreshold < 0 ||
    input.defaultLowStockThreshold > BLUEPRINT_LIMITS.MAX_THRESHOLD
  ) {
    return 'Low-stock threshold must be a whole number between 0 and 10,000.';
  }
  return null;
}

export async function compressLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read logo file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxSide = 192;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/webp', 0.86);
        if (dataUrl.length > BLUEPRINT_LIMITS.LOGO_DATA_URL_MAX) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        }
        if (dataUrl.length > BLUEPRINT_LIMITS.LOGO_DATA_URL_MAX) {
          reject(new Error('Compressed logo still exceeds size limit. Please choose a simpler image.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
