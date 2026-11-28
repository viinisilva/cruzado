// Everything the landing page shows about money is invented, with the same names as the public demonstration
// (src/lib/demo/showcase.ts). No real account, bank or amount appears here.

export const DEMO_URL = "https://cruzado-demo.vercel.app";
export const REPO_URL = "https://github.com/viinisilva/cruzado";
export const README_URL = "https://github.com/viinisilva/cruzado#readme";
export const ARCHITECTURE_URL = "https://github.com/viinisilva/cruzado/blob/main/docs/ARCHITECTURE.md";
export const LINKEDIN_URL = "https://www.linkedin.com/in/viinicius-silva";
export const GITHUB_PROFILE_URL = "https://github.com/viinisilva";

export type BillRow = {
  id: string;
  merchant: string;
  date: string;
  cents: number;
  /** refund: a credit that undoes the purchase `undoes`; phantom: pending, then left out when the bank closes the bill. */
  kind?: "refund" | "phantom";
  undoes?: string;
  note?: string;
};

/** Cartão Ipê, October bill: the order in which the rows enter while the visitor scrolls. */
export const BILL: BillRow[] = [
  { id: "hortifruti", merchant: "Hortifruti Vale Verde", date: "03/10", cents: 6_420 },
  { id: "padaria", merchant: "Padaria Pão Quente", date: "04/10", cents: 3_845 },
  { id: "sofa", merchant: "Loja Lar e Cia, sofá 7/10", date: "05/10", cents: 24_991 },
  { id: "posto", merchant: "Posto Estrela Combustível", date: "11/10", cents: 21_230 },
  { id: "musica", merchant: "Música Já, assinatura", date: "12/10", cents: 2_193 },
  // Sorted by date. No prefix of the rows may add up to the bank's total before the last row enters (a unit test checks it).
  { id: "casa", merchant: "Loja Casa Bonita", date: "16/10", cents: 12_989 },
  { id: "curso", merchant: "Curso Online Aprender Mais", date: "18/10", cents: 14_907 },
  // The pending entry comes before the refund on purpose: with the refund last, no step before the last row can add up
  // to the bank's total (the bill would otherwise show "R$ 735,86" one row too early).
  { id: "rota", merchant: "App Mobilidade Rota", date: "26/10", cents: 2_760, kind: "phantom", note: "Pendente" },
  { id: "estorno", merchant: "Estorno Loja Casa Bonita", date: "27/10", cents: -12_989, kind: "refund", undoes: "casa", note: "Abate a compra de 16/10" },
];

/** What the bank says the bill is. The rows above add up to it once the phantom entry leaves the sum. */
export const BANK_TOTAL_CENTS = 73_586;

/**
 * Story steps while scrolling: 1..BILL.length bring one row each; then the bill closes (the phantom row leaves the
 * sum) and finally the bank's total appears.
 */
export const STEP_CLOSED = BILL.length + 1;
export const STEP_MATCHED = BILL.length + 2;

export const PHASES = [
  { from: 1, title: "As compras entram na fatura", text: "Cada lançamento cai na fatura certa, pela data e pelo ciclo do cartão." },
  { from: 9, title: "Um estorno abate a compra", text: "O crédito é estorno porque existe a compra que ele desfaz, não porque o texto diz." },
  { from: STEP_CLOSED, title: "Um pendente que o banco não cobrou", text: "Quando a fatura fecha sem ele, sai da soma e fica guardado para conferência." },
  { from: STEP_MATCHED, title: "Bate com o banco", text: "A soma dos lançamentos é igual ao total que o banco informou." },
] as const;

/** What a row looks like at a step: still a skeleton, in the bill, or left out of the sum (the phantom, once closed). */
export type RowStatus = "hidden" | "in" | "left";

export function rowStatus(step: number, index: number): RowStatus {
  if (step < index + 1) return "hidden";
  return BILL[index]?.kind === "phantom" && step >= STEP_CLOSED ? "left" : "in";
}

/** Sum shown at a given step: exactly the rows that are in the bill, so the total never gets ahead of its proof. */
export function billSum(step: number): number {
  return BILL.reduce((sum, row, i) => (rowStatus(step, i) === "in" ? sum + row.cents : sum), 0);
}

