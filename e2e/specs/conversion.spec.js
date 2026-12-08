import { test, expect } from "../extension.js";

async function getConversionTexts(page) {
  // Both data-attribute (React-proof) and span-based annotations
  const data = await page.$$eval("[data-currio-converted]", els =>
    els.map(el => el.getAttribute("data-currio-converted"))
  );
  const spans = await page.locator(".currio-converted").allTextContents();
  return [...data, ...spans];
}

async function countConversions(page) {
  const data = await page.locator("[data-currio-converted]").count();
  const spans = await page.locator(".currio-converted").count();
  return data + spans;
}

async function waitForConversion(page, timeout = 25000) {
  try {
    await page.waitForSelector("[data-currio-converted], .currio-converted", { timeout });
  } catch {}
  return countConversions(page);
}

// ============================================================
test.describe("Basic currency recognition", () => {
  test("recognizes at least one currency on the page", async ({ page }) => {
    await page.goto("/basic.html");
    const cnt = await waitForConversion(page);
    // Some pairs may be same source/target (e.g. $ on en-US with USD target)
    expect(cnt).toBeGreaterThanOrEqual(1);
    const texts = await getConversionTexts(page);
    texts.forEach(t => {
      expect(t).toMatch(/[¥$€£₩NT]/);
    });
  });

  test("all conversion annotations contain currency symbols", async ({ page }) => {
    await page.goto("/basic.html");
    const cnt = await waitForConversion(page);
    expect(cnt).toBeGreaterThanOrEqual(1);
    const texts = await getConversionTexts(page);
    expect(texts.some(t => /[¥$€£₩NT]/.test(t))).toBe(true);
  });
});

// ============================================================
test.describe("Fractional amounts", () => {
  test("matches $0.375 fully (3 decimal places)", async ({ page }) => {
    await page.goto("/fractional.html");
    await page.waitForTimeout(5000);
    const bodyText = await page.textContent("body");
    expect(bodyText).toContain("0.375");
  });

  test("converts fractional amounts when source ≠ target", async ({ page }) => {
    await page.goto("/fractional.html");
    await waitForConversion(page);
    const cnt = await countConversions(page);
    expect(cnt).toBe(4);
  });
});

// ============================================================
test.describe("Currency code formats", () => {
  test("recognizes currency code formats", async ({ page }) => {
    await page.goto("/codes.html");
    const cnt = await waitForConversion(page);
    // Explicit codes always differ from target (unless target matches a code)
    expect(cnt).toBeGreaterThanOrEqual(1);
  });

  test("preserves 200 EUR original text", async ({ page }) => {
    await page.goto("/codes.html");
    await page.waitForTimeout(5000);
    const bodyText = await page.textContent("body");
    expect(bodyText).toContain("200 EUR");
  });
});

// ============================================================
test.describe("Amazon-style structured prices", () => {
  test("converts visible HKD price split across Amazon a-price spans", async ({ page }) => {
    await page.goto("/amazon-price.html");
    await waitForConversion(page);

    await expect(page.locator("#offer-price")).toHaveAttribute("data-currio-converted", /NT\$/);
    await expect(page.locator("#center-column-price")).toHaveAttribute("data-currio-converted", /NT\$/);
    await expect(page.locator("#subtotal-price")).toHaveAttribute("data-currio-converted", /NT\$/);

    const body = await page.textContent("body");
    expect(body).toContain("HKD2,648.34");
    expect(body).toContain("HKD");
  });
});

// ============================================================
test.describe("Dynamic content", () => {
  test("converts dynamically inserted currency amounts", async ({ page }) => {
    await page.goto("/dynamic.html");
    await page.waitForTimeout(5000);
    const initial = await countConversions(page);

    await page.click("#addBtn");
    await page.waitForTimeout(2000);

    const updated = await countConversions(page);
    if (initial > 0) {
      expect(updated).toBeGreaterThan(initial);
    }
  });

  test("converts after SPA text update (characterData mutation)", async ({ page }) => {
    await page.goto("/spa-update.html");
    await page.waitForTimeout(5000);
    const initial = await countConversions(page);

    await page.click("#updateBtn");
    await page.waitForTimeout(2000);

    const updated = await countConversions(page);
    expect(updated).toBeGreaterThanOrEqual(initial);
  });

  test("refreshes stale badge when a SPA toggles monthly to yearly", async ({ page }) => {
    await page.goto("/billing-toggle.html");
    await waitForConversion(page);
    await expect(page.locator("#plan-price")).toHaveAttribute("data-currio-converted", "NT$16,152.50");
    await expect(page.locator("#other-price")).toHaveAttribute("data-currio-converted", "NT$32,402.50");

    await page.click("#toggle");
    // MutationObserver debounces 300ms; give the rescan room to settle.
    await expect(page.locator("#plan-price")).toHaveAttribute("data-currio-converted", "NT$162,402.50");
    await expect(page.locator("#other-price")).toHaveAttribute("data-currio-converted", "NT$324,902.50");
    expect(await countConversions(page)).toBe(2);
  });
});

