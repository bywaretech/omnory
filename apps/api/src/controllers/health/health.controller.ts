import type { RequestContext } from '../../core/context.ts';
import { sendJson } from '../../core/http.ts';
import type { UnitOfWork } from '../../repositories/index.ts';
import type { MetricsService } from '../../services/metrics/metrics.service.ts';
import type { PlanService } from '../../services/plan/plan.service.ts';

export class HealthController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly plans: PlanService,
    private readonly metrics: MetricsService,
  ) {}

  health = async (ctx: RequestContext) => {
    await this.uow.ping();
    sendJson(ctx.res, 200, { ok: true });
  };

  listPlans = async (ctx: RequestContext) => {
    sendJson(ctx.res, 200, this.plans.list());
  };

  renderMetrics = async (ctx: RequestContext) => {
    const body = await this.metrics.render();
    ctx.res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' });
    ctx.res.end(body);
  };
}
