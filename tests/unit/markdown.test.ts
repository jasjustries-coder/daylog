import { describe, expect, it } from "vitest";
import { escapeHtml, renderMarkdown, safeUrl } from "@/lib/markdown";

describe("renderMarkdown", () => {
  it("wraps paragraphs and keeps line breaks", () => {
    expect(renderMarkdown("one\ntwo\n\nthree")).toBe("<p>one<br>two</p><p>three</p>");
  });

  it("escapes raw HTML", () => {
    expect(renderMarkdown('<script>alert("x")</script>')).toBe(
      "<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>",
    );
    expect(renderMarkdown("<img src=x onerror=alert(1)>")).not.toContain("<img");
  });

  it("renders bold, italic and code", () => {
    expect(renderMarkdown("**bold** and *it* and _also_ and `a*b*c`")).toBe(
      "<p><strong>bold</strong> and <em>it</em> and <em>also</em> and <code>a*b*c</code></p>",
    );
  });

  it("leaves snake_case and lone asterisks alone", () => {
    expect(renderMarkdown("my_var_name 2 * 3 * 4")).toBe("<p>my_var_name 2 * 3 * 4</p>");
  });

  it("renders bullet and numbered lists", () => {
    expect(renderMarkdown("- a\n* b\n\n1. one\n2) two")).toBe(
      "<ul><li>a</li><li>b</li></ul><ol><li>one</li><li>two</li></ol>",
    );
    expect(renderMarkdown("intro\n- item\nafter")).toBe("<p>intro</p><ul><li>item</li></ul><p>after</p>");
  });

  it("renders safe links with rel=noopener", () => {
    expect(renderMarkdown("[site](https://example.com/_a_?x=1&y=2)")).toBe(
      '<p><a href="https://example.com/_a_?x=1&amp;y=2" target="_blank" rel="noopener noreferrer">site</a></p>',
    );
  });

  it("drops unsafe link targets but keeps the text", () => {
    expect(renderMarkdown("[click](javascript:void(0))")).not.toContain("<a");
    expect(renderMarkdown("[click](javascript:alert)")).toBe("<p>click</p>");
    expect(renderMarkdown("[x](/relative)")).toBe("<p>x</p>");
    expect(renderMarkdown('[x](https://a.com/"onmouseover=alert(1))')).not.toContain('"onmouseover');
  });

  it("returns an empty string for blank input", () => {
    expect(renderMarkdown("  \n\n ")).toBe("");
  });
});

describe("helpers", () => {
  it("escapes all HTML specials", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
  it("accepts only http(s) and mailto", () => {
    expect(safeUrl("https://a.com")).toBe("https://a.com");
    expect(safeUrl("mailto:me@a.com")).toBe("mailto:me@a.com");
    expect(safeUrl("data:text/html,x")).toBeNull();
    expect(safeUrl("ftp://a.com")).toBeNull();
  });
});
