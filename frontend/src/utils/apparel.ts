export function getApparelImage(sku?: string, name?: string, category?: string, color?: string): string {
  const s = (sku || "").toUpperCase();
  const n = (name || "").toLowerCase();
  const c = (category || "").toLowerCase();
  const clr = (color || "").toLowerCase();

  // 1. Exact style matching
  if (s.includes("OXF-BLU") || (n.includes("oxford") && (clr.includes("blue") || n.includes("blue")))) {
    return "/apparel/oxford-blue-shirt.jpg";
  }
  if (s.includes("OXF-WHT") || (n.includes("white") && (c.includes("shirt") || n.includes("shirt")))) {
    return "/apparel/white-shirt.jpg";
  }
  if (s.includes("LIN-OLV") || n.includes("linen") || (c.includes("shirt") && clr.includes("olive"))) {
    return "/apparel/linen-olive-shirt.jpg";
  }
  if (s.includes("CHK-RED") || n.includes("flannel") || n.includes("tartan") || clr.includes("crimson") || clr.includes("red")) {
    return "/apparel/tartan-red-shirt.jpg";
  }
  if (s.includes("POL-NVY") || n.includes("polo") || (c.includes("shirt") && clr.includes("navy"))) {
    return "/apparel/navy-polo-shirt.jpg";
  }
  if (s.startsWith("TSHIRT") || n.includes("t-shirt") || n.includes("tee")) {
    return "/apparel/grey-tshirt.jpg";
  }
  if (s.includes("DNM-IND") || n.includes("jean") || n.includes("denim")) {
    return "/apparel/indigo-jeans.jpg";
  }
  if (s.includes("CHN-KHK") || n.includes("chino") || clr.includes("khaki")) {
    return "/apparel/khaki-chinos.jpg";
  }
  if (s.includes("FRM-BLK") || (c.includes("pant") && (clr.includes("black") || n.includes("formal")))) {
    return "/apparel/black-formal-trousers.jpg";
  }
  if (s.includes("CRG-OLV") || n.includes("cargo") || (c.includes("pant") && clr.includes("olive"))) {
    return "/apparel/olive-cargo-pants.jpg";
  }
  if (s.includes("JOG-GRY") || n.includes("jogger") || n.includes("athletic") || clr.includes("grey")) {
    return "/apparel/grey-joggers.jpg";
  }
  if (s.startsWith("DRESS") || c.includes("dress") || n.includes("midi") || clr.includes("emerald")) {
    return "/apparel/emerald-dress.jpg";
  }
  if (s.startsWith("FORMAL") || n.includes("blazer") || n.includes("suit")) {
    return "/apparel/navy-blazer.jpg";
  }

  // 2. Generic category fallbacks
  if (c.includes("pant") || c.includes("trouser") || c.includes("bottom")) {
    return "/apparel/khaki-chinos.jpg";
  }
  if (c.includes("dress")) {
    return "/apparel/emerald-dress.jpg";
  }
  if (c.includes("formal") || c.includes("blazer") || c.includes("suit")) {
    return "/apparel/navy-blazer.jpg";
  }
  return "/apparel/oxford-blue-shirt.jpg";
}
