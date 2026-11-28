// Screenshots for the public README (docs/readme/*.png), taken only from the public demonstration.
//
//   npx tsx scripts/readme-shots.ts
//   npx tsx scripts/readme-shots.ts --landing-escuro   (only the landing's dark phone screen)
//
// The demonstration has invented data and no login. To keep it that way, this script:
//   - opens only https://cruzado-demo.vercel.app and aborts any request to another host;
//   - refuses to take a picture unless the page shows the notice "Você está vendo dados de exemplo.";
//   - starts from a clean browser, without cookies or saved sessions.
// scripts/export-public.ts lets through only the PNGs of docs/readme/ and src/components/landing/img/, which come from here.
import { copyFileSync, mkdirSync } from "node:fs";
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

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    if (process.argv.includes("--landing-escuro")) return await landingDark(browser);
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
