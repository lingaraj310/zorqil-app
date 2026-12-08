import { useEffect, useRef, useState, useCallback } from "react";

export interface UseBarcodeScannerOptions {
  onScan: (barcode: string) => void;
  minChars?: number;
  maxIntervalMs?: number;
  duplicateDebounceMs?: number;
  enabled?: boolean;
  ignoredElements?: string[]; // e.g. ["INPUT", "TEXTAREA", "SELECT"]
}

export function useBarcodeScanner({
  onScan,
  minChars = 4,
  maxIntervalMs = 100,
  duplicateDebounceMs = 800,
  enabled = true,
  ignoredElements = ["TEXTAREA"],
}: UseBarcodeScannerOptions) {
  const [lastScannedBarcode, setLastScannedBarcode] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [scanCount, setScanCount] = useState<number>(0);

  const bufferRef = useRef<string>("");
  const lastKeyTimeRef = useRef<number>(0);
  const lastScanTimeRef = useRef<number>(0);
  const lastBarcodeRef = useRef<string>("");
  const scanTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (!enabled) return;

      const target = event.target as HTMLElement | null;
      const targetTagName = target?.tagName?.toUpperCase() || "";

      // Allow scanner input even if an input element is focused IF it has data-barcode-receiver,
      // but ignore if user is inside general ignored elements like multiline TEXTAREA
      if (ignoredElements.includes(targetTagName)) {
        return;
      }

      const now = Date.now();
      const interval = now - lastKeyTimeRef.current;
      lastKeyTimeRef.current = now;

      // Handle barcode scanner completion terminator (Enter / Carriage Return)
      if (event.key === "Enter" || event.key === "\r" || event.key === "\n") {
        const candidate = bufferRef.current.trim();
        bufferRef.current = "";
        setIsScanning(false);

        if (candidate.length >= minChars) {
          // Check duplicate debounce
          const isDuplicate =
            candidate === lastBarcodeRef.current &&
            now - lastScanTimeRef.current < duplicateDebounceMs;

          if (!isDuplicate) {
            lastBarcodeRef.current = candidate;
            lastScanTimeRef.current = now;
            setLastScannedBarcode(candidate);
            setScanCount((prev) => prev + 1);

            // Stop event bubbling so Enter doesn't trigger random button clicks or page navigation
            event.preventDefault();
            event.stopPropagation();

            onScan(candidate);
          }
        }
        return;
      }

      // Ignore non-printable keys (Shift, Ctrl, Alt, Meta, CapsLock, Tab, Arrow keys, etc.)
      if (event.key.length > 1) {
        return;
      }

      // If delay between keystrokes exceeds threshold, this is a new scan sequence or slow human typing
      if (interval > maxIntervalMs) {
        bufferRef.current = event.key;
      } else {
        bufferRef.current += event.key;
      }

      setIsScanning(true);
      if (scanTimeoutRef.current) clearTimeout(scanTimeoutRef.current);
      scanTimeoutRef.current = setTimeout(() => {
        setIsScanning(false);
      }, 150);
    },
    [enabled, minChars, maxIntervalMs, duplicateDebounceMs, ignoredElements, onScan]
  );

  useEffect(() => {
    if (!enabled) return;
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      if (scanTimeoutRef.current) clearTimeout(scanTimeoutRef.current);
    };
  }, [enabled, handleKeyDown]);

  const clearLastScan = useCallback(() => {
    setLastScannedBarcode(null);
    bufferRef.current = "";
  }, []);

  return {
    lastScannedBarcode,
    isScanning,
    scanCount,
    clearLastScan,
  };
}
