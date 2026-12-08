import os
from PIL import Image

src_path = r"C:/Users/jvmli/.gemini/antigravity/brain/9ef8e63a-a0f6-4a0b-b3f6-7d61ec42f30a/.user_uploaded/media_1795454267152_d35a10c7.jpg"
out_dir = r"d:/ZORQIL/frontend/public"

orig = Image.open(src_path)
orig.convert("RGB").save(os.path.join(out_dir, "zorqil-logo-card.jpg"), quality=95)
orig.convert("RGB").save(os.path.join(out_dir, "zorqil-logo.jpg"), quality=95)

im = orig.convert("RGBA")
w, h = im.size
pixels = im.load()

# Background color estimation from corners
corner_samples = [
    pixels[x, y] for x in [10, w - 10] for y in [10, h - 10]
]
bg_r = sum(c[0] for c in corner_samples) / 4.0
bg_g = sum(c[1] for c in corner_samples) / 4.0
bg_b = sum(c[2] for c in corner_samples) / 4.0

print(f"Detected background: R={bg_r:.1f}, G={bg_g:.1f}, B={bg_b:.1f}")

# Create transparent image
transparent_img = Image.new("RGBA", (w, h))
trans_pixels = transparent_img.load()

non_bg_coords = []
emblem_coords = []

for y in range(h):
    for x in range(w):
        r, g, b, a = pixels[x, y]
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        
        # Check distance from neutral background
        color_dist = ((r - bg_r)**2 + (g - bg_g)**2 + (b - bg_b)**2) ** 0.5
        
        # In this logo:
        # Emblem has strong blues: r is lower, b is higher
        # Text "Zorqil" is deep navy: r < 40, g < 80, b < 140
        # "INVENTORY MANAGEMENT" is navy: r < 80, g < 100, b < 140
        # Background is nearly neutral whitish-gray (dist < 15 and lum > 230)
        
        if color_dist < 18 and lum > 225:
            # Fully transparent background
            trans_pixels[x, y] = (r, g, b, 0)
        elif color_dist < 32 and lum > 215:
            # Smooth antialiased boundary
            alpha = int(min(255, max(0, (color_dist - 18) / 14.0 * 255)))
            trans_pixels[x, y] = (r, g, b, alpha)
            non_bg_coords.append((x, y))
        else:
            trans_pixels[x, y] = (r, g, b, 255)
            non_bg_coords.append((x, y))
            # Emblem is primarily on the left half (x < w * 0.45)
            if x < w * 0.42:
                emblem_coords.append((x, y))

# Bounding box of full logo
min_x = min(c[0] for c in non_bg_coords)
max_x = max(c[0] for c in non_bg_coords)
min_y = min(c[1] for c in non_bg_coords)
max_y = max(c[1] for c in non_bg_coords)
print(f"Full logo bbox: ({min_x}, {min_y}) to ({max_x}, {max_y})")

padding = 16
crop_box = (
    max(0, min_x - padding),
    max(0, min_y - padding),
    min(w, max_x + padding),
    min(h, max_y + padding)
)
cropped_logo = transparent_img.crop(crop_box)
cropped_logo.save(os.path.join(out_dir, "zorqil-logo.png"), "PNG")
print("Saved zorqil-logo.png")

# Crop emblem mark (isometric Z)
if emblem_coords:
    e_min_x = min(c[0] for c in emblem_coords)
    e_max_x = max(c[0] for c in emblem_coords)
    e_min_y = min(c[1] for c in emblem_coords)
    e_max_y = max(c[1] for c in emblem_coords)
    print(f"Emblem bbox: ({e_min_x}, {e_min_y}) to ({e_max_x}, {e_max_y})")
    
    e_pad = 12
    e_box = (
        max(0, e_min_x - e_pad),
        max(0, e_min_y - e_pad),
        min(w, e_max_x + e_pad),
        min(h, e_max_y + e_pad)
    )
    cropped_emblem = transparent_img.crop(e_box)
    cropped_emblem.save(os.path.join(out_dir, "zorqil-mark.png"), "PNG")
    print("Saved zorqil-mark.png")

# Also generate a version with bright/white text for dark mode!
# Text is dark navy (r < 70, g < 100, b < 160)
dark_mode_logo = cropped_logo.copy()
dml_pixels = dark_mode_logo.load()
dw, dh = dark_mode_logo.size

for dy in range(dh):
    for dx in range(dw):
        r, g, b, a = dml_pixels[dx, dy]
        if a > 30 and dx > (e_max_x - crop_box[0] + 5):
            # This is in the text region ("Zorqil INVENTORY MANAGEMENT")
            # If it's dark navy, lighten it to crisp white/light-cyan
            if r < 80 and g < 110 and b < 160:
                # Keep lightness proportion but turn to bright slate-100 / white
                lightness = int(255 - (r + g + b) / 5)
                dml_pixels[dx, dy] = (240, 248, 255, a)

dark_mode_logo.save(os.path.join(out_dir, "zorqil-logo-dark.png"), "PNG")
print("Saved zorqil-logo-dark.png")
