import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { metadata } from "@/app/layout";

const publicFile = (src: string) => fileURLToPath(new URL(`../public${src}`, import.meta.url));

// Width/height from the PNG header (signature, then the IHDR chunk).
function pngSize(path: string) {
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(bytes.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

describe("web app manifest", () => {
  const m = manifest();

  it("is installable as a standalone app", () => {
    expect(m).toMatchObject({ id: "/", start_url: "/", scope: "/", display: "standalone", name: "Nakama", short_name: "Nakama" });
    expect(JSON.parse(JSON.stringify(m))).toEqual(m);
  });

  it("has 192 and 512 icons for both purposes", () => {
    const icons = (m.icons ?? []).map((icon) => `${icon.purpose} ${icon.sizes}`).sort();
    expect(icons).toEqual(["any 192x192", "any 512x512", "maskable 192x192", "maskable 512x512"]);
  });

  it.each(manifest().icons ?? [])("$src exists at $sizes", ({ src, sizes, type }) => {
    expect(type).toBe("image/png");
    expect(existsSync(publicFile(src))).toBe(true);
    expect(pngSize(publicFile(src))).toBe(sizes);
  });
});

describe("Apple web app metadata", () => {
  it("marks Nakama as a Home Screen web app", () => {
    expect(metadata.appleWebApp).toEqual({ capable: true, title: "Nakama", statusBarStyle: "default" });
    expect(metadata.other).toMatchObject({ "apple-mobile-web-app-capable": "yes" });
  });
});