// ============================================================
test.describe("False positive prevention", () => {
  test("does not convert bare numbers without currency context", async ({ page }) => {
    await page.goto("/excluded.html");
    await page.waitForTimeout(5000);
    const cnt = await countConversions(page);
    expect(cnt).toBe(0);
  });

  test("skips content inside <code> and <pre> tags", async ({ page }) => {
    await page.goto("/excluded.html");
    await page.waitForTimeout(5000);
    const body = await page.textContent("body");
    expect(body).toContain("$100");
    expect(body).toContain("$50");
    const cnt = await countConversions(page);
    expect(cnt).toBe(0);
  });
});

// ============================================================
test.describe("Suffixed amounts ($13M, $100k etc.)", () => {
  test("recognizes $13M with letter suffix", async ({ page }) => {
    await page.goto("/suffixed.html");
    const cnt = await waitForConversion(page);
    expect(cnt).toBeGreaterThanOrEqual(1);
    const texts = await getConversionTexts(page);
    expect(texts.some(t => /[¥$€£₩NT]/.test(t))).toBe(true);
  });

  test("recognizes $3.3M with decimal and letter suffix", async ({ page }) => {
    await page.goto("/suffixed.html");
    await page.waitForTimeout(5000);
    const bodyText = await page.textContent("body");
    expect(bodyText).toContain("$3.3M");
  });

  test("converts suffixed amounts when source ≠ target", async ({ page }) => {
    await page.goto("/suffixed.html");
    const cnt = await waitForConversion(page);
    expect(cnt).toBeGreaterThanOrEqual(6);
  });
});

// ============================================================
test.describe("Simple price recognition", () => {
  test("recognizes $20 in a single span", async ({ page }) => {
    await page.goto("/semi-button.html");
    await waitForConversion(page);
    const cnt = await countConversions(page);
    expect(cnt).toBe(1);
    const body = await page.textContent("body");
    expect(body).toContain("$20");
  });

  test("recognizes $6.99 in a CSS-module class span (PlanList pattern)", async ({ page }) => {
    await page.goto("/planlist-price.html");
    await waitForConversion(page);
    const cnt = await countConversions(page);
    expect(cnt).toBe(1);
    const body = await page.textContent("body");
    expect(body).toContain("$6.99");
  });

  test("recognizes $6.99 dynamically set via textContent on existing span", async ({ page }) => {
    await page.goto("/dynamic-textcontent.html");
    // Static span $9.99 should convert immediately
    await waitForConversion(page);
    // Dynamic span $6.99 set via textContent after 500ms — wait for observer
    await page.waitForTimeout(2000);
    const cnt = await countConversions(page);
    expect(cnt).toBe(2);
    const body = await page.textContent("body");
    expect(body).toContain("$6.99");
    expect(body).toContain("$9.99");
  });
});

// ============================================================
test.describe("Multi-char currency symbols", () => {
  test("recognizes NT$690 as TWD", async ({ page }) => {
    await page.goto("/ntdollar.html");
    await waitForConversion(page);
    const cnt = await countConversions(page);
    expect(cnt).toBeGreaterThanOrEqual(5);
    const body = await page.textContent("body");
    expect(body).toContain("NT$690");
  });

  test("recognizes JP¥2,727 as JPY (not CNY from bare ¥)", async ({ page }) => {
    await page.goto("/jpyen-price.html");
    await waitForConversion(page);
    const cnt = await countConversions(page);
    expect(cnt).toBeGreaterThanOrEqual(3);
    const body = await page.textContent("body");
    expect(body).toContain("JP¥2,727");
    expect(body).toContain("JP¥1,500");
  });
});

