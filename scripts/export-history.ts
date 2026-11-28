// Export commit a commit (modo --update-history de scripts/export-public.ts).
//
// Reaplica no repositório público cada commit privado que veio depois do último já exportado, com a mesma mensagem (sem os
// trailers internos), a mesma data de autor e de commit, e o trailer "Exportado-de: <sha privado>". Nada é inventado: cada
// commit público é o retrato (só dos arquivos não excluídos) de um commit privado real.
//
// Regras:
//   - o ponto de partida é o trailer "Exportado-de" do HEAD do público, ou --since <sha>; nos dois casos o retrato do commit
//     de partida precisa ser idêntico ao HEAD do público, arquivo por arquivo (senão o plano seria sobre uma base errada);
//   - cada retrato passa pelo check; commit que o check bloqueia é JUNTADO ao próximo que passar (o retrato é cumulativo) e o
//     fato aparece no relatório; bloqueado sem commit seguinte fica "pendente", sem escrever nada;
//   - commit que só toca arquivos excluídos não muda o retrato e é pulado;
//   - o histórico existente do público nunca é reescrito: os objetos novos são criados soltos e a ponta só avança com
//     `git merge --ff-only`, no fim, e só se tudo passou. Sem force, sem push.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export type Entry = { mode: string; sha: string };
export type Snapshot = Map<string, Entry>;
export type FileChange = { path: string; status: "A" | "M" | "D" };

export interface Rules {
  isExcluded(file: string): boolean;
  /** Tipos de problema do arquivo (nunca o valor encontrado). Vazio = limpo. */
  checkFile(file: string, content: Buffer): string[];
  checkMessage(message: string): string[];
  author: { name: string; email: string };
}

export type Joined = { sha: string; subject: string; reasons: string[] };
export type Planned = {
  sha: string;
  subject: string;
  message: string;
  authorDate: string;
  committerDate: string;
  changes: FileChange[];
  /** Commits bloqueados que entram neste. */
  joined: Joined[];
  snapshot: Snapshot;
};
export type Plan = {
  since: string;
  head: string;
  total: number;
  commits: Planned[];
  /** Commits sem efeito no público (só arquivos excluídos, ou que desfazem um commit bloqueado). */
  skipped: { sha: string; subject: string; why: string }[];
  /** Bloqueados sem nenhum commit seguinte que passe: não vão para o público agora. */
  pending: Joined[];
};

const TRAILER = /^[A-Za-z][A-Za-z0-9-]*: \S/;
// Trailers that are session metadata, not text the author wrote: removed from the public message. "Co-Authored-By" is kept
// (it is honest credit). A trailer is dropped when its key mentions a session or its value links to a Claude session.
const INTERNAL_TRAILER = /^(Exportado-de|Change-Id):|^[A-Za-z0-9-]*session[A-Za-z0-9-]*:|^[A-Za-z0-9-]+:.*claude\.ai\/(code|chat|share)\//i;
const MARKER = /^Exportado-de: ([0-9a-f]{40})\s*$/m;

function git(cwd: string, args: string[], env?: Record<string, string>): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, env: env ? { ...process.env, ...env } : undefined });
}
function gitBuf(cwd: string, args: string[], input?: Buffer): Buffer {
  return execFileSync("git", args, { cwd, maxBuffer: 256 * 1024 * 1024, input });
}