export const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** "Por que eu criei o Cruzado", in the author's words (28/11/2026). The three pains are the ones the bill story shows. */
export const WHY = {
  opening: "Eu queria entender para onde ia o meu dinheiro. Mas a fatura do cartão nunca batia com a soma das compras.",
  pains: ["Estorno sem a compra", "Parcela que muda de mês", "Pendente que nunca é cobrado"],
  closing: "Então construí o Cruzado: um app que mostra a conta inteira, centavo por centavo, sem pedir a senha do banco e sem mexer no dinheiro.",
};

export const AUTHOR = { name: "Vinicius Silva", initials: "VS", role: "Estudante de Sistemas de Informação" };

/**
 * "Para recrutadores e devs": problems the code solves. Each line was checked against the code on 28/11/2026:
 * card conciliation (src/lib/card-reconciliation.ts, src/lib/finance/card-check.ts); the model only picks tools, the
 * math is TypeScript in integer cents (src/lib/ai, src/lib/finance); the Pluggy webhook refuses any delivery without a
 * valid signature or secret header and connection ids are stored with AES-256-GCM (src/app/api/webhooks/pluggy,
 * src/lib/auth/crypto.ts); CI on every push and a weekly run with libfaketime +400 days (.github/workflows/testes.yml,
 * private repository only).
 */
export const SOLVED = [
  { title: "Conciliação de fatura", text: "Estornos, parcelas e pendentes conferidos com o total que o banco informa." },
  { title: "IA que não calcula", text: "O modelo só escolhe a consulta. As contas são funções em TypeScript, em centavos inteiros." },
  { title: "Open Finance só leitura", text: "O webhook só aceita eventos com origem comprovada, e os dados da conexão ficam cifrados." },
  // The CI lives only in the private repository (.github/ stays out of the public copy), so the text says where it is.
  // The weekly run is scheduled; its first run was started by hand on 28/11/2026 and passed (docs/HANDOFF.md).
  // 18 words, same facts as the workflow: on every push, and once a week again with the clock set ahead (libfaketime
  // +400d). Only the weekly run uses the shifted clock, so the sentence says "de novo" and does not tie it to the push.
  { title: "Testes que vigiam o tempo", text: "No repositório privado, o CI roda a cada push e, toda semana, de novo com o relógio adiantado." },
];

/** The stack, grouped. No counts: nothing here is a number typed by hand. */
export const TECH = [
  { label: "Interface", items: ["Next.js 16", "React 19", "TypeScript", "Tailwind CSS 4", "Motion"] },
  { label: "Dados", items: ["PostgreSQL", "PGlite", "Drizzle ORM", "Zod"] },
  { label: "Qualidade", items: ["Vitest", "Playwright", "GitHub Actions"] },
  { label: "Integrações", items: ["Open Finance (Pluggy)", "Model Context Protocol"] },
  { label: "Infra", items: ["Vercel"] },
];

/** Short answers in plain language. They must stay true to what the app does (docs/SECURITY.md, docs/OPEN_FINANCE.md). */
export const FAQ = [
  {
    q: "É seguro conectar meu banco?",
    a: "A conexão é feita pelo Open Finance, por meio da Pluggy, uma empresa especializada nessa ligação. A permissão é só de leitura: o Cruzado vê contas, saldos, cartões e faturas, mas não consegue fazer Pix, pagamentos nem transferências. Você pode revogar a permissão quando quiser, e os dados da conexão ficam guardados cifrados. Para convidados, a conexão com bancos está sendo liberada aos poucos; enquanto isso, dá para importar extratos em CSV ou OFX.",
  },
  {
    q: "Vocês veem a minha senha do banco?",
    a: "Não. Você autoriza o acesso no ambiente do próprio banco, e o Cruzado nunca pede nem guarda essa senha. A senha que você cria para entrar no Cruzado também não fica guardada: fica só um código embaralhado que não pode ser revertido.",
  },
  {
    q: "É grátis?",
    a: "Sim. O Cruzado é um projeto pessoal e de código aberto, sem cobrança. Quem quiser pode instalar a própria cópia de graça, seguindo o README no GitHub.",
  },
  {
    q: "Como faço para usar?",
    a: "Por enquanto, o uso é só por convite: me chame no LinkedIn. Enquanto isso, a demonstração mostra tudo funcionando com dados de exemplo, sem cadastro.",
  },
];
