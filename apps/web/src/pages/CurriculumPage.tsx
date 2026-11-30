import { useEffect, useState } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { CrudPage, type FormField } from '../components/CrudPage';
import { useToast } from '../components/ui/toast';
import { apiClient } from '../lib/api';
import { useOptions } from '../lib/options';

type Row = Record<string, unknown>;

const perm = {
  read: 'curriculum:read',
  create: 'curriculum:create',
  update: 'curriculum:update',
  delete: 'curriculum:delete',
};

const boolOptions = [
  { value: 'true', label: 'Aktif' },
  { value: 'false', label: 'Tidak aktif' },
];
const cognitiveOptions = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'].map((value) => ({ value, label: value }));
const toBool = (value: unknown) => value === true || value === 'true';

function CpTab() {
  const curricula = useOptions<Row>('/curricula', 'name');
  const phases = useOptions<Row>('/phases', 'name');
  const subjects = useOptions<Row>('/subjects', 'name');
  const fields: FormField[] = [
    { name: 'curriculumId', label: 'Kurikulum', type: 'select', required: true, options: curricula },
    { name: 'phaseId', label: 'Fase', type: 'select', options: phases },
    { name: 'subjectId', label: 'Mata pelajaran', type: 'select', required: true, options: subjects },
    { name: 'code', label: 'Kode CP', required: true },
    { name: 'description', label: 'Deskripsi CP', type: 'textarea', required: true, fullWidth: true },
    { name: 'competencies', label: 'Kompetensi', type: 'textarea', fullWidth: true },
    { name: 'isActive', label: 'Status', type: 'select', defaultValue: 'true', options: boolOptions },
  ];
  return (
    <CrudPage<Row>
      title="Capaian Pembelajaran"
      description="Kelola CP per fase dan mata pelajaran."
      endpoint="/learning-outcomes"
      entityLabel="CP"
      permissions={perm}
      columns={[
        { key: 'code', label: 'Kode CP' },
        { key: 'description', label: 'Deskripsi', render: (row) => <span className="line-clamp-1">{String(row.description ?? '')}</span> },
        { key: 'phaseId', label: 'Fase', render: (row) => phases.find((p) => p.value === row.phaseId)?.label ?? '-' },
        { key: 'subjectId', label: 'Mapel', render: (row) => subjects.find((s) => s.value === row.subjectId)?.label ?? '-' },
      ]}
      fields={fields}
      buildPayload={(values) => ({ ...values, isActive: toBool(values.isActive) })}
    />
  );
}

function TpTab() {
  const cps = useOptions<Row>('/learning-outcomes', 'code');
  const fields: FormField[] = [
    { name: 'cpId', label: 'Capaian Pembelajaran', type: 'select', required: true, options: cps },
    { name: 'code', label: 'Kode TP', required: true },
    { name: 'description', label: 'Deskripsi TP', type: 'textarea', required: true, fullWidth: true },
    { name: 'material', label: 'Materi', type: 'textarea', fullWidth: true },
    { name: 'indicator', label: 'Indikator ketercapaian', type: 'textarea', fullWidth: true },
    { name: 'criteria', label: 'Kriteria ketercapaian', type: 'textarea', fullWidth: true },
    { name: 'competency', label: 'Kompetensi yang diukur', type: 'textarea', fullWidth: true },
    { name: 'cognitiveLevel', label: 'Level kognitif', type: 'select', options: cognitiveOptions },
    { name: 'isActive', label: 'Status', type: 'select', defaultValue: 'true', options: boolOptions },
  ];
  return (
    <CrudPage<Row>
      title="Tujuan Pembelajaran"
      description="Setiap soal nantinya wajib terhubung ke TP."
      endpoint="/learning-objectives"
      entityLabel="TP"
      permissions={perm}
      columns={[
        { key: 'code', label: 'Kode TP' },
        { key: 'description', label: 'Deskripsi', render: (row) => <span className="line-clamp-1">{String(row.description ?? '')}</span> },
        { key: 'cpId', label: 'CP', render: (row) => cps.find((cp) => cp.value === row.cpId)?.label ?? '-' },
        { key: 'cognitiveLevel', label: 'Level', render: (row) => <Badge tone="brand">{String(row.cognitiveLevel ?? '-')}</Badge> },
      ]}
      fields={fields}
      buildPayload={(values) => ({ ...values, isActive: toBool(values.isActive) })}
    />
  );
}

function MaterialTab() {
  const subjects = useOptions<Row>('/subjects', 'name');
  const fields: FormField[] = [
    { name: 'subjectId', label: 'Mata pelajaran', type: 'select', required: true, options: subjects },
    { name: 'code', label: 'Kode materi' },
    { name: 'name', label: 'Nama materi', required: true },
    { name: 'description', label: 'Deskripsi', type: 'textarea', fullWidth: true },
    { name: 'orderIndex', label: 'Urutan', type: 'number', defaultValue: 0 },
  ];
  return (
    <CrudPage<Row>
      title="Materi"
      description="Materi pembelajaran yang dipetakan ke TP."
      endpoint="/materials"
      entityLabel="Materi"
      permissions={perm}
      columns={[
        { key: 'code', label: 'Kode' },
        { key: 'name', label: 'Materi' },
        { key: 'subjectId', label: 'Mapel', render: (row) => subjects.find((s) => s.value === row.subjectId)?.label ?? '-' },
      ]}
      fields={fields}
    />
  );
}