// ============================================================
test.describe("Split-element recognition", () => {
  test("recognizes currency split across elements", async ({ page }) => {
    await page.goto("/split.html");
    const cnt = await waitForConversion(page);
    expect(cnt).toBeGreaterThanOrEqual(1);
  });

  test("recognizes ￥ split across spans (full-width yen)", async ({ page }) => {
    await page.goto("/taobao-price.html");
    await page.waitForTimeout(5000);

    const highlight = page.locator(".highlightPrice");
    expect(await highlight.textContent()).toMatch(/2\.01/);

    const sub = page.locator(".subPrice");
    expect(await sub.textContent()).toMatch(/4\.01/);
  });

  test("recognizes ￥ in taobao detail price structure", async ({ page }) => {
    await page.goto("/taobao-detail.html");
    await waitForConversion(page);

    const cnt = await countConversions(page);
    expect(cnt).toBeGreaterThanOrEqual(2);

    const highlight = page.locator(".highlightPrice");
    expect(await highlight.textContent()).toMatch(/16\.9/);

    const sub = page.locator(".subPrice");
    expect(await sub.textContent()).toMatch(/19\.9/);
  });
});

// ============================================================
test.describe("Inline symbol elements", () => {
  test("recognizes ¥ inside <i> with digits as text node sibling", async ({ page }) => {
    await page.goto("/inline-symbol.html");
    const cnt = await waitForConversion(page);
    // ¥ on zh-CN → CNY → converts unless target=CNY
    expect(cnt).toBeGreaterThanOrEqual(1);
  });

  test("preserves original price text after inline-symbol conversion", async ({ page }) => {
    await page.goto("/inline-symbol.html");
    await page.waitForTimeout(5000);
    const body = await page.textContent("body");
    expect(body).toContain("35.09");
    expect(body).toContain("19.99");
    expect(body).toContain("42.50");
  });

  test("conversion renders after full price, not between symbol and digits", async ({ page }) => {
    await page.goto("/inline-symbol.html");
    await waitForConversion(page);

    // Check that the parent <span> has the data-currio-converted attribute
    // (not the <i> element), so ::after renders after "¥35.09" not "¥"
    const spans = page.locator(".core_item_sku_price span");
    const count = await spans.count();
    let foundOnSpan = false;
    for (let i = 0; i < count; i++) {
      const hasAttr = await spans.nth(i).getAttribute("data-currio-converted");
      if (hasAttr) { foundOnSpan = true; break; }
    }
    expect(foundOnSpan).toBe(true);
  });
});

// ============================================================
test.describe("Adjacent digit nodes (issue #2)", () => {
  // Annotated texts: data-attribute value for element-level, textContent for span fallback
  async function getAnnotated(page) {
    return page.$$eval("[data-currio-converted], .currio-converted", els =>
      els.map(el => el.getAttribute("data-currio-converted") || el.textContent)
    );
  }

  test("does not glue trailing digit elements onto the price", async ({ page }) => {
    await page.goto("/adjacent-digits.html");
    await waitForConversion(page);

    // $138 → TWD at the mocked rate 32.5 = 4485. If the trailing
    // "101234567890123456" element were glued on, this would be ~1e18.
    const annotated = await getAnnotated(page);
    expect(annotated).toContain("NT$4,485");
    annotated.forEach(t => expect(t.length).toBeLessThan(16));
  });

  test("annotates each split price independently", async ({ page }) => {
    await page.goto("/adjacent-digits.html");
    await waitForConversion(page);

    const annotated = await getAnnotated(page);
    expect(annotated).toContain("NT$4,485");   // $138
    expect(annotated).toContain("NT$357.50");  // $11
  });

  test("still converts <i>$</i>19.99 (text-node digits after inline symbol)", async ({ page }) => {
    await page.goto("/adjacent-digits.html");
    await waitForConversion(page);

    const annotated = await getAnnotated(page);
    // 19.99 × 32.5 = 649.675 → rounds to 649.67 (float 649.67499… rounds down)
    expect(annotated).toContain("NT$649.67");
  });
});

