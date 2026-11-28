// Screenshots for the public README (docs/readme/*.png), taken only from the public demonstration.
//
//   npx tsx scripts/readme-shots.ts
//   npx tsx scripts/readme-shots.ts --landing-escuro   (only the landing's dark phone screen)
//   npx tsx scripts/readme-shots.ts --escuro           (only the dark phone screens: docs/readme/<tela>-celular-escuro.png,
//                                                       except the home screen, which the README takes from the landing's folder)
//   npx tsx scripts/readme-shots.ts --claro           (only the light screenshots of docs/readme, phone and desktop, so they match
//                                                       the dark ones taken the same day; does not touch the landing's copies)
//   npx tsx scripts/readme-shots.ts --gif              (only docs/readme/conferir-fatura.gif: a closed bill that matches the bank)
// The last two never touch the light screenshots; check `git diff --stat` afterwards anyway.
//
// The demonstration has invented data and no login. To keep it that way, this script:
//   - opens only https://cruzado-demo.vercel.app and aborts any request to another host;
//   - refuses to take a picture unless the page shows the notice "Você está vendo dados de exemplo.";
//   - starts from a clean browser, without cookies or saved sessions.
// scripts/export-public.ts lets through only the PNGs of docs/readme/ and src/components/landing/img/, which come from here.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, devices, type Browser, type Page } from "@playwright/test";

export const DEMO = "https://cruzado-demo.vercel.app";
const OUT = path.resolve(import.meta.dirname, "../docs/readme");
// The landing page shows the same phone screen. docs/ never reaches the Vercel build (.vercelignore), so it gets a copy.
const LANDING = path.resolve(import.meta.dirname, "../src/components/landing/img/inicio-celular.png");
// The same phone screen in the dark theme, shown by the landing page when the visitor's theme is dark.
const LANDING_DARK = path.resolve(import.meta.dirname, "../src/components/landing/img/inicio-celular-escuro.png");
const NOTICE = "Você está vendo dados de exemplo.";

