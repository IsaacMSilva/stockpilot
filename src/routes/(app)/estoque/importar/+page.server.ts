import { fail } from '@sveltejs/kit';
import { fields, getOwnerCtx, runAction } from '#lib/server/event';
import { commitImport, CSV_MAX_BYTES, previewImport } from '#lib/server/products';

export const load = async (event) => {
  await getOwnerCtx(event);
  return {};
};

export const actions = {
  /** Passo 1: lê o arquivo e mostra a prévia com os erros por linha. Nada é gravado. */
  previa: async (event) => {
    const fd = await event.request.formData();
    return runAction(event, async () => {
      const ctx = await getOwnerCtx(event);
      const file = fd.get('arquivo');
      let text = '';
      if (file instanceof File && file.size > 0) {
        if (file.size > CSV_MAX_BYTES) return fail(413, { error: 'Arquivo grande demais (máximo 1 MB).' });
        text = await file.text();
      } else text = String(fd.get('texto') ?? '');
      if (!text.trim()) return fail(400, { error: 'Escolha um arquivo CSV ou cole o conteúdo.' });
      const preview = await previewImport(ctx, text);
      return { preview, csv: text };
    });
  },
  /** Passo 2: refaz a conferência no servidor e grava tudo numa transação. */
  confirmar: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const ctx = await getOwnerCtx(event);
      const r = await commitImport(ctx, f.csv ?? '');
      return { imported: r };
    });
  },
};