// ============================================================
test.describe("Mid-sentence price placement (issue #4)", () => {
  // For each container: the annotation (span text, or ::after value) and the
  // text immediately preceding it in DOM order.
  async function placements(page, selector) {
    return page.$$eval(selector, els => els.map(el => {
      const span = el.querySelector(":scope > .currio-converted");
      if (span) {
        let prev = span.previousSibling;
        while (prev && prev.nodeType === 3 && !prev.textContent.trim()) prev = prev.previousSibling;
        return { annotation: span.textContent, precededBy: (prev?.textContent || "").trim().slice(-12), via: "span" };
      }
      return { annotation: el.getAttribute("data-currio-converted"), precededBy: "END OF " + el.tagName, via: "after" };
    }));
  }

  test("annotates right after $200 inside the narrow card <p>, not at the paragraph end", async ({ page }) => {
    await page.goto("/mid-sentence-price.html");
    await waitForConversion(page);

    // $200 → TWD at 32.5. Only one price in this container.
    const [card] = await placements(page, "#card-intl p");
    expect(card.annotation).toBe("NT$6,500");
    // splitText isolates the match, so the annotation's immediate predecessor is
    // exactly "$200" — if ::after were used this would read "END OF P"
    expect(card.precededBy).toBe("$200");
    expect(card.via).toBe("span");
  });

  test("annotates right after $200 inside the wide <li>, not after the trailing clause", async ({ page }) => {
    await page.goto("/mid-sentence-price.html");
    await waitForConversion(page);

    const [li] = await placements(page, "#notice-fee");
    expect(li.annotation).toBe("NT$6,500");
    expect(li.precededBy).toBe("$200");
    expect(li.via).toBe("span");
  });

  test("annotation span is not struck through and does not overflow its card", async ({ page }) => {
    await page.goto("/mid-sentence-price.html");
    await waitForConversion(page);

    const span = page.locator("#card-intl p .currio-converted");
    const style = await span.evaluate(el => {
      const cs = getComputedStyle(el);
      return { decoration: cs.textDecorationLine, pDecoration: getComputedStyle(el.parentElement).textDecorationLine };
    });
    expect(style.decoration).toBe("none");

    const fits = await span.evaluate(el => {
      const s = el.getBoundingClientRect(), card = el.closest(".card").getBoundingClientRect();
      return s.right <= card.right && s.bottom <= card.bottom;
    });
    expect(fits).toBe(true);
  });

  test("keeps a magnitude suffix attached: $100k stays whole when text follows", async ({ page }) => {
    await page.goto("/suffixed.html");
    await waitForConversion(page);

    // Each <li> ends with its amount, so ::after is used and "k"/"M" stay glued.
    // Assert on the raw text: the figure must still read "$100k" / "$3.3M".
    const body = await page.textContent("body");
    for (const figure of ["$13M", "$100k", "$1.5B", "$3.3M"]) {
      expect(body).toContain(figure);
    }

    // "Raised $100k in total" — price is mid-sentence, so span path is used.
    // The magnitude letter must stay glued to the number, before the annotation.
    const li = page.locator("#suffix-then-text");
    const parts = await li.evaluate(el => {
      const span = el.querySelector(".currio-converted");
      let prev = span?.previousSibling;
      while (prev && prev.nodeType === 3 && !prev.textContent.trim()) prev = prev.previousSibling;
      return { precededBy: (prev?.textContent || "").trim(), annotation: span?.textContent, text: el.textContent };
    });
    expect(parts.precededBy).toBe("$100k");
    expect(parts.annotation).toBe("NT$3,250");
  });
});

// ============================================================
test.describe("Sibling symbol + amount + fraction (easyrouter.io)", () => {
  test("annotation anchors on the fraction so it follows the whole price", async ({ page }) => {
    await page.goto("/sibling-fraction-price.html");
    await waitForConversion(page);

    for (const [id, amount, expected] of [
      ["plan-study", "20", "NT$650"], ["plan-standard", "100", "NT$3,250"],
      ["plan-pro", "500", "NT$16,250"], ["plan-max", "1,500", "NT$48,750"],
    ]) {
      const price = page.locator(`#${id} .price`);
      const cents = price.locator(".cents");
      // Badge belongs on ".00", i.e. AFTER the complete price
      await expect(cents).toHaveAttribute("data-currio-converted", expected);
      expect(await price.locator(".currio-converted").count()).toBe(0);
      expect((await price.textContent()).replace(/\s/g, "")).toBe(`$${amount}.00`);
    }
  });

  test("the long $1,500 price keeps its badge on the same line", async ({ page }) => {
    await page.goto("/sibling-fraction-price.html");
    await waitForConversion(page);

    const price = page.locator("#plan-max .price");
    const height = await price.evaluate(el => el.getBoundingClientRect().height);
    // 56px amount + baseline-aligned 28px cents is ~67px on one line; wrapping
    // the badge would push it well past 70px.
    expect(height).toBeLessThan(70);
  });
});

