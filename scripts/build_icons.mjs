// Renders every Haoly icon from src/assets/haoly-logo.svg, the social preview from src/assets/haoly-og.svg,
// and the background of the Mac app's disk image from src/assets/haoly-disk-image.svg.
// App icons stay square and opaque, since each platform cuts its own corners; the mark and favicons
// are shown as they are, so they get rounded corners here.
import { Buffer } from "node:buffer";
import fs from "node:fs/promises";
import sharp from "sharp";

const logoPath = new URL("../src/assets/haoly-logo.svg", import.meta.url);
const ogPath = new URL("../src/assets/haoly-og.svg", import.meta.url);
const diskImagePath = new URL("../src/assets/haoly-disk-image.svg", import.meta.url);
const publicDir = new URL("../public/", import.meta.url);
const logo = await fs.readFile(logoPath);

// Render once, large, and scale down: small sizes stay sharper than rasterizing the SVG at 16 px.
const master = await sharp(logo, { density: 288 }).resize(1024, 1024).png().toBuffer();

const corners = Buffer.from('<svg width="1024" height="1024"><rect width="1024" height="1024" rx="230"/></svg>');
const rounded = await sharp(master).composite([{ input: corners, blend: "dest-in" }]).png().toBuffer();

function render(size, { opaque }) {
  const image = sharp(opaque ? master : rounded).resize(size, size, { kernel: "lanczos3" });
  return (opaque ? image.removeAlpha() : image)
    .png({ compressionLevel: 9, palette: opaque, quality: 92, effort: 10 })
    .toBuffer();
}

const outputs = {
  "icon-512.png": await render(512, { opaque: true }),
  "icon-192.png": await render(192, { opaque: true }),
  "apple-touch-icon.png": await render(180, { opaque: true }),
  "haoly-mark.png": await render(96, { opaque: false }),
  "favicon-32.png": await render(32, { opaque: false }),
};

// A .ico is a small directory of embedded PNGs; browsers pick the closest size.
async function ico(sizes) {
  const images = await Promise.all(sizes.map((size) => render(size, { opaque: false })));
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach((image, index) => {
    const entry = 6 + index * 16;
    header.writeUInt8(sizes[index] % 256, entry);
    header.writeUInt8(sizes[index] % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(image.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += image.length;
  });
  return Buffer.concat([header, ...images]);
}
outputs["favicon.ico"] = await ico([16, 32, 48]);

// JPEG, since lossless PNG spends a quarter megabyte on the grain. Full chroma (4:4:4)
// keeps a dark fringe off the gold Hanzi on magenta.
outputs["og.jpg"] = await sharp(ogPath.pathname, { density: 72 })
  .flatten({ background: "#c2185b" })
  .jpeg({ quality: 85, mozjpeg: true, chromaSubsampling: "4:4:4" })
  .toBuffer();

// macOS cuts no corners: the icon brings its own shape, on Apple's grid of 824 points in 1024.
const macShape = Buffer.from('<svg width="824" height="824"><rect width="824" height="824" rx="186"/></svg>');
const macIcon = await sharp(master).resize(824, 824).composite([{ input: macShape, blend: "dest-in" }]).png().toBuffer();
outputs["../mac/Icon.png"] = await sharp(macIcon)
  .extend({ top: 100, bottom: 100, left: 100, right: 100, background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png({ compressionLevel: 9 })
  .toBuffer();

// Finder shows an image at its size in points, so Retina screens need a second one.
for (const [suffix, density] of [["", 72], ["@2x", 144]]) {
  outputs[`../mac/DiskImage/background${suffix}.png`] = await sharp(diskImagePath.pathname, { density })
    .removeAlpha()
    .withMetadata({ density })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

for (const [name, data] of Object.entries(outputs)) {
  await fs.writeFile(new URL(name, publicDir), data);
  console.log(`${name}: ${data.length} bytes`);
}
