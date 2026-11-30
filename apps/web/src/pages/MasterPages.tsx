import { Badge } from '../components/ui/badge';
import { CrudPage, type FormField } from '../components/CrudPage';
import { useOptions } from '../lib/options';
import { formatDate } from '../lib/utils';

type Row = Record<string, unknown>;

const boolOptions = [
  { value: 'true', label: 'Aktif' },
  { value: 'false', label: 'Tidak aktif' },
];

function toBool(value: unknown): boolean {
  return value === true || value === 'true';
}

function activeColumn() {
  return {
    key: 'isActive',
    label: 'Status',
    render: (row: Row) => (
      <Badge tone={toBool(row.isActive) ? 'success' : 'neutral'}>
        {toBool(row.isActive) ? 'Aktif' : 'Nonaktif'}
      </Badge>
    ),
  };
}

const masterPerm = {
  read: 'master:read',
  create: 'master:create',
  update: 'master:update',
  delete: 'master:delete',
};
const userPerm = {
  read: 'user:read',
  create: 'user:create',
  update: 'user:update',
  delete: 'user:delete',
};

export function SchoolsPage() {
  const fields: FormField[] = [
    { name: 'name', label: 'Nama sekolah', required: true },
    { name: 'npsn', label: 'NPSN' },
    { name: 'city', label: 'Kota' },
    { name: 'province', label: 'Provinsi' },
    { name: 'address', label: 'Alamat', type: 'textarea', fullWidth: true },
    { name: 'phone', label: 'Telepon' },
    { name: 'email', label: 'Email', type: 'email' },
    {
      name: 'plan',
      label: 'Mode lisensi',
      type: 'select',
      defaultValue: 'local',
      options: [
        { value: 'local', label: 'Lokal / LAN' },
        { value: 'online', label: 'Online' },
      ],
    },
    { name: 'isActive', label: 'Status', type: 'select', defaultValue: 'true', options: boolOptions },
  ];
  return (
    <CrudPage<Row>
      title="Sekolah"
      description="Kelola satuan pendidikan yang terdaftar dalam sistem."
      endpoint="/schools"
      entityLabel="Sekolah"
      permissions={{ read: 'school:read', create: 'school:create', update: 'school:update', delete: 'school:delete' }}
      columns={[
        { key: 'name', label: 'Nama sekolah' },
        { key: 'npsn', label: 'NPSN' },
        { key: 'city', label: 'Kota' },
        { key: 'plan', label: 'Mode', render: (row) => String(row.plan ?? '—').toUpperCase() },
        activeColumn(),
      ]}
      fields={fields}
      buildPayload={(values) => ({
        ...values,
        isActive: toBool(values.isActive),
      })}
    />
  );
}

export function AcademicYearsPage() {
  const fields: FormField[] = [
    { name: 'name', label: 'Nama tahun ajaran', required: true, placeholder: '2026/2027' },
    { name: 'startDate', label: 'Tanggal mulai', type: 'date', required: true },
    { name: 'endDate', label: 'Tanggal selesai', type: 'date', required: true },
    { name: 'isActive', label: 'Status', type: 'select', defaultValue: 'false', options: boolOptions },
  ];
  return (
    <CrudPage<Row>
      title="Tahun Pelajaran"
      description="Tentukan periode aktif tahun pelajaran sekolah."
      endpoint="/academic-years"
      entityLabel="Tahun pelajaran"
      permissions={masterPerm}
      columns={[
        { key: 'name', label: 'Tahun pelajaran' },
        { key: 'startDate', label: 'Mulai', render: (row) => formatDate(String(row.startDate ?? '')) },
        { key: 'endDate', label: 'Selesai', render: (row) => formatDate(String(row.endDate ?? '')) },
        activeColumn(),
      ]}
      fields={fields}
      buildPayload={(values) => ({ ...values, isActive: toBool(values.isActive) })}
    />
  );
}

