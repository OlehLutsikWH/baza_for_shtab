'use client';
// Форми редагування для керівників «Бази»: робота, запчастина, витрата, дані авто, нове авто.
// Права перевіряє база (RLS, base_003): навіть якщо форму показано, без прав зміна не пройде.
import { useState, type FormEvent, type ReactNode } from 'react';
import { useBaseApi } from '../../lib/base/context';
import type { FinanceItem, Job, NewVehicle, Part, Vehicle, VehiclePatch } from '../../lib/base/types';

/** Порожній рядок → null. */
const txt = (s: string): string | null => (s.trim() === '' ? null : s.trim());
/** «19 600,50» → 19600.5; порожньо → null; не число → NaN. */
export function parseAmount(s: string): number | null {
  const t = s.replace(/\s|грн/g, '').replace(',', '.');
  return t === '' ? null : Number(t);
}
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function run(fn: () => Promise<void>) {
    setBusy(true); setErr(null);
    try { await fn(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }
  return { busy, err, setErr, run };
}

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={`base-field${wide ? ' base-field--wide' : ''}`}><span>{label}</span>{children}</label>;
}
function Select({ value, options, onChange, label }: { value: string; options: string[]; onChange: (v: string) => void; label: string }) {
  const opts = options.includes(value) || !value ? options : [value, ...options];
  return <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>{opts.map(o => <option key={o}>{o}</option>)}</select>;
}

function Actions({ busy, err, onCancel, onDelete, what }: { busy: boolean; err: string | null; onCancel: () => void; onDelete?: () => void; what: string }) {
  return (
    <div className="base-actions">
      <button type="submit" disabled={busy}>{busy ? 'Зберігаю…' : 'Зберегти'}</button>
      <button type="button" className="base-secondary" onClick={onCancel} disabled={busy}>Скасувати</button>
      {onDelete && <button type="button" className="base-danger" onClick={onDelete} disabled={busy}>Видалити {what}</button>}
      {err && <span role="alert" className="base-error">{err}</span>}
    </div>
  );
}

const confirmDelete = (what: string) =>
  typeof window === 'undefined' || window.confirm(`Видалити ${what}? Цю дію не можна скасувати.`);

// ---------------- Робота ----------------
export function JobForm({ job, statuses, onSaved, onDeleted, onCancel }: {
  job: Job; statuses: string[]; onSaved: (j: Job) => void; onDeleted: (id: number) => void; onCancel: () => void;
}) {
  const api = useBaseApi();
  const { busy, err, setErr, run } = useSubmit();
  const [f, setF] = useState({
    description: job.description ?? '', status: job.status, executor: job.executor ?? '', location: job.location ?? '',
    started_on: job.started_on ?? '', finished_on: job.finished_on ?? '', notes: job.notes ?? '',
  });
  const set = (k: keyof typeof f) => (v: string) => setF(x => ({ ...x, [k]: v }));
  function save(e: FormEvent) {
    e.preventDefault();
    if (f.started_on && f.finished_on && f.finished_on < f.started_on) { setErr('Дата закінчення раніше за початок'); return; }
    run(async () => onSaved(await api.updateJob(job.id, {
      description: txt(f.description), status: f.status, executor: txt(f.executor), location: txt(f.location),
      started_on: txt(f.started_on), finished_on: txt(f.finished_on), notes: txt(f.notes),
    })));
  }
  const del = () => { if (confirmDelete(`роботу «${job.description ?? ''}»`)) run(async () => { await api.deleteJob(job.id); onDeleted(job.id); }); };
  return (
    <form className="base-editor base-editor--row" onSubmit={save} aria-label="Редагувати роботу">
      <Field label="Робота" wide><input value={f.description} onChange={e => set('description')(e.target.value)} /></Field>
      <Field label="Статус"><Select label="Статус роботи" value={f.status} options={statuses} onChange={set('status')} /></Field>
      <Field label="Виконавець"><input value={f.executor} onChange={e => set('executor')(e.target.value)} /></Field>
      <Field label="Місце"><input value={f.location} onChange={e => set('location')(e.target.value)} /></Field>
      <Field label="Початок"><input type="date" value={f.started_on} onChange={e => set('started_on')(e.target.value)} /></Field>
      <Field label="Кінець"><input type="date" value={f.finished_on} onChange={e => set('finished_on')(e.target.value)} /></Field>
      <Field label="Примітка" wide><textarea rows={2} value={f.notes} onChange={e => set('notes')(e.target.value)} /></Field>
      <Actions busy={busy} err={err} onCancel={onCancel} onDelete={del} what="роботу" />
    </form>
  );
}

