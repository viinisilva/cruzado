// The landing page at "/": loads, links where it says, no console errors, the CSP untouched, nothing fetched from another
// host, no layout shift while scrolling, and everything readable with reduced motion.
import { expect, test, type Page } from "@playwright/test";

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** Opens "/" and collects console errors, uncaught errors and any request that leaves this host. */
async function open(page: Page) {
  const problems: string[] = [];
  page.on("console", (m) => m.type() === "error" && problems.push(`console: ${m.text()}`));
  page.on("pageerror", (e) => problems.push(`erro: ${e.message}`));
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (!["localhost", "127.0.0.1"].includes(url.hostname) && url.protocol !== "data:") problems.push(`fora do host: ${r.url()}`);
  });
  const response = await page.goto("/");
  return { response: response!, problems };
}

/** Scrolls to the bottom in steps, as a visitor would, and back to the top. */
async function scrollThrough(page: Page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y <= height; y += 400) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(800);
}

test("loads the landing page with its own title, headline and links", async ({ page }) => {
  const { response, problems } = await open(page);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-security-policy"]).toBe(CSP);
  await expect(page).toHaveTitle("Cruzado: seu dinheiro, com a prova de cada número");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Seu dinheiro, com a prova de cada número.");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /\/opengraph-image/);

  const hero = page.getByRole("region", { name: "Seu dinheiro, com a prova de cada número." });
  await expect(hero.getByRole("link", { name: "Ver demonstração" })).toHaveAttribute("href", "https://cruzado-demo.vercel.app");
  await expect(hero.getByRole("link", { name: "Ver no GitHub" })).toHaveAttribute("href", "https://github.com/viinisilva/cruzado");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "LinkedIn", exact: true })).toHaveAttribute("href", "https://www.linkedin.com/in/viinicius-silva");
  // The author's signature says who wrote it, with the same links as the footer.
  const why = page.getByRole("region", { name: "Por que eu criei o Cruzado" });
  await expect(why.getByText("Estudante de Sistemas de Informação")).toBeVisible();
  await expect(why.getByRole("link", { name: "LinkedIn", exact: true })).toHaveAttribute("href", "https://www.linkedin.com/in/viinicius-silva");
  await expect(why.getByRole("link", { name: "GitHub", exact: true })).toHaveAttribute("href", "https://github.com/viinisilva");
  await expect(why.getByRole("listitem")).toHaveText(["Estorno sem a compra", "Parcela que muda de mês", "Pendente que nunca é cobrado"]);
  // For recruiters: problems solved, the stack in labelled groups, and one main way to the code.
  const devs = page.getByRole("region", { name: "Para recrutadores e devs" });
  await expect(devs.getByRole("heading", { level: 3 })).toHaveText(["Conciliação de fatura", "IA que não calcula", "Open Finance só leitura", "Testes que vigiam o tempo"]);
  await expect(devs.locator("dt")).toHaveText(["Interface", "Dados", "Qualidade", "Integrações", "Infra"]);
  await expect(devs.locator("dt", { hasText: "Infra" }).locator("xpath=following-sibling::dd")).toContainText("Vercel");
  await expect(devs.locator("dt", { hasText: "Integrações" }).locator("xpath=following-sibling::dd")).not.toContainText("Vercel");
  // Card 4 says what the workflow does, in at most 20 words.
  const ci = devs.locator("li", { has: page.getByRole("heading", { name: "Testes que vigiam o tempo" }) });
  await expect(ci).toContainText("CI roda a cada push e, toda semana, de novo com o relógio adiantado");
  expect(((await ci.locator("p").innerText()).trim().split(/\s+/)).length).toBeLessThanOrEqual(20);
  await expect(devs.getByRole("link", { name: "Ver o código no GitHub" })).toHaveAttribute("href", "https://github.com/viinisilva/cruzado");
  // Invitation only for now: a plain link to a conversation, no form.
  await expect(page.getByRole("link", { name: "Quero usar" })).toHaveAttribute("href", "#convite");
  const invite = page.getByRole("region", { name: "Quer usar o Cruzado?" });
  await expect(invite.getByRole("link", { name: "Pedir convite no LinkedIn" })).toHaveAttribute("href", "https://www.linkedin.com/in/viinicius-silva");
  await expect(page.locator("form")).toHaveCount(0);
  // Privacy and terms are still drafts: the landing page does not link them, and shows no hand-typed test counts.
  await expect(page.getByRole("contentinfo").getByRole("link", { name: /Privacidade|Termos/ })).toHaveCount(0);
  await expect(page.getByText(/rascunho/i)).toHaveCount(0);
  await expect(page.getByText(/testes automatizados|telas no app/)).toHaveCount(0);
  // The FAQ opens with the keyboard, without scripts (details/summary).
  const faq = page.getByRole("region", { name: "Perguntas frequentes" });
  await faq.locator("summary", { hasText: "Vocês veem a minha senha do banco?" }).focus();
  await page.keyboard.press("Enter");
  await expect(faq.getByText(/Você autoriza o acesso no ambiente do próprio banco/)).toBeVisible();
  // Guests cannot connect banks yet, and the answer says so, with the way around it.
  await expect(faq).toContainText("dá para importar extratos em CSV ou OFX");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "GitHub" })).toHaveAttribute("href", "https://github.com/viinisilva");
  await expect(page.getByRole("link", { name: "Ler o README" })).toHaveAttribute("href", "https://github.com/viinisilva/cruzado#readme");
  await expect(page.getByRole("img", { name: /Tela inicial do Cruzado no celular/ })).toBeVisible();

  await scrollThrough(page);
  expect(problems).toEqual([]);

  // The footer's "Entrar" opens the app's login.
  await page.getByRole("contentinfo").getByRole("link", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/entrar$/);
  await expect(page.getByRole("heading", { name: "Entrar", level: 1 })).toBeVisible();
});