/** Tira os trailers internos e acrescenta "Exportado-de" (e a nota dos commits juntados). */
export function publicMessage(raw: string, exportedFrom: string, joinedNote: string[] = []): string {
  // A session link on a line of its own (the usual footer) goes too, wherever it is.
  const text = raw.replace(/\r\n/g, "\n").split("\n").filter((l) => !/claude\.ai\/(code|chat|share)\//i.test(l)).join("\n");
  const paragraphs = text.trim().split(/\n{2,}/);
  let trailers: string[] = [];
  const last = paragraphs[paragraphs.length - 1]!.split("\n");
  if (paragraphs.length > 1 && last.every((l) => TRAILER.test(l))) {
    trailers = last.filter((l) => !INTERNAL_TRAILER.test(l));
    paragraphs.pop();
  }
  if (joinedNote.length) paragraphs.push(joinedNote.join("\n"));
  paragraphs.push([...trailers, `Exportado-de: ${exportedFrom}`].join("\n"));
  return paragraphs.join("\n\n") + "\n";
}

/** O último commit privado já exportado, lido do HEAD do público; null se o HEAD não tem o trailer. */
export function findMarker(publicRepo: string): string | null {
  return MARKER.exec(git(publicRepo, ["log", "-1", "--format=%B", "HEAD"]))?.[1] ?? null;
}

export function readSnapshot(repo: string, rev: string, rules: Pick<Rules, "isExcluded">): Snapshot {
  const out: Snapshot = new Map();
  for (const rec of git(repo, ["ls-tree", "-r", "-z", rev]).split("\0")) {
    const m = /^(\d+) (\w+) ([0-9a-f]{40})\t(.*)$/s.exec(rec);
    if (!m || m[2] !== "blob" || rules.isExcluded(m[4]!)) continue;
    out.set(m[4]!, { mode: m[1]!, sha: m[3]! });
  }
  return out;
}

function diff(prev: Snapshot, next: Snapshot): FileChange[] {
  const out: FileChange[] = [];
  for (const [p, e] of next) {
    const old = prev.get(p);
    if (!old) out.push({ path: p, status: "A" });
    else if (old.sha !== e.sha || old.mode !== e.mode) out.push({ path: p, status: "M" });
  }
  for (const p of prev.keys()) if (!next.has(p)) out.push({ path: p, status: "D" });
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** O retrato do HEAD do público tem de ser o do commit de partida (mesmo caminho, mesmo conteúdo). */
function assertSameTree(repo: string, since: string, baseline: Snapshot, publicRepo: string): void {
  const pub = new Map<string, string>();
  for (const rec of git(publicRepo, ["ls-tree", "-r", "-z", "HEAD"]).split("\0")) {
    const m = /^\d+ blob ([0-9a-f]{40})\t(.*)$/s.exec(rec);
    if (m) pub.set(m[2]!, m[1]!);
  }
  const bad = new Set<string>();
  for (const [p, e] of baseline) if (pub.get(p) !== e.sha) bad.add(p);
  for (const p of pub.keys()) if (!baseline.has(p)) bad.add(p);
  if (bad.size) {
    const sample = [...bad].sort().slice(0, 8).join(", ");
    throw new Error(
      `O HEAD do público não é idêntico ao retrato de ${since.slice(0, 7)} (${bad.size} arquivo(s) diferem: ${sample}${bad.size > 8 ? ", …" : ""}). ` +
        "Informe com --since o commit privado de onde o público realmente saiu, ou reconcilie com --update antes.",
    );
  }
}

export function planHistory(opts: { repo: string; publicRepo: string; since: string; rules: Rules }): Plan {
  const { repo, publicRepo, rules } = opts;
  const since = git(repo, ["rev-parse", "--verify", `${opts.since}^{commit}`]).trim();
  const head = git(repo, ["rev-parse", "HEAD"]).trim();
  try {
    git(repo, ["merge-base", "--is-ancestor", since, head]);
  } catch {
    throw new Error(`${opts.since} não é ancestral do HEAD privado.`);
  }
  const baseline = readSnapshot(repo, since, rules);
  assertSameTree(repo, since, baseline, publicRepo);

  const blobs = new Map<string, Buffer>();
  const content = (sha: string) => blobs.get(sha) ?? blobs.set(sha, gitBuf(repo, ["cat-file", "blob", sha])).get(sha)!;
  // (caminho, blob) já verificado: o que o público já tem está limpo por definição; o resto é varrido uma vez só.
  const verdict = new Map<string, string[]>();
  for (const [p, e] of baseline) verdict.set(`${p}\0${e.sha}`, []);
  const kindsOf = (p: string, e: Entry) => {
    const key = `${p}\0${e.sha}`;
    let v = verdict.get(key);
    if (!v) verdict.set(key, (v = [...new Set(rules.checkFile(p, content(e.sha)))]));
    return v;
  };

  const shas = git(repo, ["rev-list", "--reverse", "--first-parent", `${since}..${head}`]).split("\n").filter(Boolean);
  const plan: Plan = { since, head, total: shas.length, commits: [], skipped: [], pending: [] };
  let prev = baseline;
  let joined: Joined[] = [];
  const badMessages: string[] = [];
  for (const sha of shas) {
    const [authorDate, committerDate, subject, ...rest] = git(repo, ["show", "-s", "--format=%aI%x1f%cI%x1f%s%x1f%B", sha]).split("\x1f");
    const raw = rest.join("\x1f");
    const snap = readSnapshot(repo, sha, rules);
    const changes = diff(prev, snap);
    if (!changes.length) {
      // Nada a publicar. Se havia commit bloqueado esperando, ele foi desfeito por este.
      plan.skipped.push({ sha, subject: subject!, why: joined.length ? "desfaz o commit bloqueado anterior" : "só toca arquivos excluídos" });
      joined = [];
      continue;
    }
    const reasons: string[] = [];
    for (const [p, e] of snap) for (const k of kindsOf(p, e)) reasons.push(`${p}: ${k}`);
    if (reasons.length) {
      joined.push({ sha, subject: subject!, reasons });
      continue;
    }
    const note = joined.length
      ? ["Inclui também, por não terem passado isoladamente na verificação de privacidade:", ...joined.map((j) => `- ${j.subject} (${j.sha.slice(0, 7)})`)]
      : [];
    const message = publicMessage(raw, sha, note);
    // A message is never rewritten: if it trips the check, nothing is exported until the author fixes it.
    for (const k of rules.checkMessage(message)) badMessages.push(`${sha.slice(0, 7)} (${subject}): mensagem com ${k}`);
    plan.commits.push({ sha, subject: subject!, message, authorDate: authorDate!, committerDate: committerDate!, changes, joined, snapshot: snap });
    prev = snap;
    joined = [];
  }
  if (badMessages.length) {
    throw new Error(`BLOQUEADO: mensagem de commit com termo privado; nada foi exportado e o script nunca reescreve mensagem.\n  ${badMessages.join("\n  ")}`);
  }
  plan.pending = joined;
  return plan;
}

/** Texto do --dry-run (e do relatório do --update-history). */
export function describePlan(plan: Plan): string {
  const out: string[] = [];
  out.push(`Partida: ${plan.since.slice(0, 7)} (privado)  ·  ${plan.total} commit(s) privado(s) depois dela  ·  ${plan.commits.length} commit(s) no público`);
  plan.commits.forEach((c, i) => {
    out.push(`\n${i + 1}. ${c.sha.slice(0, 7)} → ${c.subject}`);
    out.push(`   data ${c.authorDate}  ·  ${c.changes.length} arquivo(s)`);
    for (const ch of c.changes.slice(0, 12)) out.push(`   ${ch.status} ${ch.path}`);
    if (c.changes.length > 12) out.push(`   … e mais ${c.changes.length - 12}`);
    for (const j of c.joined) out.push(`   JUNTADO ${j.sha.slice(0, 7)} (${j.subject}); bloqueio: ${j.reasons.slice(0, 5).join("; ")}`);
  });
  if (plan.skipped.length) {
    out.push("\nPulados:");
    for (const s of plan.skipped) out.push(`  ${s.sha.slice(0, 7)} ${s.subject} (${s.why})`);
  }
  if (plan.pending.length) {
    out.push("\nPENDENTES (bloqueados, sem commit seguinte que passe; nada foi exportado deles):");
    for (const j of plan.pending) out.push(`  ${j.sha.slice(0, 7)} ${j.subject}: ${j.reasons.slice(0, 5).join("; ")}`);
  }
  return out.join("\n");
}

/**
 * Cria os commits no clone do público. Os objetos nascem soltos; a ponta só anda no fim, por fast-forward, depois de todos os
 * retratos passarem também pela verificação independente (`independentCheck`). Devolve os hashes públicos criados.
 */
export function applyHistory(opts: {
  repo: string;
  dest: string;
  plan: Plan;
  rules: Rules;
  /** Segunda verificação sobre os arquivos do retrato; devolve descrições dos achados (vazio = limpo). */
  independentCheck?: (files: Map<string, Buffer>) => string[];
}): string[] {
  const { repo, dest, plan, rules } = opts;
  if (!plan.commits.length) return [];
  if (git(dest, ["status", "--porcelain"]).trim()) throw new Error("O clone tem mudanças não salvas; deixe-o limpo antes do --update-history.");
  const tip = git(dest, ["rev-parse", "HEAD"]).trim();
  const known = new Set<string>(git(dest, ["ls-tree", "-r", "HEAD"]).split("\n").map((l) => /^\d+ blob ([0-9a-f]{40})/.exec(l)?.[1]).filter((s): s is string => !!s));
  const tmp = mkdtempSync(path.join(tmpdir(), "export-history-"));
  const index = path.join(tmp, "index");
  try {
    let parent = tip;
    const created: string[] = [];
    for (const c of plan.commits) {
      const contents = new Map<string, Buffer>();
      for (const [p, e] of c.snapshot) contents.set(p, gitBuf(repo, ["cat-file", "blob", e.sha]));
      const found = opts.independentCheck?.(contents) ?? [];
      if (found.length) throw new Error(`Verificação independente bloqueou ${c.sha.slice(0, 7)}; nada foi escrito. ${found.slice(0, 5).join("; ")}`);
      for (const [p, e] of c.snapshot) {
        if (known.has(e.sha)) continue;
        const written = gitBuf(dest, ["hash-object", "-w", "--stdin"], contents.get(p)!).toString().trim();
        if (written !== e.sha) throw new Error(`Objeto de ${p} saiu com outro hash (${written.slice(0, 7)} ≠ ${e.sha.slice(0, 7)}).`);
        known.add(e.sha);
      }
      const env = { GIT_INDEX_FILE: index };
      rmSync(index, { force: true });
      const info = [...c.snapshot].map(([p, e]) => `${e.mode} ${e.sha}\t${p}\n`).join("");
      execFileSync("git", ["update-index", "--add", "--index-info"], { cwd: dest, input: info, env: { ...process.env, ...env } });
      const tree = git(dest, ["write-tree"], env).trim();
      const commitEnv = {
        GIT_AUTHOR_NAME: rules.author.name,
        GIT_AUTHOR_EMAIL: rules.author.email,
        GIT_AUTHOR_DATE: c.authorDate,
        GIT_COMMITTER_NAME: rules.author.name,
        GIT_COMMITTER_EMAIL: rules.author.email,
        GIT_COMMITTER_DATE: c.committerDate,
      };
      const out = execFileSync("git", ["commit-tree", tree, "-p", parent, "-F", "-"], { cwd: dest, encoding: "utf8", input: c.message, env: { ...process.env, ...commitEnv } }).trim();
      created.push(out);
      parent = out;
    }
    git(dest, ["merge", "--ff-only", "--quiet", parent]);
    const want = git(dest, ["rev-parse", `${parent}^{tree}`]).trim();
    if (git(dest, ["rev-parse", "HEAD^{tree}"]).trim() !== want) throw new Error("A árvore do HEAD não é a do último commit criado.");
    return created;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