// ---------------- Запчастина ----------------
export function PartForm({ part, statuses, onSaved, onDeleted, onCancel }: {
  part: Part; statuses: string[]; onSaved: (p: Part) => void; onDeleted: (id: number) => void; onCancel: () => void;
}) {
  const api = useBaseApi();
  const { busy, err, setErr, run } = useSubmit();
  const [f, setF] = useState({
    name: part.name, qty: String(part.qty), status: part.status, supplier: part.supplier ?? '',
    cost_total: part.cost_total == null ? '' : String(part.cost_total), ordered_on: part.ordered_on ?? '', received_on: part.received_on ?? '', notes: part.notes ?? '',
  });
  const set = (k: keyof typeof f) => (v: string) => setF(x => ({ ...x, [k]: v }));
  function save(e: FormEvent) {
    e.preventDefault();
    const qty = parseAmount(f.qty), cost = parseAmount(f.cost_total);
    if (!f.name.trim()) { setErr('Вкажіть назву'); return; }
    if (qty == null || !(qty > 0)) { setErr('Кількість має бути більшою за 0'); return; }
    if (cost != null && !(cost >= 0)) { setErr('Вартість — число, не менше 0'); return; }
    if (f.ordered_on && f.received_on && f.received_on < f.ordered_on) { setErr('Дата отримання раніше за замовлення'); return; }
    run(async () => onSaved(await api.updatePart(part.id, {
      name: f.name.trim(), qty, status: f.status, supplier: txt(f.supplier), cost_total: cost,
      ordered_on: txt(f.ordered_on), received_on: txt(f.received_on), notes: txt(f.notes),
    })));
  }
  const del = () => { if (confirmDelete(`запчастину «${part.name}»`)) run(async () => { await api.deletePart(part.id); onDeleted(part.id); }); };
  return (
    <form className="base-editor base-editor--row" onSubmit={save} aria-label="Редагувати запчастину">
      <Field label="Запчастина" wide><input value={f.name} onChange={e => set('name')(e.target.value)} /></Field>
      <Field label="К-сть"><input inputMode="decimal" value={f.qty} onChange={e => set('qty')(e.target.value)} /></Field>
      <Field label="Статус"><Select label="Статус запчастини" value={f.status} options={statuses} onChange={set('status')} /></Field>
      <Field label="Постачальник"><input value={f.supplier} onChange={e => set('supplier')(e.target.value)} /></Field>
      <Field label="Вартість, грн (за позицію)"><input inputMode="decimal" value={f.cost_total} onChange={e => set('cost_total')(e.target.value)} /></Field>
      <Field label="Замовлено"><input type="date" value={f.ordered_on} onChange={e => set('ordered_on')(e.target.value)} /></Field>
      <Field label="Отримано"><input type="date" value={f.received_on} onChange={e => set('received_on')(e.target.value)} /></Field>
      <Field label="Примітка" wide><textarea rows={2} value={f.notes} onChange={e => set('notes')(e.target.value)} /></Field>
      <Actions busy={busy} err={err} onCancel={onCancel} onDelete={del} what="запчастину" />
    </form>
  );
}

