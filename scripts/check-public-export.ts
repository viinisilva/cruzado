// Última barreira antes de publicar: varre a pasta que o export-public.ts vai publicar. Sem IA, sem rede.
//
//   npx tsx scripts/check-public-export.ts <pasta>     sai com 1 se achar algo; 0 se estiver limpa
//
// Falha se achar: padrão de segredo, arquivo .env, valor das faturas reais (tests/corpus), termo de .private/denylist.txt
// ou arquivo que a lista EXCLUDED do export-public.ts marca como privado.
// Imprime só o caminho do arquivo e o tipo do achado, nunca o valor nem a linha.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { amountPatterns, corpusAmounts, isExcluded, scanText } from "./export-public";

export type FolderFinding = { file: string; kind: string };

const ENV_FILE = /(^|\/)\.env(\.[^/]*)?$/;
const ENV_TEMPLATE = /\.(example|sample|template)$/;

function walk(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === ".git") return [];
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join("/")];
  });
}

export function checkFolder(dir: string, words: string[] = []): FolderFinding[] {
  const amounts = corpusAmounts().flatMap(amountPatterns);
  const out = new Map<string, FolderFinding>();
  for (const f of walk(dir)) {
    const add = (kind: string) => out.set(`${f}|${kind}`, { file: f, kind });
    if (isExcluded(f)) add("arquivo listado como privado");
    if (ENV_FILE.test(f) && !ENV_TEMPLATE.test(f)) add("arquivo .env");
    const full = path.join(dir, f);
    if (statSync(full).size > 8 * 1024 * 1024) continue;
    for (const hit of scanText(f, readFileSync(full).toString("utf8"), amounts, words)) add(hit.kind);
  }
  return [...out.values()];
}

export function report(findings: FolderFinding[]): void {
  console.error(`\nBLOQUEADO pelo check-public-export: ${findings.length} achado(s). Nada foi publicado.\n`);
  for (const x of findings) console.error(`  ${x.file}  ${x.kind}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const dir = process.argv[2];
  if (!dir) {
    console.error("Uso: npx tsx scripts/check-public-export.ts <pasta>");
    process.exit(2);
  }
  const { privateWords } = await import("./export-public");
  const findings = checkFolder(path.resolve(dir), privateWords());
  if (findings.length) {
    report(findings);
    process.exit(1);
  }
  console.log("check-public-export: pasta limpa.");
}
