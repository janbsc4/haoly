import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function publicFile(name: string): Buffer {
  return readFileSync(resolve(process.cwd(), "public", name));
}

function pngSize(name: string): [number, number] {
  const image = publicFile(name);
  expect(image.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return [image.readUInt32BE(16), image.readUInt32BE(20)];
}

// Reads the frame header, which follows any APP and table segments.
function jpegSize(name: string): [number, number] {
  const image = publicFile(name);
  expect(image.subarray(0, 2).toString("hex")).toBe("ffd8");
  for (let offset = 2; offset < image.length; offset += 2 + image.readUInt16BE(offset + 2)) {
    const marker = image[offset + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [image.readUInt16BE(offset + 7), image.readUInt16BE(offset + 5)];
    }
  }
  throw new Error(`${name} has no JPEG frame header.`);
}

function pngColorType(name: string): number {
  const image = publicFile(name);
  expect(image.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return image[25];
}

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function icoSizes(name: string): number[] {
  const icon = publicFile(name);
  const count = icon.readUInt16LE(4);
  return Array.from({ length: count }, (_, index) => {
    const width = icon[6 + index * 16];
    return width === 0 ? 256 : width;
  });
}

describe("Haoly identity assets", () => {
  const logo = readFileSync(resolve(process.cwd(), "src/assets/haoly-logo.svg"), "utf8");

  it("keeps the logo's envelope visible on a white page", () => {
    const envelope = logo.match(/<rect id="envelope"[^>]*fill="(#[0-9a-f]{6})"/i)?.[1];
    expect(envelope, "the logo needs a rect with id envelope and a solid hex fill").toBeDefined();
    // WCAG 1.4.11: a shape's edge needs 3:1 against what surrounds it.
    expect((1 + 0.05) / (relativeLuminance(envelope!) + 0.05)).toBeGreaterThanOrEqual(3);
  });

  it("keeps the logo's seal inside the circle that maskable icons may be cropped to", () => {
    const seal = logo.match(/<circle id="seal" cx="(\d+)" cy="(\d+)" r="(\d+)"/);
    expect(seal, "the logo needs a circle with id seal").not.toBeNull();
    const [cx, cy, r] = seal!.slice(1).map(Number);
    // The safe zone is a centered circle 80% as wide as the 512-unit icon.
    expect(Math.hypot(cx - 256, cy - 256) + r).toBeLessThanOrEqual(0.4 * 512);
  });

  it("draws the logo and social preview without system fonts, so any machine renders them alike", () => {
    const preview = readFileSync(resolve(process.cwd(), "src/assets/haoly-og.svg"), "utf8");
    expect(logo).not.toContain("<text");
    expect(preview).not.toContain("<text");
  });

  it("provides the expected raster sizes and multi-resolution favicon", () => {
    expect(pngSize("apple-touch-icon.png")).toEqual([180, 180]);
    expect(pngSize("icon-192.png")).toEqual([192, 192]);
    expect(pngSize("icon-512.png")).toEqual([512, 512]);
    expect(pngSize("haoly-mark.png")).toEqual([96, 96]);
    expect(pngSize("favicon-32.png")).toEqual([32, 32]);
    expect(jpegSize("og.jpg")).toEqual([1200, 630]);
    expect(icoSizes("favicon.ico")).toEqual([16, 32, 48]);
  });

  it.each([
    ["apple-touch-icon.png", 20 * 1024],
    ["icon-192.png", 24 * 1024],
    ["icon-512.png", 120 * 1024],
    // Link previews are fetched on slow connections; some apps drop images near 300 KB.
    ["og.jpg", 100 * 1024],
  ] as const)("keeps %s at or below %i bytes", (name, maximumBytes) => {
    expect(publicFile(name).byteLength).toBeLessThanOrEqual(maximumBytes);
  });

  it("uses an alpha-capable PNG favicon", () => {
    expect(pngColorType("favicon-32.png")).toBe(6);
    expect(pngColorType("haoly-mark.png")).toBe(6);
  });

  it("uses base-path-safe relative URLs in the web manifest", () => {
    const manifest = JSON.parse(publicFile("site.webmanifest").toString("utf8"));
    expect(manifest.name).toBe("Haoly");
    expect(manifest.start_url).toBe("./study/");
    expect(manifest.scope).toBe("./");
    expect(manifest.background_color).toBe("#ffffff");
    expect(manifest.theme_color).toBe("#ffffff");
    expect(manifest.icons.map((icon: { src: string }) => icon.src)).toEqual([
      "icon-192.png",
      "icon-512.png",
    ]);
  });

  it("identifies the installed app by the site root, independent of the launch URL", () => {
    const manifest = JSON.parse(publicFile("site.webmanifest").toString("utf8")) as { id: string };
    const siteRoot = new URL("./", "https://haoly.app/site.webmanifest");
    // Unlike start_url, a relative manifest id resolves against the origin.
    expect(new URL(manifest.id, siteRoot.origin).href).toBe(siteRoot.href);
  });
});
