import { isNative } from './platform';

/**
 * Scan one QR code (for example a guest's invitation card at the door).
 * In the Android app this uses Google's ML Kit code scanner: fast, works offline,
 * needs no camera permission. On the website it returns 'unsupported' so the
 * caller can show its own camera view or a manual code field.
 */
export type ScanResult = { status: 'ok'; value: string } | { status: 'cancelled' } | { status: 'unsupported' };

export const nativeScanner = isNative;

export async function scanQr(): Promise<ScanResult> {
  if (!isNative) return { status: 'unsupported' };
  const { BarcodeScanner, BarcodeFormat } = await import('@capacitor-mlkit/barcode-scanning');
  const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
  if (!available) {
    // First run on this phone: Google Play services downloads the scanner module (a few hundred KB).
    await BarcodeScanner.installGoogleBarcodeScannerModule();
    return { status: 'unsupported' };
  }
  try {
    const { barcodes } = await BarcodeScanner.scan({ formats: [BarcodeFormat.QrCode] });
    const value = barcodes[0]?.rawValue;
    return value ? { status: 'ok', value } : { status: 'cancelled' };
  } catch {
    return { status: 'cancelled' };
  }
}

/** A card QR holds https://<site>/c/<code>; return the code, or the raw text if it is just a code. */
export function cardCodeFrom(scanned: string): string {
  const m = scanned.match(/\/c\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : scanned.trim();
}
