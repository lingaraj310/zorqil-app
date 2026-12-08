import os
from PIL import Image

src_path = r"C:/Users/jvmli/.gemini/antigravity/brain/9ef8e63a-a0f6-4a0b-b3f6-7d61ec42f30a/.user_uploaded/media_1795454267152_d35a10c7.jpg"
out_dir = r"d:/ZORQIL/frontend/public"

orig = Image.open(src_path).convert("RGB")
w, h = orig.size

# 1. Clean crop of full logo from original (untouched pixels, 100% fidelity)
# The logo content is approximately:
# x: from ~60 to ~960 (width ~900)
# y: from ~320 to ~720 (height ~400)
crop_box = (50, 310, 970, 720)
full_crop = orig.crop(crop_box)
full_crop.save(os.path.join(out_dir, "zorqil-full-card.png"), "PNG")
print("Saved zorqil-full-card.png with dimensions:", full_crop.size)

# 2. Also create a version with a subtle white pill/card background with soft shadow
# so it can be embedded directly onto any background (dark or light) with 100% clarity
card_w, card_h = full_crop.size[0] + 60, full_crop.size[1] + 40
card_img = Image.new("RGBA", (card_w, card_h), (255, 255, 255, 255))
# Paste full crop in center
card_img.paste(full_crop, (30, 20))
card_img.save(os.path.join(out_dir, "zorqil-logo-card.png"), "PNG")
print("Saved zorqil-logo-card.png")

# 3. Create a high-contrast dark-mode transparent version
# where the emblem is 100% intact, and the navy text is illuminated to bright crisp white/ice-cyan
# so it is completely clear on dark backgrounds!
clean_logo = Image.open(os.path.join(out_dir, "zorqil-logo-clean.png")).convert("RGBA")
cw, ch = clean_logo.size
cpixels = clean_logo.load()

bright_logo = clean_logo.copy()
bp = bright_logo.load()

for y in range(ch):
    for x in range(cw):
        r, g, b, a = bp[x, y]
        if a > 20:
            # Check if this pixel is part of the text (on the right half, x > cw * 0.38)
            if x > cw * 0.38:
                # Text is navy blue: r is low (< 90), g is low (< 120), b is medium (< 170)
                if r < 90 and g < 130 and b < 180:
                    # Transform to brilliant white / ice-blue for maximum readability on dark backgrounds
                    bp[x, y] = (255, 255, 255, 255)
            # Emblem is on the left half (x <= cw * 0.38)
            # Keep emblem vibrant and ensure light blues have full alpha
            else:
                if a < 255 and a > 30:
                    # Restore full opacity to emblem edges so no part of the emblem is faded or washed out
                    bp[x, y] = (r, g, b, 255)

bright_logo.save(os.path.join(out_dir, "zorqil-logo-bright.png"), "PNG")
print("Saved zorqil-logo-bright.png with dimensions:", bright_logo.size)

# 4. Also crop just the emblem mark with full 100% opacity and no washed-out edges
emblem_crop_box = (50, 310, 440, 720)
emblem_orig = orig.crop(emblem_crop_box)
# Create a transparent version of emblem only using flood fill
emblem_rgba = emblem_orig.convert("RGBA")
ew, eh = emblem_rgba.size
epixels = emblem_rgba.load()

from collections import deque
visited = [[False]*eh for _ in range(ew)]
q = deque()
for x in range(ew):
    for y in [0, eh-1]:
        r, g, b, a = epixels[x, y]
        if r > 215 and g > 215 and b > 215:
            q.append((x, y))
            visited[x][y] = True
for y in range(eh):
    for x in [0, ew-1]:
        if not visited[x][y]:
            r, g, b, a = epixels[x, y]
            if r > 215 and g > 215 and b > 215:
                q.append((x, y))
                visited[x][y] = True

while q:
    cx, cy = q.popleft()
    epixels[cx, cy] = (0, 0, 0, 0)
    for nx, ny in [(cx+1, cy), (cx-1, cy), (cx, cy+1), (cx, cy-1)]:
        if 0 <= nx < ew and 0 <= ny < eh and not visited[nx][ny]:
            r, g, b, a = epixels[nx, ny]
            if r > 220 and g > 220 and b > 215 and abs(r-g) < 16 and abs(r-b) < 16:
                visited[nx][ny] = True
                q.append((nx, ny))

emblem_rgba.save(os.path.join(out_dir, "zorqil-mark-hd.png"), "PNG")
print("Saved zorqil-mark-hd.png")