test.describe("in the dark theme", () => {
  test.use({ colorScheme: "dark" });

  test("the phone shows the dark screenshot and the page has its own dark surfaces", async ({ page }) => {
    const { problems } = await open(page);
    const phone = page.getByRole("img", { name: /Tela inicial do Cruzado no celular/ });
    await expect(phone).toBeVisible();
    await expect.poll(() => phone.evaluate((img: HTMLImageElement) => img.currentSrc)).toContain("inicio-celular-escuro");
    // Page, band and card are three different colors, not one black mass.
    const colors = await page.evaluate(() => {
      const bg = (el: Element | null) => (el ? getComputedStyle(el).backgroundColor : "");
      return [bg(document.querySelector(".lp")), bg(document.querySelector(".lp-safe-grid")?.closest("section") ?? null), bg(document.querySelector(".lp-chat"))];
    });
    // Each one is an opaque color of its own (a transparent band would also count as "different").
    for (const c of colors) expect(c).toMatch(/^rgb\(/);
    expect(new Set(colors).size).toBe(3);
    expect(problems).toEqual([]);
  });
});

test("the link preview image is public", async ({ request }) => {
  const r = await request.get("/opengraph-image");
  expect(r.status()).toBe(200);
  expect(r.headers()["content-type"]).toBe("image/png");
});

test("nothing moves the layout while the page loads and scrolls", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
        if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await open(page);
  await page.waitForLoadState("networkidle");
  await scrollThrough(page);
  const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
  expect(cls).toBeLessThan(0.02);
});

test("the bill story ends matching the bank, and the chat shows its evidence", async ({ page }) => {
  await open(page);
  await scrollThrough(page);
  const bill = page.getByRole("figure", { name: /Exemplo de fatura conferida/ });
  await bill.scrollIntoViewIfNeeded();
  // Scroll to the end of the story: the bill closes and matches.
  await page.evaluate(() => {
    const track = document.querySelector(".lp-story-track")!;
    window.scrollTo(0, track.getBoundingClientRect().bottom + window.scrollY - window.innerHeight);
  });
  await expect(bill.getByText("Bate com o banco")).toBeVisible();
  await expect(bill.getByText("Fechada")).toBeVisible();
  await expect(bill.getByText("Não cobrado pelo banco: fora da soma")).toBeVisible();

  const chat = page.getByRole("group", { name: /Exemplo de conversa/ });
  await chat.scrollIntoViewIfNeeded();
  await expect(chat.getByText(/Você gastou R\$ 1\.172,35 com Mercado/)).toBeVisible();
  await expect(chat.getByText("14 transações")).toBeVisible({ timeout: 8000 });
});

