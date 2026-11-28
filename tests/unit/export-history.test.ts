// Export commit a commit (scripts/export-history.ts): temporary Git repositories with synthetic content only.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyHistory, describePlan, findMarker, planHistory, publicMessage, type Rules } from "../../scripts/export-history";
import { messageProblems, writePublicCopy } from "../../scripts/export-public";

const BAD = "SEGREDO-SINTETICO";
const rules: Rules = {
  isExcluded: (f) => f.startsWith("privado/"),
  checkFile: (_f, b) => (b.toString().includes(BAD) ? ["segredo sintético"] : []),
  checkMessage: (m) => (m.includes(BAD) ? ["segredo sintético"] : []),
  author: { name: "Publico", email: "publico@example.test" },
};

const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8" }).trim();

describe("publicMessage", () => {
  const sha = "a".repeat(40);
  it("keeps the body and the Co-Authored-By trailer, drops internal trailers and adds Exportado-de", () => {
    const raw = "Assunto\n\nCorpo.\n\nCo-Authored-By: Alguém <a@example.test>\nChange-Id: I123\nExportado-de: velho\n";
    expect(publicMessage(raw, sha)).toBe(`Assunto\n\nCorpo.\n\nCo-Authored-By: Alguém <a@example.test>\nExportado-de: ${sha}\n`);
  });
  it("does not take a subject that looks like a trailer for a trailer block", () => {
    expect(publicMessage("Bancos: algo", sha)).toBe(`Bancos: algo\n\nExportado-de: ${sha}\n`);
  });
  it("removes session trailers and session links, but keeps Co-Authored-By", () => {
    const raw = "Assunto\n\nCo-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>\nClaude-Session: abc123\nSession-Link: https://claude.ai/code/session_x";
    expect(publicMessage(raw, sha)).toBe(`Assunto\n\nCo-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>\nExportado-de: ${sha}\n`);
    expect(publicMessage("Assunto\n\nSee-Also: https://claude.ai/code/abc\nCo-Authored-By: X <x@example.test>", sha)).not.toContain("claude.ai");
  });
  it("removes a session link that stands alone in the footer or in the body", () => {
    const out = publicMessage("Assunto\n\nCorpo.\nhttps://claude.ai/code/session_x\n\nCo-Authored-By: X <x@example.test>", sha);
    expect(out).toBe(`Assunto\n\nCorpo.\n\nCo-Authored-By: X <x@example.test>\nExportado-de: ${sha}\n`);
  });
  it("puts the note about joined commits before the trailers", () => {
    const out = publicMessage("Assunto\n\nCo-Authored-By: X <x@example.test>", sha, ["Inclui também:", "- antes (1234567)"]);
    expect(out).toBe(`Assunto\n\nInclui também:\n- antes (1234567)\n\nCo-Authored-By: X <x@example.test>\nExportado-de: ${sha}\n`);
  });
});

