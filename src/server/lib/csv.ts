/**
 * Célula de CSV segura para abrir no Excel ou no Google Planilhas.
 *
 * O nome do cliente vem do formulário público: `=HYPERLINK(...)` ou
 * `+cmd|...` virariam fórmula na planilha do dono. Célula que começa com
 * `=`, `+`, `-`, `@`, tab ou CR ganha um `'` na frente (fica texto), e as
 * aspas são dobradas como manda o CSV.
 */
export function celulaCsv(valor: unknown): string {
  let texto = String(valor ?? "");
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return `"${texto.replace(/"/g, '""')}"`;
}