export function SemestersPage() {
  const years = useOptions<Row>('/academic-years', 'name');
  const fields: FormField[] = [
    { name: 'academicYearId', label: 'Tahun pelajaran', type: 'select', required: true, options: years },
    {
      name: 'name',
      label: 'Semester',
      type: 'select',
      required: true,
      options: [
        { value: 'Ganjil', label: 'Ganjil' },
        { value: 'Genap', label: 'Genap' },
      ],
    },
    { name: 'startDate', label: 'Tanggal mulai', type: 'date', required: true },
    { name: 'endDate', label: 'Tanggal selesai', type: 'date', required: true },
    { name: 'isActive', label: 'Status', type: 'select', defaultValue: 'false', options: boolOptions },
  ];
  return (
    <CrudPage<Row>
      title="Semester"
      description="Atur semester ganjil dan genap pada setiap tahun pelajaran."
      endpoint="/semesters"
      entityLabel="Semester"
      permissions={masterPerm}
      columns={[
        { key: 'name', label: 'Semester' },
        { key: 'startDate', label: 'Mulai', render: (row) => formatDate(String(row.startDate ?? '')) },
        { key: 'endDate', label: 'Selesai', render: (row) => formatDate(String(row.endDate ?? '')) },
        activeColumn(),
      ]}
      fields={fields}
      buildPayload={(values) => ({ ...values, isActive: toBool(values.isActive) })}
    />
  );
}

export function DepartmentsPage() {
  const fields: FormField[] = [
    { name: 'code', label: 'Kode jurusan', required: true },
    { name: 'name', label: 'Nama jurusan', required: true },
    { name: 'description', label: 'Deskripsi', type: 'textarea', fullWidth: true },
    { name: 'isActive', label: 'Status', type: 'select', defaultValue: 'true', options: boolOptions },
  ];
  return (
    <CrudPage<Row>
      title="Jurusan"
      description="Kelola jurusan atau program keahlian."
      endpoint="/departments"
      entityLabel="Jurusan"
      permissions={masterPerm}
      columns={[
        { key: 'code', label: 'Kode' },
        { key: 'name', label: 'Nama jurusan' },
        activeColumn(),
      ]}
      fields={fields}
      buildPayload={(values) => ({ ...values, isActive: toBool(values.isActive) })}
    />
  );
}

export function SubjectsPage() {
  const departments = useOptions<Row>('/departments', 'name');
  const fields: FormField[] = [
    { name: 'code', label: 'Kode mapel', required: true },
    { name: 'name', label: 'Nama mata pelajaran', required: true },
    { name: 'departmentId', label: 'Jurusan (opsional)', type: 'select', options: departments },
    { name: 'description', label: 'Deskripsi', type: 'textarea', fullWidth: true },
    { name: 'isActive', label: 'Status', type: 'select', defaultValue: 'true', options: boolOptions },
  ];
  return (
    <CrudPage<Row>
      title="Mata Pelajaran"
      description="Kelola mata pelajaran yang digunakan dalam kurikulum dan asesmen."
      endpoint="/subjects"
      entityLabel="Mata pelajaran"
      permissions={masterPerm}
      columns={[
        { key: 'code', label: 'Kode' },
        { key: 'name', label: 'Mata pelajaran' },
        { key: 'departmentId', label: 'Jurusan', render: (row) => departments.find((d) => d.value === row.departmentId)?.label ?? 'Umum' },
        activeColumn(),
      ]}
      fields={fields}
      buildPayload={(values) => ({ ...values, isActive: toBool(values.isActive) })}
    />
  );
}