function IndicatorTab() {
  const tps = useOptions<Row>('/learning-objectives', 'code');
  const fields: FormField[] = [
    { name: 'tpId', label: 'Tujuan Pembelajaran', type: 'select', required: true, options: tps },
    { name: 'code', label: 'Kode indikator', required: true },
    { name: 'description', label: 'Deskripsi indikator', type: 'textarea', required: true, fullWidth: true },
    { name: 'cognitiveLevel', label: 'Level kognitif', type: 'select', options: cognitiveOptions },
    { name: 'isActive', label: 'Status', type: 'select', defaultValue: 'true', options: boolOptions },
  ];
  return (
    <CrudPage<Row>
      title="Indikator Soal"
      description="Indikator turunan TP untuk menyusun soal."
      endpoint="/question-indicators"
      entityLabel="Indikator"
      permissions={perm}
      columns={[
        { key: 'code', label: 'Kode' },
        { key: 'description', label: 'Indikator' },
        { key: 'tpId', label: 'TP', render: (row) => tps.find((tp) => tp.value === row.tpId)?.label ?? '-' },
        { key: 'cognitiveLevel', label: 'Level', render: (row) => String(row.cognitiveLevel ?? '-') },
      ]}
      fields={fields}
      buildPayload={(values) => ({ ...values, isActive: toBool(values.isActive) })}
    />
  );
}

interface CurriculumMap {
  curricula: Row[];
  phases: Row[];
  subjects: Row[];
  outcomes: Row[];
  objectives: Row[];
  materials: Row[];
  indicators: Row[];
  tpMaterials: Array<{ tpId: string; materialId: string }>;
}

function MapTab() {
  const [map, setMap] = useState<CurriculumMap | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    void apiClient
      .get<CurriculumMap>('/curriculum/map')
      .then(setMap)
      .catch((error: unknown) => toast(error instanceof Error ? error.message : 'Gagal memuat peta kurikulum.', 'error'));
  }, [toast]);

  const label = (list: Row[] | undefined, id: unknown, key = 'name'): string =>
    String(list?.find((item) => item.id === id)?.[key] ?? id ?? '-');

  return (
    <Card>
      <CardHeader title="Peta Keterkaitan" description="CP → TP → Indikator → Soal → Hasil Asesmen" />
      <CardBody className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            ['Kurikulum', map?.curricula.length ?? 0],
            ['Capaian Pembelajaran', map?.outcomes.length ?? 0],
            ['Tujuan Pembelajaran', map?.objectives.length ?? 0],
          ].map(([name, value]) => (
            <div key={String(name)} className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400">{name}</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-white">{value}</p>
            </div>
          ))}
        </div>
        <div className="space-y-3">
          {map?.outcomes.map((cp) => {
            const objectives = map.objectives.filter((tp) => tp.cpId === cp.id);
            return (
              <div key={String(cp.id)} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Badge tone="brand">{String(cp.code)}</Badge>
                  <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {label(map.curricula, cp.curriculumId)} · {label(map.subjects, cp.subjectId)}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{String(cp.description)}</p>
                <div className="mt-3 space-y-2 pl-3">
                  {objectives.length ? (
                    objectives.map((tp) => (
                      <div key={String(tp.id)} className="border-l-2 border-brand-200 pl-3 dark:border-brand-800">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-brand-700 dark:text-brand-300">{String(tp.code)}</span>
                          <span className="text-xs text-slate-600 dark:text-slate-300">{String(tp.description)}</span>
                          {tp.cognitiveLevel ? <Badge>{String(tp.cognitiveLevel)}</Badge> : null}
                        </div>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {map.indicators.filter((i) => i.tpId === tp.id).length} indikator ·{' '}
                          {map.tpMaterials.filter((m) => m.tpId === tp.id).length} materi
                        </p>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs italic text-slate-400">Belum ada TP pada CP ini.</p>
                  )}
                </div>
              </div>
            );
          })}
          {!map?.outcomes.length ? <p className="text-sm text-slate-500">Belum ada Capaian Pembelajaran.</p> : null}
        </div>
      </CardBody>
    </Card>
  );
}

type TabKey = 'cp' | 'tp' | 'material' | 'indicator' | 'map';
const tabs: Array<{ key: TabKey; label: string }> = [
  { key: 'cp', label: 'Capaian Pembelajaran' },
  { key: 'tp', label: 'Tujuan Pembelajaran' },
  { key: 'material', label: 'Materi' },
  { key: 'indicator', label: 'Indikator' },
  { key: 'map', label: 'Peta Keterkaitan' },
];

export function CurriculumPage() {
  const [tab, setTab] = useState<TabKey>('cp');
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Kurikulum & Pembelajaran</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Kelola CP, TP, materi, dan indikator sesuai Kurikulum Merdeka.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {tabs.map((item) => (
          <Button key={item.key} variant={tab === item.key ? 'primary' : 'outline'} onClick={() => setTab(item.key)}>
            {item.label}
          </Button>
        ))}
      </div>
      {tab === 'cp' ? <CpTab /> : null}
      {tab === 'tp' ? <TpTab /> : null}
      {tab === 'material' ? <MaterialTab /> : null}
      {tab === 'indicator' ? <IndicatorTab /> : null}
      {tab === 'map' ? <MapTab /> : null}
    </div>
  );
}
