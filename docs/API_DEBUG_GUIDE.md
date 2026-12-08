# INVENTRA API & Debugging Guide

Every backend error response returns:
```json
{
  "code": "ERROR_CODE",
  "message": "Human readable explanation",
  "trace_id": "8-char-trace-id"
}
```
Search `backend/logs/inventra.log` for the exact `trace_id` to inspect stack traces and request payloads.

## Health Check
`GET http://localhost:8000/api/v1/health`

## Sample Hardware RFID Observation Batch
```powershell
$headers = @{ "X-Device-Key" = "inventra-esp32-device-key-2026"; "Content-Type" = "application/json" }
$body = @{
  device_id = "esp32s3-handheld-01"
  reader_model = "CHAFON-MU910-M"
  session_id = "sess-bench-01"
  batch_id = "batch-0001"
  zone_id = "G1-SHIRTS"
  observations = @(@{ epc = "E28011700000020100000001"; rssi_dbm = -52; read_count = 4 })
} | ConvertTo-Json -Depth 5
Invoke-RestMethod -Uri "http://localhost:8000/api/v1/rfid/observations" -Method Post -Headers $headers -Body $body
```

