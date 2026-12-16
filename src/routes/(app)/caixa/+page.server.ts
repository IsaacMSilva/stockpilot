import { getCtx } from '#lib/server/event';
import { getSettings } from '#lib/server/people';
import { onboardingState, todayTotals } from '#lib/server/reports';

export const load = async (event) => {
  const ctx = await getCtx(event);
  const [onboarding, store, today] = await Promise.all([onboardingState(ctx), getSettings(ctx), todayTotals(ctx)]);
  return {
    onboarding,
    storeName: store.name,
    // null = sem limite (dono)
    maxDiscountBp: ctx.role === 'dono' ? null : store.maxDiscountBp,
    today,
  };
};
