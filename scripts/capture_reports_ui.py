import asyncio
import base64
import json
import os
import subprocess
import time
import urllib.request
import websockets

CHROME_PATH = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
PORT = 9224
USER_DATA_DIR = r"C:\Users\jvmli\AppData\Local\Temp\chrome_reports_test2"
ARTIFACT_DIR = r"C:\Users\jvmli\.gemini\antigravity\brain\59ef14a6-d063-4224-939b-29605895d38d"

async def send_cdp(ws, method, params=None, msg_id=[1]):
    mid = msg_id[0]
    msg_id[0] += 1
    req = {"id": mid, "method": method, "params": params or {}}
    await ws.send(json.dumps(req))
    while True:
        resp = json.loads(await ws.recv())
        if resp.get("id") == mid:
            return resp

async def eval_js(ws, expr):
    res = await send_cdp(ws, "Runtime.evaluate", {"expression": expr, "returnByValue": True})
    return res.get("result", {}).get("result", {}).get("value")

async def capture(ws, filepath):
    res = await send_cdp(ws, "Page.captureScreenshot", {"format": "png"})
    b64 = res["result"]["data"]
    with open(filepath, "wb") as f:
        f.write(base64.b64decode(b64))
    print(f"Saved screenshot: {filepath}")

async def main():
    # 1. Get access token
    req = urllib.request.Request(
        "http://127.0.0.1:8000/api/v1/auth/login",
        data=json.dumps({"username": "user", "password": "123456"}).encode(),
        headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req) as resp:
        token = json.loads(resp.read().decode())["access_token"]
    print("Obtained auth token.")

    # 2. Launch Chrome
    os.makedirs(USER_DATA_DIR, exist_ok=True)
    proc = subprocess.Popen([
        CHROME_PATH,
        f"--remote-debugging-port={PORT}",
        "--headless=new",
        f"--user-data-dir={USER_DATA_DIR}",
        "--window-size=1440,900",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check"
    ])
    time.sleep(2)

    try:
        req_new = urllib.request.Request(f"http://127.0.0.1:{PORT}/json/new?http://127.0.0.1:5173", method="PUT")
        try:
            with urllib.request.urlopen(req_new) as r:
                target = json.loads(r.read().decode())
        except Exception:
            with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json/list") as r:
                targets = json.loads(r.read().decode())
                target = targets[0]
        ws_url = target["webSocketDebuggerUrl"]

        async with websockets.connect(ws_url) as ws:
            await send_cdp(ws, "Page.enable")
            await send_cdp(ws, "Runtime.enable")
            await asyncio.sleep(1)

            # Set localStorage token and reload
            await eval_js(ws, f"localStorage.setItem('inventra_access_token', '{token}');")
            await send_cdp(ws, "Page.reload")
            await asyncio.sleep(2.5)

            # Check if splash is present, click "Enter Console"
            await eval_js(ws, """
                const enterBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Enter Console'));
                if (enterBtn) enterBtn.click();
            """)
            await asyncio.sleep(2)

            # Wait and click "Report Generation" in sidebar
            click_res = await eval_js(ws, """
                (async () => {
                    for (let i = 0; i < 20; i++) {
                        const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Report Generation'));
                        if (btn) {
                            btn.click();
                            return 'clicked Report Generation successfully';
                        }
                        await new Promise(r => setTimeout(r, 250));
                    }
                    return 'timed out finding Report Generation button';
                })()
            """)
            print("Report nav click result:", click_res)
            await asyncio.sleep(2.5)

            # 1. Capture GST Sales Register View
            await capture(ws, os.path.join(ARTIFACT_DIR, "reports_gst_sales_view.png"))

            # 2. Switch to HSN Summary Tab
            await eval_js(ws, """
                const buttons = Array.from(document.querySelectorAll('button'));
                const btn = buttons.find(b => b.textContent && b.textContent.includes('Table 12 HSN Summary'));
                if (btn) btn.click();
            """)
            await asyncio.sleep(2)
            await capture(ws, os.path.join(ARTIFACT_DIR, "reports_hsn_summary_view.png"))

            # 3. Switch to Stock & RFID Audit Tab
            await eval_js(ws, """
                const buttons = Array.from(document.querySelectorAll('button'));
                const btn = buttons.find(b => b.textContent && b.textContent.includes('Stock & RFID Audit'));
                if (btn) btn.click();
            """)
            await asyncio.sleep(2)
            await capture(ws, os.path.join(ARTIFACT_DIR, "reports_stock_audit_view.png"))

            # 4. Open Print / A4 Inspection Modal
            await eval_js(ws, """
                const buttons = Array.from(document.querySelectorAll('button'));
                const btn = buttons.find(b => b.textContent && b.textContent.includes('Print / A4 View'));
                if (btn) btn.click();
            """)
            await asyncio.sleep(2)
            await capture(ws, os.path.join(ARTIFACT_DIR, "reports_print_modal_view.png"))

    finally:
        proc.terminate()
        try:
            proc.wait(timeout=2)
        except Exception:
            proc.kill()

if __name__ == "__main__":
    asyncio.run(main())
