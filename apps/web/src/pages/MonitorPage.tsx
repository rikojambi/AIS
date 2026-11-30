import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Activity, Check, Loader2, RefreshCw, Square } from 'lucide-react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { Input, Label, Select } from '../components/ui/field';
import { Modal } from '../components/ui/modal';
import { DataTable } from '../components/ui/table';
import { useToast } from '../components/ui/toast';
import { apiClient, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRealtime } from '../lib/realtime';
import { formatDateTime } from '../lib/utils';

type Row = Record<string, unknown>;
const text = (value: unknown) => (value === null || value === undefined ? '' : String(value));

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Permintaan gagal.';
}

function toneForStatus(value: unknown): 'success' | 'warning' | 'danger' | 'neutral' | 'info' {
  const status = text(value);
  if (status === 'active') return 'success';
  if (status === 'disconnected') return 'warning';
  if (status === 'terminated') return 'danger';
  if (status === 'finished') return 'neutral';
  return 'info';
}

function toneForLevel(value: unknown): 'success' | 'warning' | 'danger' | 'info' {
  const level = text(value);
  if (level === 'review') return 'danger';
  if (level === 'unusual') return 'warning';
  if (level === 'attention') return 'info';
  return 'success';
}

export function MonitorPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const enabled = can('exam:monitor');
  const [assessments, setAssessments] = useState<Row[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [sessions, setSessions] = useState<Row[]>([]);
  const [warnings, setWarnings] = useState<Row[]>([]);
  const [events, setEvents] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [live, setLive] = useState(false);
  const [lastUpdate, setLastUpdate] = useState('');
  const [terminateTarget, setTerminateTarget] = useState<Row | null>(null);
  const [reason, setReason] = useState('Pelanggaran aturan ujian terdeteksi.');
  const refreshLock = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void apiClient
      .get<{ items: Row[] }>('/assessments?page=1&perPage=200')
      .then((data) => {
        if (!active) return;
        const published = data.items.filter((row) => Boolean(row.isPublished));
        setAssessments(published);
        setSelectedId((current) => (published.some((row) => text(row.id) === current) ? current : text(published[0]?.id)));
      })
      .catch((error) => toast(messageOf(error), 'error'));
    return () => {
      active = false;
    };
  }, [enabled, toast]);

  const refresh = useCallback(
    async (showLoading = false) => {
      if (!enabled || !selectedId) return;
      if (showLoading) setLoading(true);
      try {
        const [sessionRows, warningRows, eventRows] = await Promise.all([
          apiClient.get<Row[]>(`/assessments/${selectedId}/monitor`),
          apiClient.get<Row[]>(`/assessments/${selectedId}/warnings`),
          apiClient.get<Row[]>(`/assessments/${selectedId}/events`),
        ]);
        setSessions(sessionRows);
        setWarnings(warningRows);
        setEvents(eventRows.slice(0, 40));
        setLastUpdate(new Date().toLocaleTimeString('id-ID'));
      } catch (error) {
        toast(messageOf(error), 'error');
      } finally {
        setLoading(false);
      }
    },
    [enabled, selectedId, toast],
  );

  useEffect(() => {
    void refresh(true);
  }, [refresh]);

  useRealtime(
    (message) => {
      if (message.type === 'ready') {
        setLive(true);
        return;
      }
      if (message.type === 'pong') return;
      if (message.type === 'exam:heartbeat') {
        setLive(true);
        return;
      }
      if (!message.type.startsWith('exam:')) return;
      setLive(true);
      const now = Date.now();
      if (now - refreshLock.current < 800) return;
      refreshLock.current = now;
      void refresh();
    },
    enabled,
  );

  const acknowledge = useCallback(
    async (warningId: string) => {
      try {
        await apiClient.post(`/exam-warnings/${warningId}/acknowledge`, {});
        toast('Peringatan ditandai sudah ditangani.');
        void refresh();
      } catch (error) {
        toast(messageOf(error), 'error');
      }
    },
    [refresh, toast],
  );

  const terminate = useCallback(async () => {
    if (!terminateTarget || !selectedId) return;
    try {
      await apiClient.post(`/assessments/${selectedId}/sessions/${text(terminateTarget.sessionId)}/terminate`, { reason });
      toast('Sesi ujian dihentikan dan jawaban tersimpan.');
      setTerminateTarget(null);
      void refresh(true);
    } catch (error) {
      toast(messageOf(error), 'error');
    }
  }, [reason, refresh, selectedId, terminateTarget, toast]);

  if (!enabled) {
    return (
      <Card>
        <CardHeader title="Pengawasan Ujian" description="Halaman ini hanya untuk pengawas dan guru." />
        <CardBody>
          <p className="text-sm text-slate-600 dark:text-slate-300">Akun Anda tidak memiliki izin memantau ujian.</p>
        </CardBody>
      </Card>
    );
  }

  const sessionColumns: Array<{ key: string; label: string; render?: (row: Row) => ReactNode }> = [
    {
      key: 'student',
      label: 'Siswa',
      render: (row) => (
        <div>
          <p className="font-medium">{text(row.studentName) || text(row.username) || '-'}</p>
          <p className="text-[11px] text-slate-500">{text(row.className) || '-'}</p>
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={toneForStatus(row.status)}>{text(row.status)}</Badge>
          <Badge tone={toneForStatus(row.connection)}>{text(row.connection)}</Badge>
        </div>
      ),
    },
    { key: 'answered', label: 'Terjawab', render: (row) => `${text(row.answered)} soal` },
    {
      key: 'warnings',
      label: 'Peringatan',
      render: (row) =>
        Number(row.unacknowledgedWarnings ?? 0) > 0 ? (
          <Badge tone="warning">{text(row.unacknowledgedWarnings)} belum ditangani</Badge>
        ) : (
          <span className="text-xs text-slate-400">-</span>
        ),
    },
    { key: 'lastSeenAt', label: 'Terakhir aktif', render: (row) => <span className="text-xs">{formatDateTime(text(row.lastSeenAt))}</span> },
    {
      key: 'device',
      label: 'Perangkat',
      render: (row) => {
        const device = row.device as Record<string, unknown>;
        return <span className="text-xs">{text(device?.browser ?? device?.userAgent ?? row.ip ?? '-').slice(0, 48)}</span>;
      },
    },
  ];

  const warningColumns: Array<{ key: string; label: string; render?: (row: Row) => ReactNode }> = [
    { key: 'createdAt', label: 'Waktu', render: (row) => <span className="text-xs">{formatDateTime(text(row.createdAt))}</span> },
    {
      key: 'student',
      label: 'Siswa',
      render: (row) => text(row.studentName) || text(row.username) || '-',
    },
    { key: 'level', label: 'Level', render: (row) => <Badge tone={toneForLevel(row.level)}>{text(row.level)}</Badge> },
    { key: 'ruleCode', label: 'Aturan', render: (row) => <span className="font-mono text-[11px]">{text(row.ruleCode)}</span> },
    { key: 'message', label: 'Keterangan' },
    {
      key: 'acknowledgedAt',
      label: 'Status',
      render: (row) =>
        row.acknowledgedAt ? (
          <Badge tone="success">Ditangani</Badge>
        ) : (
          <Button size="sm" variant="outline" onClick={() => void acknowledge(text(row.id))}>
            <Check className="h-3 w-3" /> Tangani
          </Button>
        ),
    },
  ];

  const eventColumns: Array<{ key: string; label: string; render?: (row: Row) => ReactNode }> = [
    { key: 'createdAt', label: 'Waktu', render: (row) => <span className="text-xs">{formatDateTime(text(row.createdAt))}</span> },
    { key: 'eventType', label: 'Event', render: (row) => <span className="font-mono text-[11px]">{text(row.eventType)}</span> },
    { key: 'sessionId', label: 'Sesi', render: (row) => <span className="font-mono text-[11px]">{text(row.sessionId).slice(0, 8)}</span> },
    { key: 'payload', label: 'Detail', render: (row) => <span className="text-xs">{JSON.stringify(row.payload ?? {}).slice(0, 120)}</span> },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Pengawasan Ujian</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Pantau sesi, integritas browser, dan peringatan secara langsung.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={live ? 'success' : 'warning'}>
            <Activity className="mr-1 h-3 w-3" /> {live ? 'Realtime aktif' : 'Menghubungkan...'}
          </Badge>
          {lastUpdate ? <span className="text-xs text-slate-400">Diperbarui {lastUpdate}</span> : null}
        </div>
      </div>

      <Card>
        <CardBody className="flex flex-wrap items-end gap-3">
          <div className="min-w-[260px] flex-1">
            <Label>Asesmen yang dipantau</Label>
            <Select value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
              {assessments.length ? (
                assessments.map((row) => (
                  <option key={text(row.id)} value={text(row.id)}>{text(row.name)}</option>
                ))
              ) : (
                <option value="">Belum ada asesmen terbit</option>
              )}
            </Select>
          </div>
          <Button variant="outline" disabled={!selectedId || loading} onClick={() => void refresh(true)}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Segarkan
          </Button>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Sesi peserta" description="Status koneksi dan progres jawaban peserta." />
        <div className="border-t border-slate-100 dark:border-slate-800">
          <DataTable
            columns={sessionColumns}
            rows={sessions}
            rowKey={(row) => text(row.sessionId)}
            loading={loading}
            emptyMessage="Belum ada sesi ujian untuk asesmen ini."
            actions={(row) =>
              text(row.status) === 'active' ? (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setTerminateTarget(row);
                    setReason('Pelanggaran aturan ujian terdeteksi.');
                  }}
                >
                  <Square className="h-3 w-3" /> Hentikan
                </Button>
              ) : null
            }
          />
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Peringatan integritas"
          description="Event browser berisiko yang berubah menjadi peringatan pengawas."
          action={<Badge tone={warnings.some((row) => !row.acknowledgedAt) ? 'warning' : 'success'}>{warnings.length} peringatan</Badge>}
        />
        <div className="border-t border-slate-100 dark:border-slate-800">
          <DataTable
            columns={warningColumns}
            rows={warnings}
            rowKey={(row) => text(row.id)}
            emptyMessage="Belum ada peringatan integritas."
          />
        </div>
      </Card>

      <Card>
        <CardHeader title="Riwayat event terbaru" description="40 event terakhir dari semua sesi asesmen ini." />
        <div className="border-t border-slate-100 dark:border-slate-800">
          <DataTable columns={eventColumns} rows={events} rowKey={(row) => text(row.id)} emptyMessage="Belum ada event." />
        </div>
      </Card>

      <Modal
        open={Boolean(terminateTarget)}
        title="Hentikan sesi ujian"
        description="Jawaban yang sudah tersimpan tetap dinilai, tetapi siswa tidak dapat melanjutkan ujian."
        onClose={() => setTerminateTarget(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setTerminateTarget(null)}>Batal</Button>
            <Button variant="danger" onClick={() => void terminate()}>Hentikan sesi</Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Siswa: {text(terminateTarget?.studentName) || text(terminateTarget?.username) || '-'}
          </p>
          <div>
            <Label required>Alasan</Label>
            <Input value={reason} onChange={(event) => setReason(event.target.value)} />
          </div>
        </div>
      </Modal>
    </div>
  );
}