// ---------------- Витрата ----------------
export function FinanceForm({ item, payStatuses, vehicles, onSaved, onDeleted, onCancel }: {
  item: FinanceItem; payStatuses: string[]; vehicles: { id: string; name: string }[];
  onSaved: (f: FinanceItem) => void; onDeleted: (id: number) => void; onCancel: () => void;
}) {
  const api = useBaseApi();
  const { busy, err, setErr, run } = useSubmit();
  const [f, setF] = useState({
    amount: String(item.amount), spent_on: item.spent_on ?? '', purpose: item.purpose ?? '', doc_ref: item.doc_ref ?? '',
    person_dejure: item.person_dejure ?? '', pay_status: item.pay_status, paid_on: item.paid_on ?? '', notes: item.notes ?? '',
    vehicle_id: item.vehicle_id ?? '',
  });
  const set = (k: keyof typeof f) => (v: string) => setF(x => ({ ...x, [k]: v }));
  function save(e: FormEvent) {
    e.preventDefault();
    const amount = parseAmount(f.amount);
    if (amount == null || !(amount > 0)) { setErr('Сума має бути більшою за 0'); return; }
    run(async () => {
      let saved = await api.updateFinance(item.id, {
        amount, spent_on: txt(f.spent_on), purpose: txt(f.purpose), doc_ref: txt(f.doc_ref), person_dejure: txt(f.person_dejure),
        pay_status: f.pay_status, paid_on: txt(f.paid_on), notes: txt(f.notes),
      });
      // перенести на іншу машину — тим самим шляхом, що й «Платежі без авто»
      if (f.vehicle_id && f.vehicle_id !== item.vehicle_id) {
        await api.assignPayment(item.id, { scope: 'vehicle', vehicle_id: f.vehicle_id });
        saved = { ...saved, scope: 'vehicle', vehicle_id: f.vehicle_id };
      }
      onSaved(saved);
    });
  }
  const del = () => { if (confirmDelete(`витрату ${item.amount} грн`)) run(async () => { await api.deleteFinance(item.id); onDeleted(item.id); }); };
  return (
    <form className="base-editor base-editor--row" onSubmit={save} aria-label="Редагувати витрату">
      <Field label="Сума, грн"><input inputMode="decimal" value={f.amount} onChange={e => set('amount')(e.target.value)} /></Field>
      <Field label="Дата"><input type="date" value={f.spent_on} onChange={e => set('spent_on')(e.target.value)} /></Field>
      <Field label="На що" wide><input value={f.purpose} onChange={e => set('purpose')(e.target.value)} /></Field>
      <Field label="Документ"><input value={f.doc_ref} onChange={e => set('doc_ref')(e.target.value)} /></Field>
      <Field label="Особа (де-юре)"><input value={f.person_dejure} onChange={e => set('person_dejure')(e.target.value)} /></Field>
      <Field label="Оплата"><Select label="Статус оплати" value={f.pay_status} options={payStatuses} onChange={set('pay_status')} /></Field>
      <Field label="Дата оплати"><input type="date" value={f.paid_on} onChange={e => set('paid_on')(e.target.value)} /></Field>
      <Field label="Машина">
        <select aria-label="Машина" value={f.vehicle_id} onChange={e => set('vehicle_id')(e.target.value)}>
          {vehicles.map(v => <option key={v.id} value={v.id}>{v.id} · {v.name}</option>)}
        </select>
      </Field>
      <Field label="Примітка" wide><textarea rows={2} value={f.notes} onChange={e => set('notes')(e.target.value)} /></Field>
      <Actions busy={busy} err={err} onCancel={onCancel} onDelete={del} what="витрату" />
    </form>
  );
}

// ---------------- Дані авто ----------------
const VEHICLE_FIELDS: { k: keyof VehiclePatch; label: string; type?: 'date' | 'area' }[] = [
  { k: 'name', label: 'Назва (марка, модель)' }, { k: 'vin', label: 'VIN' }, { k: 'plate', label: 'Держномер' },
  { k: 'requested_by', label: 'Хто надіслав запит' }, { k: 'military_unit', label: 'Частина' }, { k: 'purpose', label: 'Призначення' },
  { k: 'received_on', label: 'Прийнято', type: 'date' }, { k: 'handed_over_on', label: 'Передано', type: 'date' },
  { k: 'notes', label: 'Примітки', type: 'area' },
];

export function VehicleEditor({ vehicle, types, onSaved, onCancel }: { vehicle: Vehicle; types: string[]; onSaved: (v: Vehicle) => void; onCancel: () => void }) {
  const api = useBaseApi();
  const { busy, err, setErr, run } = useSubmit();
  const [f, setF] = useState<Record<string, string>>(() => ({
    vehicle_type: vehicle.vehicle_type ?? '',
    ...Object.fromEntries(VEHICLE_FIELDS.map(x => [x.k, (vehicle[x.k as keyof Vehicle] as string | null) ?? ''])),
  }));
  function save(e: FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) { setErr('Назва не може бути порожньою'); return; }
    if (f.received_on && f.handed_over_on && f.handed_over_on < f.received_on) { setErr('Дата передачі раніше за дату прийому'); return; }
    const patch: VehiclePatch = { name: f.name.trim(), vehicle_type: txt(f.vehicle_type) };
    for (const x of VEHICLE_FIELDS) if (x.k !== 'name') (patch as Record<string, string | null>)[x.k] = txt(f[x.k]);
    run(async () => onSaved(await api.updateVehicle(vehicle.id, patch)));
  }
  return (
    <form className="base-editor" onSubmit={save} aria-label="Редагувати дані авто">
      <h3 className="base-h3">Дані авто</h3>
      <Field label="Тип"><Select label="Тип авто" value={f.vehicle_type} options={['', ...types]} onChange={v => setF(x => ({ ...x, vehicle_type: v }))} /></Field>
      {VEHICLE_FIELDS.map(x => (
        <Field key={x.k} label={x.label} wide={x.type === 'area'}>
          {x.type === 'area'
            ? <textarea rows={3} value={f[x.k]} onChange={e => setF(s => ({ ...s, [x.k]: e.target.value }))} />
            : <input type={x.type ?? 'text'} value={f[x.k]} onChange={e => setF(s => ({ ...s, [x.k]: e.target.value }))} />}
        </Field>
      ))}
      <Actions busy={busy} err={err} onCancel={onCancel} what="" />
    </form>
  );
}

