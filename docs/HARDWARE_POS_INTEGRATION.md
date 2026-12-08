# INVENTRA Hardware & POS Integration Reference

## 1. Handheld RFID Subsystem (CHAFON MU910-M + ESP32-S3)
- **Architecture:** `CHAFON MU910-M (3.3V TTL UART @ 115200 bps) <-> ESP32-S3-DevKitC-1 -> Wi-Fi TLS HTTPS/WSS -> FastAPI`
- **MU910-M Power:** Dedicated regulated `5V / 2A` rail to `VCC` (Pin 9) and `GND` (Pins 10, 12). Never power from ESP32-S3 3.3V LDO.
- **UART Pin Mapping (3.3V TTL):** `MU910-M TXD (Pin 4) -> ESP32-S3 GPIO18 (RX)`, `MU910-M RXD (Pin 3) -> ESP32-S3 GPIO17 (TX)`, `MU910-M EN (Pin 11) -> ESP32-S3 GPIO4`.
- **RF Compliance (India):** Ensure 865–868 MHz band (WPC G.S.R. 853(E) + WPC ETA) and attach 50 Ω MMCX antenna before RF transmit.

## 2. POS Counter Integration
- **Counter Reader:** CHAFON CF-RU5102 / CF-RU5202 (865–868 MHz USB desktop reader).
- **POS Software Webhook Contract:** `POST /api/v1/pos/transactions` with `X-POS-Signature` (HMAC-SHA256 of raw request body) and unique `idempotency_key`.

