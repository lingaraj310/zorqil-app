import asyncio
import base64
import json
import os
import subprocess
import time
import urllib.request
import websockets

CHROME_PATH = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
PORT = 9222
USER_DATA_DIR = r"C:\Users\jvmli\AppData\Local\Temp\chrome_pos_test"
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
        # 3. Create or find target
        req_new = urllib.request.Request(f"http://127.0.0.1:{PORT}/json/new?http://127.0.0.1:5173/pos", method="PUT")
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
            await asyncio.sleep(3)

            # Wait and click Point of Sales in sidebar
            click_res = await eval_js(ws, """
                (async () => {
                    for (let i = 0; i < 20; i++) {
                        const btn = document.querySelector('button[title="Point of Sales (POS)"]') ||
                                    Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Point of Sales'));
                        if (btn) {
                            btn.click();
                            return 'clicked POS successfully';
                        }
                        await new Promise(r => setTimeout(r, 250));
                    }
                    return 'timed out finding POS button';
                })()
            """)
            print("POS click result:", click_res)
            await asyncio.sleep(3)

            # Screenshot 1: POS register page with User 1 quick buyers & inspect purchases button
            out1 = os.path.join(ARTIFACT_DIR, "pos_register_screen.png")
            await capture(ws, out1)

            # Click "Tray Drop (3 RFID)" to populate cart
            await eval_js(ws, """
                const dropBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Tray Drop'));
                if (dropBtn) dropBtn.click();
            """)
            await asyncio.sleep(1.5)

            # Screenshot: Cart with items
            out_cart = os.path.join(ARTIFACT_DIR, "pos_active_cart_dock.png")
            await capture(ws, out_cart)

            # Click on "History" next to User 1
            await eval_js(ws, """
                const histBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'History');
                if (histBtn) histBtn.click();
            """)
            await asyncio.sleep(1.5)

            # Screenshot: Customer Purchase Dialog for User 1
            out2 = os.path.join(ARTIFACT_DIR, "pos_user1_purchases_modal.png")
            await capture(ws, out2)

    finally:
        proc.terminate()
        proc.wait()

if __name__ == "__main__":
    asyncio.run(main())
