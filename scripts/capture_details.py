import asyncio
import base64
import json
import os
import subprocess
import time
import urllib.request
import websockets

CHROME_PATH = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
PORT = 9226
USER_DATA_DIR = r"C:\Users\jvmli\AppData\Local\Temp\chrome_rt4"
ARTIFACT_DIR = r"C:\Users\jvmli\.gemini\antigravity\brain\59ef14a6-d063-4224-939b-29605895d38d"

async def main():
    req = urllib.request.Request(
        "http://127.0.0.1:8000/api/v1/auth/login",
        data=json.dumps({"username": "user", "password": "123456"}).encode(),
        headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req) as r:
        token = json.loads(r.read())["access_token"]

    proc = subprocess.Popen([
        CHROME_PATH,
        f"--remote-debugging-port={PORT}",
        "--headless=new",
        f"--user-data-dir={USER_DATA_DIR}",
        "--window-size=1440,900"
    ])
    time.sleep(2)

    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json/list") as r:
            target = json.loads(r.read())[0]

        async with websockets.connect(target["webSocketDebuggerUrl"]) as ws:
            mid = [1]
            async def cdp(method, params=None):
                m = mid[0]
                mid[0] += 1
                await ws.send(json.dumps({"id": m, "method": method, "params": params or {}}))
                while True:
                    res = json.loads(await ws.recv())
                    if res.get("id") == m:
                        return res

            async def eval_js(js):
                res = await cdp("Runtime.evaluate", {"expression": js, "returnByValue": True})
                return res.get("result", {}).get("result", {}).get("value")

            async def snap(name):
                res = await cdp("Page.captureScreenshot", {"format": "png"})
                with open(os.path.join(ARTIFACT_DIR, name), "wb") as f:
                    f.write(base64.b64decode(res["result"]["data"]))
                print(f"Captured {name}")

            await cdp("Page.navigate", {"url": "http://127.0.0.1:5173"})
            await asyncio.sleep(2)
            await eval_js(f"localStorage.setItem('inventra_access_token', '{token}');")
            await cdp("Page.reload")
            await asyncio.sleep(2)
            await eval_js("Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Enter Console'))?.click();")
            await asyncio.sleep(2)
            await eval_js("Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Report Generation'))?.click();")
            await asyncio.sleep(2.5)

            # Click Statutory Stock & RFID Audit
            res = await eval_js("""
                (() => {
                    const btns = Array.from(document.querySelectorAll('button'));
                    const b = btns.find(x => x.textContent && x.textContent.includes('Stock & RFID Audit'));
                    if (b) {
                        b.click();
                        return 'clicked stock audit';
                    }
                    return 'not found';
                })()
            """)
            print("Stock audit click:", res)
            await asyncio.sleep(2)
            await snap("reports_stock_audit_view.png")

            # Click Print / A4 View
            p_res = await eval_js("""
                (() => {
                    const btns = Array.from(document.querySelectorAll('button'));
                    const b = btns.find(x => x.textContent && x.textContent.includes('Print / A4 View'));
                    if (b) {
                        b.click();
                        return 'clicked print';
                    }
                    return 'not found';
                })()
            """)
            print("Print click:", p_res)
            await asyncio.sleep(2)
            await snap("reports_print_modal_view.png")

    finally:
        proc.terminate()
        proc.wait()

if __name__ == "__main__":
    asyncio.run(main())