test("the bill's sum always equals its visible rows, and a row never overlaps its skeleton", async ({ page }) => {
  await open(page);
  const bill = page.getByRole("figure", { name: /Exemplo de fatura conferida/ });
  await bill.scrollIntoViewIfNeeded();
  // From the first frame on, every animation frame is checked in the page itself: (a) the shown sum is the sum of the
  // rows that are in the bill; (b) the bank's total and "Bate com o banco" are only on once no row is a skeleton; (c) a
  // row's text and its skeleton are never both visible.
  await page.evaluate(() => {
    const w = window as unknown as { __bill: { frames: number; problems: string[]; seen: Set<string> } };
    w.__bill = { frames: 0, problems: [], seen: new Set() };
    const cents = (t: string) => {
      const n = Number(t.replace(/[^\d,]/g, "").replace(",", "."));
      return Math.round(n * 100) * (/[−-]/.test(t) ? -1 : 1);
    };
    const check = () => {
      const rows = [...document.querySelectorAll<HTMLElement>(".lp-row")];
      const shown = cents(document.querySelector('[data-testid="bill-sum"]')!.textContent ?? "");
      const inBill = rows.filter((r) => r.dataset.state === "in").reduce((s, r) => s + cents(r.querySelector(".lp-row-value")!.textContent ?? ""), 0);
      const hidden = rows.filter((r) => r.dataset.state === "hidden").length;
      const bank = document.querySelector<HTMLElement>(".lp-bank-line")!.dataset.shown === "true";
      const match = document.querySelector<HTMLElement>(".lp-match")!.dataset.shown === "true";
      w.__bill.seen.add(`${rows.length - hidden}:${bank}`);
      if (shown !== inBill) w.__bill.problems.push(`soma ${shown} ≠ linhas ${inBill} (${hidden} esqueletos)`);
      if ((bank || match) && hidden > 0) w.__bill.problems.push(`total do banco com ${hidden} esqueletos`);
      for (const r of rows) {
        const skeleton = Number(getComputedStyle(r, "::before").opacity);
        const text = Math.max(...[...r.children].map((c) => Number(getComputedStyle(c).opacity)));
        if (skeleton > 0.02 && text > 0.02) w.__bill.problems.push(`${r.querySelector(".lp-row-name")?.textContent}: esqueleto ${skeleton.toFixed(2)} e texto ${text.toFixed(2)} juntos`);
      }
      w.__bill.frames++;
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
  // Forward, fast (several steps at once), and back.
  const track = () => page.evaluate(() => { const r = document.querySelector(".lp-story-track")!.getBoundingClientRect(); return { top: r.top + window.scrollY, height: r.height }; });
  const { top, height } = await track();
  const positions = Array.from({ length: 41 }, (_, i) => top + (height * i) / 40);
  for (const y of [...positions, ...positions.slice(0, -1).reverse(), top + height * 0.05, top + height * 0.95]) {
    await page.evaluate((to) => window.scrollTo(0, to), y);
    await page.waitForTimeout(110);
  }
  await page.waitForTimeout(700);
  const result = await page.evaluate(() => {
    const b = (window as unknown as { __bill: { frames: number; problems: string[]; seen: Set<string> } }).__bill;
    return { frames: b.frames, problems: [...new Set(b.problems)].slice(0, 8), seen: [...b.seen] };
  });
  expect(result.frames).toBeGreaterThan(100);
  expect(result.problems).toEqual([]);
  // The story really did run through the states: some rows still skeletons, and all of them in with the bank's total.
  expect(result.seen.some((s) => s.startsWith("9:true"))).toBe(true);
  expect(result.seen.some((s) => /^[1-8]:false$/.test(s))).toBe(true);
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("everything is already in place, with no animation", async ({ page }) => {
    const { problems } = await open(page);
    const animated = await page.evaluate(() =>
      [...document.querySelectorAll(".lp *")].filter((el) => getComputedStyle(el).animationName !== "none").map((el) => el.className.toString()),
    );
    expect(animated).toEqual([]);
    await expect(page.locator(".lp-progress")).toBeHidden();
    await expect(page.getByRole("button", { name: "Pausar animações" })).toBeHidden();

    // The finished bill and the finished conversation, without scrolling through any story.
    const bill = page.getByRole("figure", { name: /Exemplo de fatura conferida/ });
    await bill.scrollIntoViewIfNeeded();
    await expect(bill.getByText("Bate com o banco")).toBeVisible();
    for (const row of await bill.locator(".lp-row").all()) await expect(row).toHaveCSS("opacity", "1");
    const chat = page.getByRole("group", { name: /Exemplo de conversa/ });
    await chat.scrollIntoViewIfNeeded();
    await expect(chat.getByText("14 transações")).toBeVisible();
    await expect(chat.getByText(/Você gastou R\$ 1\.172,35/)).toHaveCSS("opacity", "1");
    expect(problems).toEqual([]);
  });
});

test("the pause button stops the decorative loops", async ({ page }) => {
  await open(page);
  const button = page.getByRole("button", { name: "Pausar animações" });
  await button.click();
  await expect(page.getByRole("button", { name: "Retomar animações" })).toBeVisible();
  await expect(page.locator(".lp-rosette").first()).toHaveCSS("animation-play-state", "paused");
  await expect(page.locator(".lp-phone-float")).toHaveCSS("animation-play-state", "paused");
});
