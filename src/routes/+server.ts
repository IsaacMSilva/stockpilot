import { redirect } from '@sveltejs/kit';

export const GET = ({ locals }) => {
  redirect(303, locals.user ? '/caixa' : '/entrar');
};