describe("history export", () => {
  let dir: string;
  let priv: string;
  let pub: string;
  const day = (n: number) => `2026-11-${String(n).padStart(2, "0")}T10:00:00-03:00`;

  /** A private commit with the given files (null deletes), author and committer date on day `n`. */
  const commit = (n: number, message: string, files: Record<string, string | null>) => {
    for (const [f, text] of Object.entries(files)) {
      const full = path.join(priv, f);
      if (text === null) rmSync(full, { force: true });
      else {
        mkdirSync(path.dirname(full), { recursive: true });
        writeFileSync(full, text);
      }
    }
    sh(priv, "add", "-A");
    execFileSync("git", ["-c", "core.autocrlf=false", "commit", "-q", "-m", message], {
      cwd: priv,
      env: { ...process.env, GIT_AUTHOR_NAME: "Privado", GIT_AUTHOR_EMAIL: "privado@example.test", GIT_COMMITTER_NAME: "Privado", GIT_COMMITTER_EMAIL: "privado@example.test", GIT_AUTHOR_DATE: day(n), GIT_COMMITTER_DATE: day(n) },
    });
    return sh(priv, "rev-parse", "HEAD");
  };

  /** Public clone as an earlier export would leave it: the kept files of the base commit plus the trailer. */
  const publish = (base: string, withTrailer = true) => {
    const files = new Map<string, Buffer>();
    for (const f of sh(priv, "ls-tree", "-r", "--name-only", base).split("\n")) if (!f.startsWith("privado/")) files.set(f, Buffer.from(sh(priv, "show", `${base}:${f}`)));
    writePublicCopy(pub, files, withTrailer ? { exportedFrom: base } : {});
    sh(pub, "config", "core.autocrlf", "false");
    sh(pub, "config", "user.email", "x@example.test");
    sh(pub, "config", "user.name", "x");
  };

  const plan = (since: string) => planHistory({ repo: priv, publicRepo: pub, since, rules });

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "export-history-"));
    priv = path.join(dir, "privado");
    pub = path.join(dir, "publico");
    mkdirSync(priv);
    sh(priv, "init", "-q", "-b", "main");
    sh(priv, "config", "user.email", "x@example.test");
    sh(priv, "config", "user.name", "x");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("replays each private commit as one public commit, with message, dates and the Exportado-de trailer", () => {
    const base = commit(1, "Base", { "a.txt": "a", "privado/nota.txt": "só privado" });
    publish(base);
    const c1 = commit(2, "Muda a\n\nExplica a mudança.\n\nCo-Authored-By: Alguém <a@example.test>", { "a.txt": "a2", "src/novo.ts": "n" });
    const c2 = commit(3, "Remove a", { "a.txt": null });
    const before = sh(pub, "rev-parse", "HEAD");

    expect(findMarker(pub)).toBe(base);
    const p = plan(base);
    expect(p.commits.map((c) => c.sha)).toEqual([c1, c2]);
    const created = applyHistory({ repo: priv, dest: pub, plan: p, rules });

    expect(created).toHaveLength(2);
    expect(sh(pub, "rev-list", "--count", "HEAD")).toBe("3");
    expect(sh(pub, "rev-parse", "HEAD~2")).toBe(before);
    const log = sh(pub, "log", "-2", "--reverse", "--format=%an|%ae|%aI|%cI|%s");
    expect(log).toBe(`Publico|publico@example.test|${day(2)}|${day(2)}|Muda a\nPublico|publico@example.test|${day(3)}|${day(3)}|Remove a`);
    expect(sh(pub, "log", "-2", "--reverse", "--format=%B")).toContain(`Explica a mudança.\n\nCo-Authored-By: Alguém <a@example.test>\nExportado-de: ${c1}`);
    expect(findMarker(pub)).toBe(c2);
    expect(sh(pub, "ls-files")).toBe("src/novo.ts");
    expect(readFileSync(path.join(pub, "src/novo.ts"), "utf8")).toBe("n");
    expect(sh(pub, "status", "--porcelain")).toBe("");
  });

  it("is repeatable: a second run finds nothing new, and the public tree equals the private one (minus excluded files)", () => {
    const base = commit(1, "Base", { "a.txt": "a" });
    publish(base);
    commit(2, "Muda", { "a.txt": "b", "b.txt": "b" });
    applyHistory({ repo: priv, dest: pub, plan: plan(base), rules });
    const again = plan(findMarker(pub)!);
    expect(again.commits).toEqual([]);
    expect(applyHistory({ repo: priv, dest: pub, plan: again, rules })).toEqual([]);
    expect(sh(pub, "rev-parse", "HEAD^{tree}")).toBe(sh(priv, "rev-parse", "HEAD^{tree}"));
  });

  it("skips a commit that touches only excluded files", () => {
    const base = commit(1, "Base", { "a.txt": "a" });
    publish(base);
    const onlyPrivate = commit(2, "Só nota privada", { "privado/x.txt": "x" });
    const real = commit(3, "Muda", { "a.txt": "b" });
    const p = plan(base);
    expect(p.skipped).toEqual([{ sha: onlyPrivate, subject: "Só nota privada", why: "só toca arquivos excluídos" }]);
    expect(p.commits.map((c) => c.sha)).toEqual([real]);
  });

  it("joins a commit the check blocks into the next one that passes, and says so", () => {
    const base = commit(1, "Base", { "a.txt": "a" });
    publish(base);
    const bad = commit(2, "Adiciona b", { "b.txt": `valor ${BAD}` });
    const fixed = commit(3, "Corrige b", { "b.txt": "valor limpo", "c.txt": "c" });
    const p = plan(base);
    expect(p.commits).toHaveLength(1);
    expect(p.pending).toEqual([]);
    expect(p.commits[0]!.sha).toBe(fixed);
    expect(p.commits[0]!.joined.map((j) => j.sha)).toEqual([bad]);
    expect(p.commits[0]!.joined[0]!.reasons).toEqual(["b.txt: segredo sintético"]);
    expect(p.commits[0]!.changes.map((c) => `${c.status} ${c.path}`)).toEqual(["A b.txt", "A c.txt"]);
    expect(describePlan(p)).toContain(`JUNTADO ${bad.slice(0, 7)}`);

    applyHistory({ repo: priv, dest: pub, plan: p, rules });
    const msg = sh(pub, "log", "-1", "--format=%B");
    expect(msg).toContain("Corrige b");
    expect(msg).toContain(`- Adiciona b (${bad.slice(0, 7)})`);
    expect(msg).not.toContain(BAD);
    expect(sh(pub, "rev-list", "--count", "HEAD")).toBe("2");
    expect(sh(pub, "log", "-p", "--format=%B")).not.toContain(BAD);
  });

  it("never exports a blocked commit with no later one that passes: it stays pending and nothing is written", () => {
    const base = commit(1, "Base", { "a.txt": "a" });
    publish(base);
    const ok = commit(2, "Bom", { "a.txt": "b" });
    const bad = commit(3, "Ruim", { "a.txt": `x ${BAD}` });
    const p = plan(base);
    expect(p.commits.map((c) => c.sha)).toEqual([ok]);
    expect(p.pending.map((j) => j.sha)).toEqual([bad]);
    expect(describePlan(p)).toContain("PENDENTES");
    applyHistory({ repo: priv, dest: pub, plan: p, rules });
    expect(readFileSync(path.join(pub, "a.txt"), "utf8")).toBe("b");
    expect(findMarker(pub)).toBe(ok);
  });

  it("refuses to export when the message of a commit that would be published trips the check, and rewrites nothing", () => {
    const base = commit(1, "Base", { "a.txt": "a" });
    publish(base);
    commit(2, `Muda a (${BAD})`, { "a.txt": "b" });
    commit(3, "Muda b", { "b.txt": "b" });
    expect(() => plan(base)).toThrow(/BLOQUEADO[\s\S]*Muda a/);
  });

  it("does not look at the message of a commit that is skipped", () => {
    const base = commit(1, "Base", { "a.txt": "a" });
    publish(base);
    commit(2, `Só nota privada (${BAD})`, { "privado/x.txt": "x" });
    commit(3, "Muda", { "a.txt": "b" });
    expect(plan(base).commits).toHaveLength(1);
  });

  it("drops a blocked commit that the next one reverts", () => {
    const base = commit(1, "Base", { "a.txt": "a" });
    publish(base);
    commit(2, "Ruim", { "a.txt": `x ${BAD}` });
    const revert = commit(3, "Desfaz", { "a.txt": "a" });
    const p = plan(base);
    expect(p.commits).toEqual([]);
    expect(p.pending).toEqual([]);
    expect(p.skipped).toEqual([{ sha: revert, subject: "Desfaz", why: "desfaz o commit bloqueado anterior" }]);
  });

  it("dry-run (planning only) writes nothing to the public clone", () => {
    const base = commit(1, "Base", { "a.txt": "a" });
    publish(base);
    commit(2, "Muda", { "a.txt": "b" });
    const head = sh(pub, "rev-parse", "HEAD");
    const objects = sh(pub, "count-objects", "-v");
    plan(base);
    expect(sh(pub, "rev-parse", "HEAD")).toBe(head);
    expect(sh(pub, "count-objects", "-v")).toBe(objects);
    expect(sh(pub, "status", "--porcelain")).toBe("");
  });

  it("refuses a starting point that does not match the public repository", () => {
    const base = commit(1, "Base", { "a.txt": "a" });
    publish(base);
    const other = commit(2, "Muda", { "a.txt": "b" });
    expect(() => plan(other)).toThrow(/não é idêntico/);
    commit(3, "Outra", { "a.txt": "c" });
    writeFileSync(path.join(pub, "a.txt"), "mexido");
    sh(pub, "commit", "-qam", "Commit feito à mão no público");
    expect(() => plan(base)).toThrow(/não é idêntico/);
  });

  it("refuses a dirty clone and leaves its history alone, and aborts everything when the independent check objects", () => {
    const base = commit(1, "Base", { "a.txt": "a" });
    publish(base);
    commit(2, "Muda", { "a.txt": "b" });
    const p = plan(base);
    const head = sh(pub, "rev-parse", "HEAD");
    expect(() => applyHistory({ repo: priv, dest: pub, plan: p, rules, independentCheck: () => ["a.txt: achado"] })).toThrow(/Verificação independente/);
    expect(sh(pub, "rev-parse", "HEAD")).toBe(head);
    writeFileSync(path.join(pub, "solto.txt"), "x");
    expect(() => applyHistory({ repo: priv, dest: pub, plan: p, rules })).toThrow(/mudanças não salvas/);
    expect(sh(pub, "rev-parse", "HEAD")).toBe(head);
  });

  it("does not find a marker in a public repository exported the old way", () => {
    const base = commit(1, "Base", { "a.txt": "a" });
    publish(base, false);
    expect(findMarker(pub)).toBeNull();
    expect(plan(base).commits).toEqual([]);
  });
});

describe("messageProblems", () => {
  it("lets a clean message through", () => expect(messageProblems("Corrige a soma da fatura\n\nCo-Authored-By: X <x@example.test>", [], [])).toEqual([]));
  it.each([
    ["Handoff do dia", "nome de documento privado"],
    ["ver docs/HANDOFF.md", "nome de documento privado"],
    ["registro em BANCOS_2026-11", "nome de documento privado"],
    ["veja o arquivo .private/x", "nome de documento privado"],
    ["deploy dpl_AbC123xyz", "id de deploy ou projeto da Vercel"],
    ["salvo em C:\\dev\\x","caminho local"],
    ["a fatura de R$ 12,34", "valor em reais"],
    ["registro de calibração", "nome de documento privado"],
    ["https://claude.ai/code/session_x", "link de sessão do Claude"],
    ["em /c/dev/cruzado/x", "caminho local"],
  ])("blocks %s", (m, kind) => expect(messageProblems(m, [], [])).toContain(kind));
  it("also applies the private word list", () => expect(messageProblems("autor Fulano de Tal", [], ["fulano de tal"])).toEqual(["termo da lista privada"]));
});
