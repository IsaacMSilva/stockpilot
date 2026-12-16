import { getOwnerCtx } from '#lib/server/event';
import { CSV_HEADERS } from '#lib/server/products';
import { toCsv } from '#lib/shared/csv';

/** Modelo de planilha: só o cabeçalho, sem nenhum produto de exemplo. */
export const GET = async (event) => {
  await getOwnerCtx(event);
  return new Response(toCsv([[...CSV_HEADERS]]), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="modelo-produtos.csv"', 'Cache-Control': 'no-store' },
  });
};
