// The hero phone: both screenshots (light and dark) must have at least twice the width the page shows them at, so they
// stay sharp on 2x screens. The page shows the phone screen at most 280 CSS px wide (landing-page.tsx `sizes`).
// (An <img>'s naturalWidth is NOT the file's width when the srcset uses `sizes`: the browser reports the width from
// `sizes`, 280 here, while it downloads the 640-wide file. This test reads the files themselves.)
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const DISPLAYED_CSS_PX = 280;
const dir = path.resolve(import.meta.dirname, "../../src/components/landing/img");

function pngSize(file: string) {
  const buf = readFileSync(path.join(dir, file));
  expect(buf.subarray(1, 4).toString("ascii")).toBe("PNG");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe("landing phone screenshots", () => {
  it.each(["inicio-celular.png", "inicio-celular-escuro.png"])("%s is at least 2x the displayed width", (file) => {
    expect(pngSize(file).width).toBeGreaterThanOrEqual(DISPLAYED_CSS_PX * 2);
  });

  it("both themes share one framing (same width and height)", () => {
    expect(pngSize("inicio-celular.png")).toEqual(pngSize("inicio-celular-escuro.png"));
  });
});
