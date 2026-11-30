import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from './ui/button';
import { Card, CardBody, CardHeader } from './ui/card';
import { ConfirmDialog } from './ui/confirm-dialog';
import { Input, Label, Select, Textarea } from './ui/field';
import { Modal } from './ui/modal';
import { DataTable, Pagination, type Column } from './ui/table';
import { useToast } from './ui/toast';
import { apiClient, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { ReactNode } from 'react';

export interface FieldOption {
  value: string;
  label: string;
}

export interface FormField {
  name: string;
  label: string;
  type?: 'text' | 'email' | 'password' | 'number' | 'date' | 'select' | 'textarea';
  required?: boolean;
  placeholder?: string;
  options?: FieldOption[];
  createOnly?: boolean;
  defaultValue?: string | number | boolean;
  fullWidth?: boolean;
}

interface ListResponse<T> {
  items: T[];
  meta: { page: number; perPage: number; total: number; totalPages: number };
}

interface CrudPageProps<T extends Record<string, unknown>> {
  title: string;
  description?: string;
  endpoint: string;
  entityLabel: string;
  columns: Column<T>[];
  fields: FormField[];
  permissions: { read: string; create: string; update: string; delete: string };
  searchable?: boolean;
  pageActions?: ReactNode;
  mapRowToForm?: (row: T) => Record<string, unknown>;
  buildPayload?: (values: Record<string, unknown>, editing: T | null) => Record<string, unknown>;
}

function defaultForm(fields: FormField[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const field of fields) {
    result[field.name] = field.defaultValue ?? (field.type === 'number' ? '' : '');
  }
  return result;
}

function toCsv<T extends Record<string, unknown>>(rows: T[], columns: Column<T>[]): string {
  const escape = (value: unknown) => {
    const text = value === null || value === undefined ? '' : String(value);
    return `"${text.replaceAll('"', '""')}"`;
  };
  const header = columns.map((column) => escape(column.label)).join(',');
  const body = rows.map((row) =>
    columns
      .map((column) => escape(column.render ? (column.render(row) as string) : row[column.key]))
      .join(','),
  );
  return [header, ...body].join('\r\n');
}

export function CrudPage<T extends Record<string, unknown>>({
  title,
  description,
  endpoint,
  entityLabel,
  columns,
  fields,
  permissions,
  searchable = true,
  pageActions,
  mapRowToForm,
  buildPayload,
}: CrudPageProps<T>) {
  const { can } = useAuth();
  const { toast } = useToast();
  const [rows, setRows] = useState<T[]>([]);
  const [meta, setMeta] = useState({ page: 1, perPage: 10, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [editing, setEditing] = useState<T | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, unknown>>(() => defaultForm(fields));
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<T | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [createdPassword, setCreatedPassword] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), perPage: '10' });
      if (search) params.set('search', search);
      const data = await apiClient.get<ListResponse<T>>(`${endpoint}?${params.toString()}`);
      setRows(data.items);
      setMeta(data.meta);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Gagal memuat data.';
      setError(message);
      toast(message, 'error');
    } finally {
      setLoading(false);
    }
  }, [endpoint, page, search, toast]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    setPage(1);
  }, [search]);

  const openCreate = () => {
    setEditing(null);
    setFormValues(defaultForm(fields));
    setFormOpen(true);
  };

  const openEdit = (row: T) => {
    setEditing(row);
    const mapped = mapRowToForm ? mapRowToForm(row) : {};
    const values = defaultForm(fields);
    for (const field of fields) {
      if (field.createOnly) continue;
      if (Object.prototype.hasOwnProperty.call(mapped, field.name)) {
        values[field.name] = mapped[field.name];
      } else if (Object.prototype.hasOwnProperty.call(row, field.name)) {
        values[field.name] = row[field.name];
      }
    }
    setFormValues(values);
    setFormOpen(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const payload = buildPayload ? buildPayload(formValues, editing) : formValues;
      const cleaned = Object.fromEntries(
        Object.entries(payload).filter(([, value]) => value !== '' && value !== undefined),
      );
      if (editing) {
        await apiClient.patch(`${endpoint}/${editing.id as string}`, cleaned);
        toast(`${entityLabel} berhasil diperbarui.`);
      } else {
        const created = await apiClient.post<Record<string, unknown>>(endpoint, cleaned);
        const password = created?.initialPassword;
        if (typeof password === 'string') setCreatedPassword(password);
        toast(`${entityLabel} berhasil dibuat.`);
      }
      setFormOpen(false);
      setRefreshKey((key) => key + 1);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Gagal menyimpan data.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      await apiClient.delete(`${endpoint}/${deleting.id as string}`);
      toast(`${entityLabel} berhasil dihapus.`);
      setDeleting(null);
      setRefreshKey((key) => key + 1);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Gagal menghapus data.', 'error');
    } finally {
      setDeleteLoading(false);
    }
  };

  const exportCsv = () => {
    const blob = new Blob([`\uFEFF${toCsv(rows, columns)}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${endpoint.replaceAll('/', '-').slice(1)}-${Date.now()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast('Data halaman ini diekspor ke CSV.');
  };

  const visibleFields = useMemo(
    () => fields.filter((field) => !editing || !field.createOnly),
    [fields, editing],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{title}</h1>
          {description ? <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{description}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {pageActions}
          <Button variant="outline" size="md" onClick={() => setRefreshKey((key) => key + 1)}>
            <RefreshCw className="h-4 w-4" /> Muat ulang
          </Button>
          <Button variant="outline" size="md" onClick={exportCsv} disabled={rows.length === 0}>
            <Download className="h-4 w-4" /> CSV
          </Button>
          {can(permissions.create) ? (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" /> Tambah {entityLabel}
            </Button>
          ) : null}
        </div>
      </div>

      <Card>
        <CardHeader
          title={`Daftar ${title}`}
          description={error ?? `${meta.total} data tersimpan`}
          action={
            searchable ? (
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={`Cari ${entityLabel.toLowerCase()}...`}
                className="h-9 w-full sm:w-64"
                aria-label={`Cari ${entityLabel}`}
              />
            ) : undefined
          }
        />
        <div className="border-t border-slate-100 dark:border-slate-800">
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => String(row.id)}
            loading={loading}
            actions={(row) => (
              <div className="flex justify-end gap-1">
                {can(permissions.update) ? (
                  <Button variant="ghost" size="icon" onClick={() => openEdit(row)} title="Ubah">
                    <Pencil className="h-4 w-4" />
                  </Button>
                ) : null}
                {can(permissions.delete) ? (
                  <Button variant="ghost" size="icon" onClick={() => setDeleting(row)} title="Hapus">
                    <Trash2 className="h-4 w-4 text-rose-500" />
                  </Button>
                ) : null}
              </div>
            )}
          />
        </div>
        <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onPageChange={setPage} />
      </Card>

      <Modal
        open={formOpen}
        title={editing ? `Ubah ${entityLabel}` : `Tambah ${entityLabel}`}
        description="Semua field bertanda * wajib diisi."
        onClose={() => setFormOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
              Batal
            </Button>
            <Button onClick={() => void save()} loading={saving}>
              Simpan
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {visibleFields.map((field) => (
            <div key={field.name} className={field.fullWidth || field.type === 'textarea' ? 'sm:col-span-2' : ''}>
              <Label htmlFor={field.name} required={field.required}>
                {field.label}
              </Label>
              {field.type === 'select' ? (
                <Select
                  id={field.name}
                  value={String(formValues[field.name] ?? '')}
                  onChange={(event) => setFormValues((values) => ({ ...values, [field.name]: event.target.value }))}
                >
                  <option value="">— Pilih —</option>
                  {field.options?.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              ) : field.type === 'textarea' ? (
                <Textarea
                  id={field.name}
                  value={String(formValues[field.name] ?? '')}
                  placeholder={field.placeholder}
                  onChange={(event) => setFormValues((values) => ({ ...values, [field.name]: event.target.value }))}
                />
              ) : (
                <Input
                  id={field.name}
                  type={field.type}
                  value={String(formValues[field.name] ?? '')}
                  placeholder={field.placeholder}
                  onChange={(event) =>
                    setFormValues((values) => ({
                      ...values,
                      [field.name]: field.type === 'number' ? Number(event.target.value) : event.target.value,
                    }))
                  }
                />
              )}
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        open={Boolean(createdPassword)}
        title="Password awal akun"
        description="Simpan password ini dan berikan kepada pengguna. Password wajib diganti saat login pertama."
        onClose={() => setCreatedPassword(null)}
        footer={
          <Button onClick={() => setCreatedPassword(null)}>Sudah disimpan</Button>
        }
      >
        <div className="rounded-lg bg-slate-100 p-4 text-center font-mono text-lg font-bold tracking-wider text-slate-900 dark:bg-slate-800 dark:text-white">
          {createdPassword}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title={`Hapus ${entityLabel}`}
        message={`Data ${entityLabel.toLowerCase()} akan dinonaktifkan/dihapus. Tindakan ini dicatat dalam audit log.`}
        loading={deleteLoading}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