// ---------------- Нове авто ----------------
/** Наступний вільний номер АВТО-NNN. */
export function nextVehicleId(ids: string[]): string {
  const n = Math.max(0, ...ids.map(id => Number(/^АВТО-(\d{3})$/.exec(id)?.[1] ?? 0)));
  return `АВТО-${String(n + 1).padStart(3, '0')}`;
}

export function NewVehicleForm({ existingIds, types, statuses, onCreated, onCancel }: {
  existingIds: string[]; types: string[]; statuses: string[]; onCreated: (v: Vehicle) => void; onCancel: () => void;
}) {
  const api = useBaseApi();
  const { busy, err, setErr, run } = useSubmit();
  const [f, setF] = useState({ id: nextVehicleId(existingIds), name: '', vehicle_type: '', status: statuses[0] ?? 'Прийнято', vin: '', plate: '', requested_by: '', military_unit: '', received_on: '', notes: '' });
  const set = (k: keyof typeof f) => (v: string) => setF(x => ({ ...x, [k]: v }));
  function save(e: FormEvent) {
    e.preventDefault();
    const id = f.id.trim().toUpperCase().replace(/^AVTO/, 'АВТО');
    if (!/^АВТО-\d{3}$/.test(id)) { setErr('Номер — у форматі АВТО-NNN'); return; }
    if (existingIds.includes(id)) { setErr(`${id} уже є`); return; }
    if (!f.name.trim()) { setErr('Вкажіть назву'); return; }
    const input: NewVehicle = {
      id, name: f.name.trim(), status: f.status, vehicle_type: txt(f.vehicle_type), vin: txt(f.vin), plate: txt(f.plate),
      requested_by: txt(f.requested_by), military_unit: txt(f.military_unit), received_on: txt(f.received_on), notes: txt(f.notes),
    };
    run(async () => onCreated(await api.createVehicle(input)));
  }
  return (
    <form className="base-editor" onSubmit={save} aria-label="Нове авто">
      <h3 className="base-h3">Нове авто</h3>
      <Field label="Номер"><input value={f.id} onChange={e => set('id')(e.target.value)} /></Field>
      <Field label="Назва (марка, модель)" wide><input value={f.name} onChange={e => set('name')(e.target.value)} /></Field>
      <Field label="Тип"><Select label="Тип авто" value={f.vehicle_type} options={['', ...types]} onChange={set('vehicle_type')} /></Field>
      <Field label="Статус"><Select label="Статус авто" value={f.status} options={statuses} onChange={set('status')} /></Field>
      <Field label="VIN"><input value={f.vin} onChange={e => set('vin')(e.target.value)} /></Field>
      <Field label="Держномер"><input value={f.plate} onChange={e => set('plate')(e.target.value)} /></Field>
      <Field label="Хто надіслав запит"><input value={f.requested_by} onChange={e => set('requested_by')(e.target.value)} /></Field>
      <Field label="Частина"><input value={f.military_unit} onChange={e => set('military_unit')(e.target.value)} /></Field>
      <Field label="Прийнято"><input type="date" value={f.received_on} onChange={e => set('received_on')(e.target.value)} /></Field>
      <Field label="Примітки" wide><textarea rows={2} value={f.notes} onChange={e => set('notes')(e.target.value)} /></Field>
      <Actions busy={busy} err={err} onCancel={onCancel} what="" />
    </form>
  );
}
