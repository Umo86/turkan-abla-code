/**
 * Reads an image file and returns a JPEG data URL no larger than `maxSide` px
 * a side. Browser only.
 *
 * Every picture the site stores inline (profile photos, business logos) goes
 * through this first, so a 6 MB camera photo becomes a ~30-80 KB JPEG and can
 * never bloat a row or a page again (one logo was 1.2 MB, sent twice in the
 * page HTML). Transparent PNG logos are put on white: JPEG has no alpha, and
 * the canvas would otherwise turn the transparent parts black.
 */
export function downscaleImage(file: File, maxSide = 512, quality = 0.85): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) { reject(new Error("canvas unavailable")); return; }
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("unreadable image")); };
    img.src = url;
  });
}
