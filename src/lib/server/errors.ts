/** Erro previsto: a mensagem é segura para mostrar à pessoa (em português, sem detalhes internos). */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly headers?: Record<string, string>,
    readonly data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Não encontrado.') => new AppError(404, 'not_found', what);
export const forbidden = (msg = 'Você não tem permissão para isso.') => new AppError(403, 'forbidden', msg);
export const conflict = (msg: string, data?: Record<string, unknown>) => new AppError(409, 'conflict', msg, undefined, data);
export const invalid = (msg: string, data?: Record<string, unknown>) => new AppError(400, 'invalid', msg, undefined, data);
