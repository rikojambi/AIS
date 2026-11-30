import type { FastifyInstance } from 'fastify';
import { validate } from '../../errors.js';
import { requireAuth, requirePermission } from '../../middleware/rbac.js';
import { audit } from '../../services/audit.js';
import { ctxOf } from '../../types.js';
import { reportQuerySchema } from './schemas.js';
import { buildReportData, generateReport } from './service.js';

const contentType = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const;

const extension = { pdf: 'pdf', xlsx: 'xlsx', csv: 'csv', docx: 'docx' } as const;

export async function registerReportRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/reports/export', { preHandler: [requireAuth, requirePermission('report:export')] }, async (request, reply) => {
    const ctx = ctxOf(request);
    const input = validate(reportQuerySchema, request.query ?? {});
    const data = await buildReportData(ctx, input);
    const file = await generateReport(input, data);
    const stamp = new Date(data.generatedAt).toISOString().replace(/[:.]/g, '-');
    const filename = `laporan-ais-${input.format}-${stamp}.${extension[input.format]}`;

    await audit({
      ctx,
      request,
      action: 'report:export',
      entity: 'report',
      after: {
        format: input.format,
        schoolId: data.school.id,
        assessmentId: input.assessmentId ?? null,
        rows: data.results.length,
      },
    });

    reply.header('Content-Disposition', `attachment; filename="${filename}"`);
    reply.type(contentType[input.format]);
    return file;
  });
}