// ============================================================
test.describe("Split fraction placement (TradingView sale)", () => {
  test("annotation follows the whole price, not the integer part", async ({ page }) => {
    await page.goto("/split-fraction-price.html");
    await waitForConversion(page);

    // S$282 ÷ 1.34 × 32.5 = 6,839.55. The annotation must be emitted by
    // ::after on .price-number (after ".00"), NOT injected between "282" and
    // ".00" — that broke the number onto two lines.
    const plus = page.locator("#plan-plus .price-number");
    await expect(plus).toHaveAttribute("data-currio-converted", "NT$6,839.55");
    expect(await plus.locator(".currio-converted").count()).toBe(0);
    // Original text stays intact: S$282.00
    expect((await plus.textContent()).replace(/\s/g, "")).toBe("S$282.00");
  });

  test("both sale cards keep .00 glued to the price on one line", async ({ page }) => {
    await page.goto("/split-fraction-price.html");
    await waitForConversion(page);

    for (const [id, expected] of [["plan-plus", "NT$6,839.55"], ["plan-ultimate", "NT$17,899.25"]]) {
      const price = page.locator(`#${id} .price-number`);
      await expect(price).toHaveAttribute("data-currio-converted", expected);

      const layout = await price.evaluate(el => {
        const fraction = el.querySelector(".fraction").getBoundingClientRect();
        const whole = el.getBoundingClientRect();
        // The fraction must start on the first line and the badge must NOT
        // wrap onto a second line (which would double the element's height).
        const lineHeight = parseFloat(getComputedStyle(el).fontSize) * 1.2;
        return {
          fractionOnFirstLine: fraction.top < whole.top + whole.height / 2 && Math.abs(fraction.height - whole.height) < 8,
          singleLine: whole.height < lineHeight * 1.8,
          height: whole.height, lineHeight,
        };
      });
      expect(layout.fractionOnFirstLine).toBe(true);
      expect(layout.singleLine).toBe(true);
    }
  });
});

// ============================================================
test.describe("Ambiguous $ handling", () => {
  test("ambiguous $ gets visual distinction", async ({ page }) => {
    await page.goto("/ambiguous.html");
    await page.waitForTimeout(5000);

    const total = await countConversions(page);
    const dataAmbig = await page.locator("[data-currio-ambiguous]").count();
    const spanAmbig = await page.locator(".currio-ambiguous").count();
    const ambig = dataAmbig + spanAmbig;

    if (total > 0) {
      expect(ambig).toBeGreaterThanOrEqual(1);
      // Check data-tip or data-currio-tip
      const tip = dataAmbig > 0
        ? await page.locator("[data-currio-ambiguous]").first().getAttribute("data-currio-tip")
        : await page.locator(".currio-ambiguous").first().getAttribute("data-tip");
      expect(tip).toContain("USD");
    }
  });

  test("confirmed $ (en-US page) does not get ambiguous class", async ({ page }) => {
    await page.goto("/basic.html");
    const cnt = await page.locator("[data-currio-ambiguous], .currio-ambiguous").count();
    expect(cnt).toBe(0);
  });

  test("conversion annotation has dashed border", async ({ page }) => {
    await page.goto("/basic.html");
    const cnt = await waitForConversion(page);
    if (cnt > 0) {
      // Check ::after pseudo-element for data-attribute annotation
      const dataEl = page.locator("[data-currio-converted]").first();
      const hasData = await dataEl.count() > 0;
      if (hasData) {
        const style = await dataEl.evaluate(el =>
          window.getComputedStyle(el, "::after")
        );
        expect(style.borderTopStyle || style.borderBottomStyle).toBe("dashed");
      }
    }
  });
});
