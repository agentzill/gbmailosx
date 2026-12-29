import { describe, expect, it } from "vitest";
import { HTML_FRAME_SANDBOX, htmlIsVisible, mailHasRemoteImages, mailSrcDoc, sanitizeMailHtml } from "../src/html-mail";

const INLINE_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";

describe("html-mail", () => {
  it("keeps remote https images by default when showRemoteImages is true", () => {
    const html = '<p>Welcome!</p><img src="https://cdn.example.com/banner.jpg" alt="Header" width="600" height="200">';
    const out = sanitizeMailHtml(html, { showRemoteImages: true });
    expect(out).toContain('src="https://cdn.example.com/banner.jpg"');
    expect(out).toContain('referrerpolicy="no-referrer"');
    expect(mailHasRemoteImages(html)).toBe(true);
  });

  it("hides remote images when showRemoteImages is false while keeping inline raster data images", () => {
    const html = `<img src="${INLINE_PNG}" alt="Badge" width="24" height="24"><img src="https://cdn.example.com/hero.jpg" alt="Hero">`;
    const blocked = sanitizeMailHtml(html, { showRemoteImages: false });
    expect(blocked).toContain(`src="${INLINE_PNG}"`);
    expect(blocked).not.toContain("https://cdn.example.com/hero.jpg");
    expect(blocked).toContain('aria-label="Hero"');
  });

  it("resolves cid: inline images when a cidMap is provided", () => {
    const html = '<img src="cid:logo@example.com" alt="Logo">';
    const out = sanitizeMailHtml(html, { showRemoteImages: false, cidMap: { "logo@example.com": INLINE_PNG } });
    expect(out).toContain(`src="${INLINE_PNG}"`);
  });

  it("strips scripts, forms, iframes, event handlers, javascript URLs, and SVG data URIs", () => {
    const html = [
      '<script>alert(1)</script>',
      '<iframe src="https://evil.example"></iframe>',
      '<form action="https://evil.example"><input type="password"></form>',
      '<a href="javascript:alert(1)" onclick="steal()">Click</a>',
      '<img src="data:image/svg+xml;base64,PHN2Zy8+" onerror="alert(1)">',
      '<p>Safe text</p>',
    ].join("");
    const out = sanitizeMailHtml(html, { showRemoteImages: true });
    expect(out).not.toContain("script");
    expect(out).not.toContain("iframe");
    expect(out).not.toContain("form");
    expect(out).not.toContain("onclick");
    expect(out).not.toContain("onerror");
    expect(out).not.toContain("javascript:");
    expect(out).not.toContain("svg+xml");
    expect(out).toContain("<p>Safe text</p>");
  });

  it("strips 1x1 and beacon tracking pixels even when remote images are enabled", () => {
    const html = [
      '<img src="https://track.example.com/open.gif" width="1" height="1">',
      '<img src="https://track.example.com/pixel.png" width="10" height="10">',
      '<img src="https://cdn.example.com/photo.jpg" width="600" height="300" alt="Photo">',
    ].join("");
    const out = sanitizeMailHtml(html, { showRemoteImages: true });
    expect(out).not.toContain("open.gif");
    expect(out).not.toContain("pixel.png");
    expect(out).toContain("https://cdn.example.com/photo.jpg");
  });

  it("builds a sandboxed srcdoc with matching img-src CSP and no script execution", () => {
    expect(HTML_FRAME_SANDBOX).not.toContain("allow-scripts");
    expect(HTML_FRAME_SANDBOX).not.toContain("allow-forms");

    const shown = mailSrcDoc('<img src="https://cdn.example.com/a.jpg">', { showRemoteImages: true });
    expect(shown).toContain("default-src 'none'; img-src https: http: data:;");
    expect(shown).toContain("https://cdn.example.com/a.jpg");

    const hidden = mailSrcDoc('<img src="https://cdn.example.com/a.jpg">', { showRemoteImages: false });
    expect(hidden).toContain("default-src 'none'; img-src data:;");
    expect(hidden).not.toContain("https://cdn.example.com/a.jpg");
  });

  it("detects visible HTML including image-only messages", () => {
    expect(htmlIsVisible('<img src="https://cdn.example.com/flyer.png" alt="Flyer">')).toBe(true);
    expect(htmlIsVisible("<script>alert(1)</script>   ")).toBe(false);
  });
});