const VIEWS = [
  { name: "celular", options: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
  { name: "computador", options: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
];

const NOT_FOUND = "Página não encontrada";

/** Checked after the page settles: during a client-side navigation the previous page (and its notice) is still on screen. */
async function ensureDemo(page: Page) {
  await page.waitForLoadState("networkidle");
  if (new URL(page.url()).origin !== DEMO) throw new Error(`Saiu da demonstração: ${page.url()}`);
  await page.getByText(NOTICE).first().waitFor({ state: "visible", timeout: 30_000 });
  if (await page.getByText(NOT_FOUND).count()) throw new Error(`Página não encontrada: ${page.url()}`);
}

const SHOTS: { file: string; open: (page: Page) => Promise<void> }[] = [
  { file: "inicio", open: async (p) => void (await p.goto(`${DEMO}/inicio`)) },
  { file: "cartoes", open: async (p) => void (await p.goto(`${DEMO}/cartoes`)) },
  {
    file: "conferir-fatura",
    open: async (p) => {
      await p.goto(`${DEMO}/cartoes`);
      const href = await p.getByRole("link", { name: /Conferir a fatura/ }).first().getAttribute("href");
      await p.goto(new URL(href!, DEMO).toString());
      await p.getByRole("heading", { level: 1, name: "Conferir fatura" }).waitFor({ timeout: 30_000 });
    },
  },
  {
    file: "chat",
    open: async (p) => {
      await p.goto(`${DEMO}/chat`);
      await p.getByPlaceholder(/Pergunte sobre seus gastos/).fill("Quanto gastei com mercado este mês?");
      await p.getByRole("button", { name: "Enviar pergunta" }).click();
      await p.getByRole("status", { name: "Calculando resposta" }).waitFor({ state: "detached", timeout: 30_000 });
    },
  },
];

/** The landing page's phone screen in the dark theme: same device and page as inicio-celular.png. */
async function landingDark(browser: Browser) {
  const view = VIEWS[0]!;
  const context = await browser.newContext({ ...view.options, locale: "pt-BR", timezoneId: "America/Sao_Paulo", colorScheme: "dark" });
  await context.route("**/*", (route) => (new URL(route.request().url()).origin === DEMO ? route.continue() : route.abort()));
  const page = await context.newPage();
  await SHOTS[0]!.open(page);
  await ensureDemo(page);
  await page.screenshot({ path: LANDING_DARK });
  console.log(path.relative(process.cwd(), LANDING_DARK));
  await context.close();
}

/** The dark phone screens for the README, next to the light ones. The home screen is already in the landing's folder. */
async function darkScreens(browser: Browser) {
  const view = VIEWS[0]!;
  const context = await browser.newContext({ ...view.options, locale: "pt-BR", timezoneId: "America/Sao_Paulo", colorScheme: "dark" });
  await context.route("**/*", (route) => (new URL(route.request().url()).origin === DEMO ? route.continue() : route.abort()));
  const page = await context.newPage();
  for (const shot of SHOTS.filter((x) => x.file !== "inicio")) {
    await shot.open(page);
    await ensureDemo(page);
    const file = path.join(OUT, `${shot.file}-celular-escuro.png`);
    await page.screenshot({ path: file });
    console.log(path.relative(process.cwd(), file));
  }
  await context.close();
}

/**
 * A short GIF of a closed bill that matches the bank: the demo's own page, scrolled from the totals down through the entries.
 * Frames are screenshots of the demo (same checks as the stills); ImageMagick joins them. Aborts if the page does not say
 * "Bate com o banco", so the GIF can never show a bill that does not match.
 */
async function billGif(browser: Browser) {
  const view = VIEWS[0]!;
  const context = await browser.newContext({ ...view.options, deviceScaleFactor: 1, locale: "pt-BR", timezoneId: "America/Sao_Paulo", colorScheme: "light" });
  await context.route("**/*", (route) => (new URL(route.request().url()).origin === DEMO ? route.continue() : route.abort()));
  const page = await context.newPage();
  await page.goto(`${DEMO}/cartoes`);
  await ensureDemo(page);
  const href = await page.getByRole("link", { name: /Conferir a fatura/ }).first().getAttribute("href");
  // The link opens the current (still open) bill; two months back is a closed bill that has a credit and the bank's amount.
  const url = new URL(href!, DEMO);
  const [y, m] = url.searchParams.get("mes")!.split("-").map(Number) as [number, number];
  const back = new Date(Date.UTC(y, m - 3, 1));
  url.searchParams.set("mes", `${back.getUTCFullYear()}-${String(back.getUTCMonth() + 1).padStart(2, "0")}`);
  await page.goto(url.toString());
  await page.getByRole("heading", { level: 1, name: "Conferir fatura" }).waitFor({ timeout: 30_000 });
  await ensureDemo(page);
  if (!(await page.getByText("Bate com o banco").count())) throw new Error("A fatura escolhida não diz “Bate com o banco”; o GIF não foi gerado.");

  const dir = mkdtempSync(path.join(tmpdir(), "cruzado-gif-"));
  try {
    const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    const stops = [0, ...Array.from({ length: 26 }, (_, i) => Math.min(max, (i + 1) * 60)), max].filter((v, i, a) => i === 0 || (v > a[i - 1]! && v <= max));
    const files: string[] = [];
    for (const [i, y0] of stops.entries()) {
      await page.evaluate((to) => window.scrollTo(0, to), y0);
      await page.waitForTimeout(120);
      const f = path.join(dir, `f${String(i).padStart(3, "0")}.png`);
      await page.screenshot({ path: f });
      files.push(f);
    }
    const out = path.join(OUT, "conferir-fatura.gif");
    const args: string[] = ["-loop", "0"];
    files.forEach((f, i) => args.push("-delay", i === 0 ? "170" : i === files.length - 1 ? "200" : "7", f));
    args.push("-layers", "OptimizePlus", "-colors", "80", "-dither", "None", out);
    execFileSync("magick", args);
    console.log(`${path.relative(process.cwd(), out)}  ${files.length} quadros, ${(statSync(out).size / 1024 / 1024).toFixed(2)} MB`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  await context.close();
}

/** The light screenshots of docs/readme only (the landing's copies in src/components/landing/img stay as they are). */
async function lightScreens(browser: Browser) {
  for (const view of VIEWS) {
    const context = await browser.newContext({ ...view.options, locale: "pt-BR", timezoneId: "America/Sao_Paulo", colorScheme: "light" });
    await context.route("**/*", (route) => (new URL(route.request().url()).origin === DEMO ? route.continue() : route.abort()));
    const page = await context.newPage();
    for (const shot of SHOTS) {
      await shot.open(page);
      await ensureDemo(page);
      const file = path.join(OUT, `${shot.file}-${view.name}.png`);
      await page.screenshot({ path: file });
      console.log(path.relative(process.cwd(), file));
    }
    await context.close();
  }
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    if (process.argv.includes("--landing-escuro")) return await landingDark(browser);
    if (process.argv.includes("--escuro")) return await darkScreens(browser);
    if (process.argv.includes("--claro")) return await lightScreens(browser);
    if (process.argv.includes("--gif")) return await billGif(browser);
    for (const view of VIEWS) {
      const context = await browser.newContext({ ...view.options, locale: "pt-BR", timezoneId: "America/Sao_Paulo", colorScheme: "light" });
      await context.route("**/*", (route) => (new URL(route.request().url()).origin === DEMO ? route.continue() : route.abort()));
      const page = await context.newPage();
      for (const shot of SHOTS) {
        await shot.open(page);
        await ensureDemo(page);
        const file = path.join(OUT, `${shot.file}-${view.name}.png`);
        await page.screenshot({ path: file });
        console.log(path.relative(process.cwd(), file));
      }
      await context.close();
    }
    copyFileSync(path.join(OUT, "inicio-celular.png"), LANDING);
    console.log(path.relative(process.cwd(), LANDING));
    await landingDark(browser);
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) await main();
