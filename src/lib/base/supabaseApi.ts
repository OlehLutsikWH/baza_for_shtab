// Реалізація BaseApi поверх supabase-js. Права забезпечує RLS у базі, а не цей код:
// тут лише запити. Перевіряється на живій базі під час інтеграції (див. INTEGRATION.md).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DonorReportPatch, DonorReportRow, PendingReport, VehiclePhotos, NewJob, NewPart, BaseApi, Role, StatusPatch, Vehicle, VehicleDetail, VehicleSummary, Job, Part, FinanceItem, DocumentItem } from './types';
import { CLOSED_JOB_STATUSES } from './format';

function check<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return (res.data ?? []) as T;
}

/** Рівно один змінений рядок. Без прав RLS не дає помилки, а просто нічого не змінює — тоді пояснюємо. */
function one<T = unknown>(res: { data: unknown[] | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  if (!res.data?.length) throw new Error(`${what}: не змінено — немає прав або запис уже видалено`);
  return res.data[0] as T;
}

export function createSupabaseApi(sb: SupabaseClient): BaseApi {
  let roleCache: Promise<Role> | null = null;
  const role = () => (roleCache ??= (async () => {
    const r = await sb.rpc('base_is_head');
    return r.data === true ? 'head' : 'member';
  })());

  return {
    role,
    async statuses() {
      const r = check(await sb.from('base_ref_values').select('value').eq('kind', 'vehicle_status').order('sort'), 'Статуси');
      return (r as { value: string }[]).map(x => x.value);
    },
    async listVehicles(): Promise<VehicleSummary[]> {
      const [vs, jobs, parts] = await Promise.all([
        sb.from('base_vehicles').select('*').order('id'),
        sb.from('base_jobs').select('vehicle_id').not('status', 'in', `(${CLOSED_JOB_STATUSES.map(x => `"${x}"`).join(',')})`),
        sb.from('base_parts').select('vehicle_id').eq('status', 'Замовлено'),
      ]);
      const count = (rows: { vehicle_id: string }[]) => rows.reduce<Record<string, number>>((a, r) => ((a[r.vehicle_id] = (a[r.vehicle_id] ?? 0) + 1), a), {});
      const oj = count(check(jobs, 'Роботи')), pg = count(check(parts, 'Запчастини'));
      return (check(vs, 'Авто') as Vehicle[]).map(v => ({ ...v, open_jobs: oj[v.id] ?? 0, parts_to_get: pg[v.id] ?? 0 }));
    },
    async getVehicleDetail(id): Promise<VehicleDetail | null> {
      const v = await sb.from('base_vehicles').select('*').eq('id', id).maybeSingle();
      if (v.error) throw new Error(`Авто: ${v.error.message}`);
      if (!v.data) return null;
      const isHead = (await role()) === 'head';
      const [jobs, parts, docs, fin] = await Promise.all([
        sb.from('base_jobs_v').select('*').eq('vehicle_id', id).order('started_on', { ascending: false, nullsFirst: true }),
        sb.from('base_parts').select('*').eq('vehicle_id', id).order('ordered_on', { ascending: false, nullsFirst: true }),
        sb.from('base_documents').select('*').eq('vehicle_id', id).order('doc_date', { ascending: false, nullsFirst: false }),
        isHead ? sb.from('base_finance').select('*').eq('vehicle_id', id).order('spent_on', { ascending: false, nullsFirst: false }) : Promise.resolve(null),
      ]);
      return {
        vehicle: v.data as Vehicle, jobs: check(jobs, 'Роботи') as Job[], parts: check(parts, 'Запчастини') as Part[],
        documents: check(docs, 'Документи') as DocumentItem[],
        finance: fin ? (check(fin, 'Фінанси') as FinanceItem[]) : null,
      };
    },
    async listFinance() {
      if ((await role()) !== 'head') return null;
      return check(await sb.from('base_finance').select('*').order('spent_on', { ascending: false, nullsFirst: false }), 'Фінанси') as FinanceItem[];
    },
    async assignPayment(financeId, target) {
      const patch = target.scope === 'vehicle' ? { scope: 'vehicle', vehicle_id: target.vehicle_id } : { scope: target.scope, vehicle_id: null };
      const r = await sb.from('base_finance').update(patch).eq('id', financeId).select('id');
      if (r.error) throw new Error(`Платіж: ${r.error.message}`);
      // без прав RLS не дає помилки, а просто нічого не змінює
      if (!r.data?.length) throw new Error('Платіж не змінено: немає прав або його вже видалено');
    },
    async signedUrl(path: string) {
      const r = await sb.storage.from('base-files').createSignedUrl(path, 300);
      if (r.error || !r.data) throw new Error(`Файл: ${r.error?.message ?? 'немає доступу'}`);
      return r.data.signedUrl;
    },
    async listVehiclePhotos(vehicleId): Promise<VehiclePhotos> {
      // функція supabase/functions/base-drive: Drive через сервісний акаунт «Штабу»
      const r = await sb.functions.invoke('base-drive', { body: { action: 'list', vehicle: vehicleId } });
      if (r.error) throw new Error(`Фото з Google Drive: ${r.error.message}`);
      return r.data as VehiclePhotos;
    },
    async addJob(i: NewJob): Promise<Job> {
      const r = await sb.from('base_jobs').insert({ status: 'Заплановано', ...i }).select('*').single();
      if (r.error) throw new Error(`Додавання роботи: ${r.error.message}`);
      return { ...(r.data as Job), duration_days: null };
    },
    async addPart(i: NewPart): Promise<Part> {
      const r = await sb.from('base_parts').insert({ status: 'Замовлено', ...i }).select('*').single();
      if (r.error) throw new Error(`Додавання запчастини: ${r.error.message}`);
      return r.data as Part;
    },
    async getDonorReport(vehicleId) {
      if ((await role()) !== 'head') return null;
      const r = await sb.from('base_donor_reports').select('*').eq('vehicle_id', vehicleId).maybeSingle();
      if (r.error) throw new Error(`Звіт: ${r.error.message}`);
      return (r.data as DonorReportRow | null) ?? null;
    },
    async saveDonorReport(vehicleId, patch: DonorReportPatch): Promise<DonorReportRow> {
      const r = await sb.from('base_donor_reports').upsert({ vehicle_id: vehicleId, ...patch }, { onConflict: 'vehicle_id' }).select('*').single();
      if (r.error) throw new Error(`Збереження звіту: ${r.error.message}`);
      return r.data as DonorReportRow;
    },
    async setFinanceCategory(financeId, category) {
      const r = await sb.from('base_finance').update({ category }).eq('id', financeId);
      if (r.error) throw new Error(`Категорія витрати: ${r.error.message}`);
    },
    async storeReportPdf(vehicleId, file, filename): Promise<DonorReportRow> {
      // finance/… — у Storage лише для керівників (base_003_rls.sql)
      const path = `finance/reports/${vehicleId}/${filename}`;
      const up = await sb.storage.from('base-files').upload(path, file, { contentType: 'application/pdf', upsert: true });
      if (up.error) throw new Error(`Завантаження PDF: ${up.error.message}`);
      const uid = (await sb.auth.getUser()).data.user?.id ?? null;
      const r = await sb.from('base_donor_reports')
        .upsert({ vehicle_id: vehicleId, status: 'Сформовано', storage_path: path, generated_at: new Date().toISOString(), generated_by: uid }, { onConflict: 'vehicle_id' })
        .select('*').single();
      if (r.error) throw new Error(`Звіт: ${r.error.message}`);
      return r.data as DonorReportRow;
    },
    async listPendingReports() {
      if ((await role()) !== 'head') return null;
      return check(await sb.from('base_reports_pending').select('vehicle_id, name, status').order('created_at'), 'Звіти') as PendingReport[];
    },
    async refValues(kind) {
      const r = check(await sb.from('base_ref_values').select('value').eq('kind', kind).order('sort'), 'Довідник');
      return (r as { value: string }[]).map(x => x.value);
    },
    async createVehicle(input) {
      const r = await sb.from('base_vehicles').insert({ status: 'Прийнято', ...input }).select('*').single();
      if (r.error) throw new Error(`Нове авто: ${r.error.message}`);
      return r.data as Vehicle;
    },
    async updateVehicle(id, patch) {
      return one<Vehicle>(await sb.from('base_vehicles').update(patch).eq('id', id).select('*'), 'Дані авто');
    },
    async updateJob(id, patch) {
      one(await sb.from('base_jobs').update(patch).eq('id', id).select('id'), 'Робота');
      // з view — щоб повернути й «днів»
      return one<Job>(await sb.from('base_jobs_v').select('*').eq('id', id), 'Робота');
    },
    async deleteJob(id) { one(await sb.from('base_jobs').delete().eq('id', id).select('id'), 'Видалення роботи'); },
    async updatePart(id, patch) { return one<Part>(await sb.from('base_parts').update(patch).eq('id', id).select('*'), 'Запчастина'); },
    async deletePart(id) { one(await sb.from('base_parts').delete().eq('id', id).select('id'), 'Видалення запчастини'); },
    async updateFinance(id, patch) { return one<FinanceItem>(await sb.from('base_finance').update(patch).eq('id', id).select('*'), 'Витрата'); },
    async deleteFinance(id) { one(await sb.from('base_finance').delete().eq('id', id).select('id'), 'Видалення витрати'); },
    async updateVehicleStatus(id, patch: StatusPatch): Promise<Vehicle> {
      const r = await sb.from('base_vehicles').update(patch).eq('id', id).select('*').single();
      if (r.error) throw new Error(`Збереження: ${r.error.message}`);
      return r.data as Vehicle;
    },
  };
}