export function ClassesPage() {
  const years = useOptions<Row>('/academic-years', 'name');
  const departments = useOptions<Row>('/departments', 'name');
  const teachers = useOptions<Row>('/teachers', 'fullName');
  const fields: FormField[] = [
    { name: 'name', label: 'Nama kelas', required: true, placeholder: 'XII TKJ 1' },
    { name: 'gradeLevel', label: 'Tingkat', type: 'number', required: true, defaultValue: 10 },
    { name: 'academicYearId', label: 'Tahun pelajaran', type: 'select', required: true, options: years },
    { name: 'departmentId', label: 'Jurusan', type: 'select', options: departments },
    { name: 'homeroomTeacherId', label: 'Wali kelas', type: 'select', options: teachers },
    { name: 'room', label: 'Ruang' },
    { name: 'capacity', label: 'Kapasitas', type: 'number', defaultValue: 40 },
    { name: 'isActive', label: 'Status', type: 'select', defaultValue: 'true', options: boolOptions },
  ];
  return (
    <CrudPage<Row>
      title="Kelas"
      description="Kelola kelas, wali kelas, dan kapasitas ruang."
      endpoint="/classes"
      entityLabel="Kelas"
      permissions={masterPerm}
      columns={[
        { key: 'name', label: 'Kelas' },
        { key: 'gradeLevel', label: 'Tingkat' },
        { key: 'room', label: 'Ruang' },
        { key: 'capacity', label: 'Kapasitas' },
        activeColumn(),
      ]}
      fields={fields}
      buildPayload={(values) => ({ ...values, isActive: toBool(values.isActive) })}
    />
  );
}

export function StudentsPage() {
  const classes = useOptions<Row>('/classes', 'name');
  const fields: FormField[] = [
    { name: 'username', label: 'Username', required: true, createOnly: true },
    { name: 'fullName', label: 'Nama lengkap', required: true },
    { name: 'nisn', label: 'NISN', required: true },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'password', label: 'Password awal', type: 'password', createOnly: true, placeholder: 'Kosongkan untuk generate otomatis' },
    { name: 'classId', label: 'Kelas', type: 'select', options: classes },
    { name: 'enrollmentDate', label: 'Tanggal masuk', type: 'date' },
    {
      name: 'status',
      label: 'Status',
      type: 'select',
      defaultValue: 'active',
      options: [
        { value: 'active', label: 'Aktif' },
        { value: 'inactive', label: 'Tidak aktif' },
        { value: 'graduated', label: 'Lulus' },
      ],
    },
  ];
  return (
    <CrudPage<Row>
      title="Siswa"
      description="Kelola akun dan profil peserta didik."
      endpoint="/students"
      entityLabel="Siswa"
      permissions={userPerm}
      columns={[
        { key: 'fullName', label: 'Nama siswa' },
        { key: 'username', label: 'Username' },
        { key: 'nisn', label: 'NISN' },
        { key: 'className', label: 'Kelas', render: (row) => String(row.className ?? '-') },
        { key: 'isActive', label: 'Status', render: (row) => <Badge tone={toBool(row.isActive) ? 'success' : 'neutral'}>{toBool(row.isActive) ? 'Aktif' : 'Nonaktif'}</Badge> },
      ]}
      fields={fields}
    />
  );
}

export function TeachersPage() {
  const fields: FormField[] = [
    { name: 'username', label: 'Username', required: true, createOnly: true },
    { name: 'fullName', label: 'Nama lengkap', required: true },
    { name: 'nip', label: 'NIP' },
    { name: 'specialization', label: 'Keahlian' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'password', label: 'Password awal', type: 'password', createOnly: true, placeholder: 'Kosongkan untuk generate otomatis' },
    {
      name: 'status',
      label: 'Status',
      type: 'select',
      defaultValue: 'active',
      options: [
        { value: 'active', label: 'Aktif' },
        { value: 'inactive', label: 'Tidak aktif' },
      ],
    },
  ];
  return (
    <CrudPage<Row>
      title="Guru"
      description="Kelola akun guru dan data kependidikan."
      endpoint="/teachers"
      entityLabel="Guru"
      permissions={userPerm}
      columns={[
        { key: 'fullName', label: 'Nama guru' },
        { key: 'username', label: 'Username' },
        { key: 'nip', label: 'NIP' },
        { key: 'specialization', label: 'Keahlian' },
        { key: 'isActive', label: 'Status', render: (row) => <Badge tone={toBool(row.isActive) ? 'success' : 'neutral'}>{toBool(row.isActive) ? 'Aktif' : 'Nonaktif'}</Badge> },
      ]}
      fields={fields}
    />
  );
}
