import { useEffect, useState } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { Input } from '../components/ui/field';
import { Modal } from '../components/ui/modal';
import { DataTable, Pagination } from '../components/ui/table';
import { apiClient } from '../lib/api';
import { formatDateTime } from '../lib/utils';
import type { ReactNode } from 'react';

type Row = Record<string, unknown>;

export function AuditLogsPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [detail, setDetail] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), perPage: '15' });
    if (action) params.set('action', action);
    void apiClient
      .get<{ items: Row[]; meta: { page: number; totalPages: number; total: number } }>(`/audit-logs?${params}`)
      .then((data) => {
        if (!active) return;
        setRows(data.items);
        setMeta(data.meta);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, action]);

  const columns = [
    { key: 'createdAt', label: 'Waktu', render: (row: Row) => <span className="text-xs">{formatDateTime(String(row.createdAt ?? ''))}</span> },
    { key: 'actorUsername', label: 'Aktorn', render: (row: Row) => String(row.actorUsername ?? 'sistem') },
    {
      key: 'action',
      label: 'Aksi',
      render: (row: Row) => <Badge tone={String(row.action).includes('delete') ? 'danger' : 'info'}>{String(row.action)}</Badge>,
    },
    { key: 'entity', label: 'Entitas' },
    { key: 'entityId', label: 'ID Entitas', render: (row: Row) => <span className="font-mono text-[11px]">{String(row.entityId ?? '-')}</span> },
  ] as Array<{ key: string; label: string; render?: (row: Row) => ReactNode }>;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Audit Log</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Semua tindakan penting dicatat untuk akuntabilitas.
        </p>
      </div>
      <Card>
        <CardHeader
          title="Riwayat aktivitas"
          description={`${meta.total} kejadian tercatat`}
          action={
            <Input
              value={action}
              onChange={(event) => {
                setAction(event.target.value);
                setPage(1);
              }}
              placeholder="Filter aksi, mis. student:create"
              className="h-9 w-full sm:w-72"
            />
          }
        />
        <div className="border-t border-slate-100 dark:border-slate-800">
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => String(row.id)}
            loading={loading}
            emptyMessage="Belum ada aktivitas."
            actions={(row) => (
              <Button size="sm" variant="outline" onClick={() => setDetail(row)}>Detail</Button>
            )}
          />
        </div>
        <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onPageChange={setPage} />
      </Card>
      <div className="flex justify-end">
        <Button
          variant="outline"
          onClick={() => {
            const cell = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;
            const header = ['waktu', 'aktor', 'aksi', 'entitas', 'id_entitas', 'ip', 'user_agent', 'sebelum', 'sesudah'];
            const lines = rows.map((row) =>
              [
                row.createdAt,
                row.actorUsername,
                row.action,
                row.entity,
                row.entityId,
                row.ip,
                row.userAgent,
                JSON.stringify(row.before ?? null),
                JSON.stringify(row.after ?? null),
              ]
                .map(cell)
                .join(','),
            );
            const csv = [header.join(','), ...lines].join('\r\n');
            const link = document.createElement('a');
            link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
            link.download = `audit-log-${Date.now()}.csv`;
            link.click();
          }}
          disabled={!rows.length}
        >
          Ekspor halaman ini (CSV)
        </Button>
      </div>
      <Modal
        open={Boolean(detail)}
        title="Detail audit"
        description={detail ? formatDateTime(String(detail.createdAt ?? '')) : undefined}
        onClose={() => setDetail(null)}
      >
        {detail ? (
          <div className="space-y-3 text-sm">
            <div className="grid gap-2 sm:grid-cols-2">
              <p><span className="text-slate-500">Aktor:</span> {String(detail.actorUsername ?? 'sistem')}</p>
              <p><span className="text-slate-500">Aksi:</span> {String(detail.action ?? '-')}</p>
              <p><span className="text-slate-500">Entitas:</span> {String(detail.entity ?? '-')}</p>
              <p><span className="text-slate-500">IP:</span> {String(detail.ip ?? '-')}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500">User agent</p>
              <p className="break-all text-xs">{String(detail.userAgent ?? '-')}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500">Sebelum</p>
              <pre className="max-h-40 overflow-auto rounded-lg bg-slate-50 p-3 text-[11px] dark:bg-slate-800">{JSON.stringify(detail.before ?? null, null, 2)}</pre>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500">Sesudah</p>
              <pre className="max-h-40 overflow-auto rounded-lg bg-slate-50 p-3 text-[11px] dark:bg-slate-800">{JSON.stringify(detail.after ?? null, null, 2)}</pre>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
