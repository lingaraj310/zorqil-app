Write-Host "=== TEST 1: Scan valid barcode (8901234001018) ==="
$body1 = @{ barcode = "8901234001018"; device_id = "ESP32_TEAM6_001" } | ConvertTo-Json
$res1 = Invoke-RestMethod -Uri "http://localhost:8000/api/v1/encoding/station/prepare-garment" -Method Post -ContentType "application/json" -Body $body1
Write-Host "Allocated Item 1: $($res1.item_id) | SKU: $($res1.product.sku) | Status: $($res1.status)"

Write-Host "=== TEST 2: Scan SAME barcode again for second physical garment ==="
$body2 = @{ barcode = "8901234001018"; device_id = "ESP32_TEAM6_001" } | ConvertTo-Json
$res2 = Invoke-RestMethod -Uri "http://localhost:8000/api/v1/encoding/station/prepare-garment" -Method Post -ContentType "application/json" -Body $body2
Write-Host "Allocated Item 2: $($res2.item_id) | SKU: $($res2.product.sku)"
if ($res1.item_id -ne $res2.item_id) {
    Write-Host "PASS: Same barcode allocated two DISTINCT physical item IDs!" -ForegroundColor Green
} else {
    Write-Host "FAIL: Duplicate item ID generated!" -ForegroundColor Red
}

Write-Host "=== TEST 3: Attempt Invalid Barcode ==="
try {
    $bodyInvalid = @{ barcode = "9999999999999"; device_id = "ESP32_TEAM6_001" } | ConvertTo-Json
    Invoke-RestMethod -Uri "http://localhost:8000/api/v1/encoding/station/prepare-garment" -Method Post -ContentType "application/json" -Body $bodyInvalid
    Write-Host "FAIL: Invalid barcode did not return error!" -ForegroundColor Red
} catch {
    Write-Host "PASS: Received expected 404 for non-existent barcode." -ForegroundColor Green
}

Write-Host "=== TEST 4: Attempt Tag Collision with Already Registered Tag (53 AB FB C8) ==="
$resCollide = @{
    command_id = $res1.command_id
    device_id = "ESP32_TEAM6_001"
    status = "SUCCESS"
    rfid_uid = "53 AB FB C8"
    product_code = $res1.item_id
    readback_verified = $true
} | ConvertTo-Json
$colResp = Invoke-RestMethod -Uri "http://localhost:8000/api/device/command-result" -Method Post -ContentType "application/json" -Body $resCollide
if ($colResp.status -eq "failed_recorded" -and $colResp.error.error_code -eq "TAG_ALREADY_REGISTERED") {
    Write-Host "PASS: Tag collision detected and blocked duplicate tag assignment!" -ForegroundColor Green
} else {
    Write-Host "Result: $($colResp | ConvertTo-Json)"
}

Write-Host "=== TEST 5: Successful Encode & Readback Verification on Item 1 with Fresh Tag ==="
$freshUid = "B2 C3 D4 E5"
$resSuccess = @{
    command_id = $res1.command_id
    device_id = "ESP32_TEAM6_001"
    status = "SUCCESS"
    rfid_uid = $freshUid
    product_code = $res1.item_id
    readback_verified = $true
} | ConvertTo-Json
$succResp = Invoke-RestMethod -Uri "http://localhost:8000/api/device/command-result" -Method Post -ContentType "application/json" -Body $resSuccess
if ($succResp.status -eq "recorded" -and $succResp.certificate.status -eq "success") {
    Write-Host "PASS: Physical encode recorded and certificate emitted!" -ForegroundColor Green
}

Write-Host "=== TEST 6: Simulated Write Failure on Item 2 ==="
$simFail = @{
    item_id = $res2.item_id
    simulate_failure = $true
    error_message = "RC522 Sector 1 Authentication Failed: Key A mismatch"
} | ConvertTo-Json
$failResp = Invoke-RestMethod -Uri "http://localhost:8000/api/v1/encoding/station/simulate-encode" -Method Post -ContentType "application/json" -Body $simFail
Write-Host "Simulate Fail Response Status: $($failResp.status)"
if ($failResp.status -eq "failed_recorded") {
    Write-Host "PASS: Failure properly tracked and recorded in database!" -ForegroundColor Green
}

Write-Host "=== TEST 7: Safe Retry on Item 2 without re-allocating new ID ==="
$retryBody = @{
    item_id = $res2.item_id
    device_id = "ESP32_TEAM6_001"
} | ConvertTo-Json
$retryResp = Invoke-RestMethod -Uri "http://localhost:8000/api/v1/encoding/station/retry-garment" -Method Post -ContentType "application/json" -Body $retryBody
if ($retryResp.item_id -eq $res2.item_id) {
    Write-Host "PASS: Retry retained exact same Item ID $($retryResp.item_id)!" -ForegroundColor Green
}

Write-Host "=== TEST 8: Verify Station History ==="
$history = Invoke-RestMethod -Uri "http://localhost:8000/api/v1/encoding/station/history?limit=5" -Method Get
Write-Host "History records count: $($history.Count)"
Write-Host "Top record: Item $($history[0].item_id) | SKU: $($history[0].sku) | Status: $($history[0].encoding_status)"
