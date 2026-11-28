// Banners of the README (docs/readme/banner-claro.png, banner-escuro.png) and the GitHub social preview image.
//
//   npx tsx scripts/readme-art.ts            writes the two banners
//   npx tsx scripts/readme-art.ts --social   writes .private/social-preview.png (1280x640; never committed)
//
// The drawing is local (logo, fonts and the engraved rosette of the repository). The only figures on it, the sum of a closed
// bill and the amount the bank reported, are READ from the public demonstration (https://cruzado-demo.vercel.app, invented
// data) at render time, and the script refuses to draw if the demo does not say "Bate com o banco". No number is typed here.
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { chromium, devices, type Page } from "@playwright/test";

const ROOT = path.resolve(import.meta.dirname, "..");
const DEMO = "https://cruzado-demo.vercel.app";
const NOTICE = "Você está vendo dados de exemplo.";

type Ledger = { card: string; month: string; sum: string; bank: string; diff: string };

/** Reads the closed bill of the first card of the demo: card name, month, sum of the entries, bank's amount, difference. */
async function readLedger(page: Page): Promise<Ledger> {
  await page.route("**/*", (route) => (new URL(route.request().url()).origin === DEMO ? route.continue() : route.abort()));
  await page.goto(`${DEMO}/cartoes`);
  await page.getByText(NOTICE).first().waitFor({ timeout: 40_000 });
  const href = await page.getByRole("link", { name: /Conferir a fatura/ }).first().getAttribute("href");
  // The link points to the open bill; the one just before it is closed and has the bank's amount.
  const url = new URL(href!, DEMO);
  const [y, m] = url.searchParams.get("mes")!.split("-").map(Number) as [number, number];
  const prev = new Date(Date.UTC(y, m - 2, 1));
  url.searchParams.set("mes", `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}`);
  await page.goto(url.toString());
  await page.getByRole("heading", { level: 1, name: "Conferir fatura" }).waitFor({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await page.getByText(NOTICE).first().waitFor({ timeout: 30_000 });
  const text = (await page.locator("main").innerText()).replace(/ /g, " ");
  if (!text.includes("Bate com o banco")) throw new Error("A fatura da demonstração não diz “Bate com o banco”; nada foi desenhado.");
  const after = (label: string) => new RegExp(`${label}\\s*\\n+\\s*(R\\$ [\\d.]+,\\d{2})`).exec(text)?.[1];
  const sum = after("Soma dos lançamentos");
  const bank = after("Valor informado pelo banco");
  const diff = after("Diferença");
  const card = /(Cartão [^\n·]+?) ·/.exec(text)?.[1];
  const month = /Fatura de ([^\n]+)/.exec(text)?.[1];
  if (!sum || !bank || !diff || !card || !month) throw new Error("Não consegui ler os valores da fatura na demonstração.");
  if (sum !== bank) throw new Error("A soma e o valor do banco diferem na demonstração; nada foi desenhado.");
  return { card, month, sum, bank, diff };
}

const font = (weight: number) => {
  const file = path.join(ROOT, `node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-${weight}-normal.woff2`);
  return `@font-face{font-family:Plex;font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(file).toString("base64")}) format("woff2")}`;
};

const THEMES = {
  claro: { bg: "#f3f5f3", card: "#ffffff", ink: "#111a14", muted: "#4b5a50", line: "#e1e6e2", primary: "#0f7a52", soft: "#e0f2e9", hero: "#123524", coin: "#c6f36a", rosA: "#0f7a52", rosB: "#7aa83a", rosOpacity: 0.34, shadow: "0 24px 48px -24px rgb(17 26 20 / .35), 0 1px 2px rgb(17 26 20 / .06)" },
  escuro: { bg: "#0b100e", card: "#161b18", ink: "#f3f8f2", muted: "#a9b6ae", line: "#2a342f", primary: "#74c8a0", soft: "#1a3327", hero: "#123524", coin: "#c6f36a", rosA: "#7fe0b0", rosB: "#c6f36a", rosOpacity: 0.55, shadow: "0 24px 56px -24px rgb(0 0 0 / .8), 0 0 0 1px rgb(198 243 106 / .05)" },
} as const;

function html(theme: keyof typeof THEMES, kind: "banner" | "social", l: Ledger): string {
  const t = THEMES[theme];
  const rosette = readFileSync(path.join(ROOT, "public/landing/guilloche.svg"), "utf8").replaceAll("#7fe0b0", t.rosA).replaceAll("#c6f36a", t.rosB);
  const rosetteUri = `data:image/svg+xml;base64,${Buffer.from(rosette).toString("base64")}`;
  const social = kind === "social";
  const W = 1280;
  const H = social ? 640 : 340;
  const coin = (s: number) => `<svg width="${s}" height="${s}" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="${t.hero}"/><circle cx="16" cy="16" r="11.5" fill="${t.coin}"/><path d="M20.3 12.4A5.6 5.6 0 1 0 20.3 19.6" fill="none" stroke="${t.hero}" stroke-width="2.8" stroke-linecap="round"/></svg>`;
  const head = social ? 76 : 52;
  const pad = social ? 88 : 64;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>
${font(400)}${font(600)}
*{box-sizing:border-box;margin:0}
html,body{width:${W}px;height:${H}px;background:${t.bg};overflow:hidden;font-family:Plex,sans-serif;color:${t.ink}}
.rosette{position:absolute;right:${social ? -300 : -250}px;top:${social ? -170 : -230}px;width:${social ? 980 : 800}px;opacity:${t.rosOpacity}}
.wrap{position:relative;height:100%;padding:${pad}px;display:flex;align-items:center;justify-content:space-between;gap:48px}
.copy{display:flex;flex-direction:column;gap:${social ? 36 : 22}px;max-width:${social ? 600 : 600}px}
.brand{display:flex;align-items:center;gap:${social ? 18 : 14}px;font-weight:600;font-size:${social ? 40 : 30}px;letter-spacing:-.02em}
h1{font-weight:600;font-size:${head}px;line-height:1.04;letter-spacing:-.035em}
p{font-size:${social ? 28 : 21}px;line-height:1.4;color:${t.muted};max-width:30em}
.ledger{width:${social ? 510 : 430}px;flex:none;background:${t.card};border:1px solid ${t.line};border-radius:20px;padding:${social ? 30 : 20}px ${social ? 32 : 26}px;box-shadow:${t.shadow}}
.ledger .who{font-size:${social ? 19 : 15}px;color:${t.muted};padding-bottom:${social ? 20 : 12}px;white-space:nowrap;border-bottom:1px solid ${t.line}}
.row{display:flex;justify-content:space-between;align-items:baseline;gap:16px;padding:${social ? 17 : 10}px 0;font-size:${social ? 22 : 17}px;white-space:nowrap;border-bottom:1px solid ${t.line}}
.row b{font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
.row.ok{border-bottom:0;padding-bottom:0}
.ok span{color:${t.primary};font-weight:600}
.ok b{color:${t.primary}}
.badge{margin-top:${social ? 22 : 14}px;display:flex;align-items:center;gap:10px;background:${t.soft};color:${t.primary};font-weight:600;font-size:${social ? 21 : 17}px;border-radius:12px;padding:${social ? 13 : 9}px 16px}
.fine{margin-top:${social ? 16 : 12}px;font-size:${social ? 15 : 13}px;color:${t.muted}}
</style></head><body>
<img class="rosette" src="${rosetteUri}" alt="">
<div class="wrap">
  <div class="copy">
    <div class="brand">${coin(social ? 52 : 40)}<span>Cruzado</span></div>
    <h1>Seu dinheiro, com a prova de cada número.</h1>
    <p>${social ? "Finanças pessoais somente leitura, com Open Finance e faturas que batem com o banco." : "Finanças pessoais somente leitura, com faturas que batem com o banco."}</p>
  </div>
  <div class="ledger">
    <div class="who">${l.card} (fictício) · fatura de ${social ? l.month : l.month.split(" de ")[0]}</div>
    <div class="row"><span>Soma dos lançamentos</span><b>${l.sum}</b></div>
    <div class="row"><span>Valor informado pelo banco</span><b>${l.bank}</b></div>
    <div class="row ok"><span>Diferença</span><b>${l.diff}</b></div>
    <div class="badge"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>Bate com o banco</div>
    ${social ? '<div class="fine">Dados de exemplo da demonstração pública.</div>' : ""}
  </div>
</div></body></html>`;
}

async function main() {
  const social = process.argv.includes("--social");
  const browser = await chromium.launch();
  try {
    const reader = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
    const ledger = await readLedger(await reader.newPage());
    await reader.close();
    const jobs = social ? ([["claro", "social", path.join(ROOT, ".private/social-preview.png"), 1]] as const) : ([["claro", "banner", path.join(ROOT, "docs/readme/banner-claro.png"), 2], ["escuro", "banner", path.join(ROOT, "docs/readme/banner-escuro.png"), 2]] as const);
    for (const [theme, kind, out, scale] of jobs) {
      mkdirSync(path.dirname(out), { recursive: true });
      const ctx = await browser.newContext({ viewport: { width: 1280, height: kind === "social" ? 640 : 340 }, deviceScaleFactor: scale });
      const page = await ctx.newPage();
      await page.setContent(html(theme, kind, ledger), { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: out });
      await ctx.close();
      console.log(path.relative(process.cwd(), out));
    }
  } finally {
    await browser.close();
  }
}

await main();
