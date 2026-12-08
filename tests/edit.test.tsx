// @vitest-environment jsdom
// Редагування робіт, запчастин, витрат і даних авто в картці (лише керівники «Бази»).
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BaseApiProvider } from '../src/lib/base/context';
import { createDemoApi } from '../src/lib/base/demoApi';
import { demoData } from '../src/lib/base/demoData';
import { VehicleDetailView } from '../src/components/base/VehicleDetailView';
import { VehicleList } from '../src/components/base/VehicleList';
import { nextVehicleId, parseAmount } from '../src/components/base/EditForms';

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const NOW = new Date();

function setup(role: 'head' | 'member', ui: React.ReactNode) {
  const store = demoData(NOW);
  const api = createDemoApi(role, () => NOW, store);
  render(<BaseApiProvider api={api}>{ui}</BaseApiProvider>);
  return { store, api, user: userEvent.setup() };
}
const tile = (label: string) => screen.getByText(label).parentElement!.querySelector('b')!.textContent;

describe('допоміжні', () => {
  it('сума з пробілами й комою; наступний номер авто', () => {
    expect(parseAmount('19 600,50')).toBe(19600.5);
    expect(parseAmount('')).toBeNull();
    expect(Number.isNaN(parseAmount('abc'))).toBe(true);
    expect(nextVehicleId(['АВТО-001', 'АВТО-031', 'АВТО-009'])).toBe('АВТО-032');
  });
});

describe('картка авто — керівник', () => {
  it('робота: статус «Завершено» і дата — зберігається, лічильник відкритих робіт зменшується', async () => {
    const { store, user } = setup('head', <VehicleDetailView id="АВТО-001" now={NOW} />);
    await user.click(await screen.findByRole('button', { name: 'Змінити роботу Заміна паливного насоса' }));
    const form = screen.getByRole('form', { name: 'Редагувати роботу' });
    expect(tile('відкритих робіт')).toBe('1');
    await user.selectOptions(within(form).getByLabelText('Статус роботи'), 'Завершено');
    await user.type(within(form).getByLabelText('Кінець'), NOW.toISOString().slice(0, 10));
    await user.click(within(form).getByRole('button', { name: 'Зберегти' }));
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Редагувати роботу' })).toBeNull());
    expect(store.jobs.find(j => j.id === 1)!.status).toBe('Завершено');
    expect(tile('відкритих робіт')).toBe('0');
  });

  it('запчастина: «Скасовано» не рахується як «чекаємо»; кількість 0 не пускає', async () => {
    const { store, user } = setup('head', <VehicleDetailView id="АВТО-001" now={NOW} />);
    await user.click(await screen.findByRole('tab', { name: /Запчастини/ }));
    await user.click(screen.getByRole('button', { name: 'Змінити запчастину Паливний насос' }));
    const form = screen.getByRole('form', { name: 'Редагувати запчастину' });
    const qty = within(form).getByLabelText('К-сть');
    await user.clear(qty); await user.type(qty, '0');
    await user.click(within(form).getByRole('button', { name: 'Зберегти' }));
    expect(within(form).getByRole('alert').textContent).toMatch(/Кількість/);
    await user.clear(qty); await user.type(qty, '1');
    await user.selectOptions(within(form).getByLabelText('Статус запчастини'), 'Скасовано');
    await user.click(within(form).getByRole('button', { name: 'Зберегти' }));
    await waitFor(() => expect(store.parts.find(p => p.id === 1)!.status).toBe('Скасовано'));
    expect(tile('запчастин чекаємо')).toBe('0');
  });

  it('витрата: змінити суму й перенести на іншу машину — зникає з цієї картки', async () => {
    const { store, user } = setup('head', <VehicleDetailView id="АВТО-001" now={NOW} />);
    await user.click(await screen.findByRole('tab', { name: /Фінанси/ }));
    await user.click(screen.getByRole('button', { name: /Змінити витрату 6\s?200/ }));
    const form = screen.getByRole('form', { name: 'Редагувати витрату' });
    const amount = within(form).getByLabelText('Сума, грн');
    await user.clear(amount); await user.type(amount, '6 300,50');
    await user.selectOptions(within(form).getByLabelText('Машина'), 'АВТО-002');
    await user.click(within(form).getByRole('button', { name: 'Зберегти' }));
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Редагувати витрату' })).toBeNull());
    expect(store.finance.find(f => f.id === 1)).toMatchObject({ amount: 6300.5, vehicle_id: 'АВТО-002', scope: 'vehicle' });
    expect(screen.queryByRole('button', { name: /Змінити витрату 6\s?300/ })).toBeNull();
  });

  it('видалення — лише після підтвердження', async () => {
    const { store, user } = setup('head', <VehicleDetailView id="АВТО-001" now={NOW} />);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await user.click(await screen.findByRole('button', { name: 'Змінити роботу Ремонт електропроводки' }));
    await user.click(screen.getByRole('button', { name: 'Видалити роботу' }));
    expect(store.jobs.some(j => j.id === 2)).toBe(true);                // відмовився
    await user.click(screen.getByRole('button', { name: 'Видалити роботу' }));
    await waitFor(() => expect(store.jobs.some(j => j.id === 2)).toBe(false));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Ремонт електропроводки')).toBeNull();
  });

  it('дані авто: назва, VIN, номер; порожня назва не зберігається', async () => {
    const { store, user } = setup('head', <VehicleDetailView id="АВТО-002" now={NOW} />);
    await user.click(await screen.findByRole('button', { name: 'Редагувати дані авто' }));
    const form = screen.getByRole('form', { name: 'Редагувати дані авто' });
    const name = within(form).getByLabelText('Назва (марка, модель)');
    await user.clear(name);
    await user.click(within(form).getByRole('button', { name: 'Зберегти' }));
    expect(within(form).getByRole('alert').textContent).toMatch(/Назва/);
    await user.type(name, 'Chevrolet Trax LT AWD');
    await user.type(within(form).getByLabelText('VIN'), 'TEST-VIN-9');
    await user.type(within(form).getByLabelText('Держномер'), 'XX00 TEST');
    await user.click(within(form).getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByRole('heading', { name: 'Chevrolet Trax LT AWD' })).toBeTruthy();
    expect(store.vehicles.find(v => v.id === 'АВТО-002')).toMatchObject({ vin: 'TEST-VIN-9', plate: 'XX00 TEST' });
  });
});

describe('картка авто — учасник', () => {
  it('не бачить кнопок редагування', async () => {
    setup('member', <VehicleDetailView id="АВТО-001" now={NOW} />);
    await screen.findByText('Заміна паливного насоса');
    expect(screen.queryByRole('button', { name: /^Змінити/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Редагувати дані авто' })).toBeNull();
  });
  it('API теж не дає змінити', async () => {
    const api = createDemoApi('member', () => NOW);
    await expect(api.updateJob(1, { status: 'Завершено' })).rejects.toThrow(/керівники/);
    await expect(api.deleteFinance(1)).rejects.toThrow(/керівники/);
  });
});

describe('нове авто', () => {
  it('керівник додає авто з наступним номером; дубль номера не пускає', async () => {
    const { store, user } = setup('head', <VehicleList now={NOW} />);
    await user.click(await screen.findByRole('button', { name: '+ Нове авто' }));
    const form = screen.getByRole('form', { name: 'Нове авто' });
    const id = within(form).getByLabelText('Номер') as HTMLInputElement;
    expect(id.value).toBe('АВТО-007');
    await user.clear(id); await user.type(id, 'АВТО-001');
    await user.type(within(form).getByLabelText('Назва (марка, модель)'), 'VW T4');
    await user.click(within(form).getByRole('button', { name: 'Зберегти' }));
    expect(within(form).getByRole('alert').textContent).toMatch(/уже є/);
    await user.clear(id); await user.type(id, 'АВТО-032');
    await user.click(within(form).getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('VW T4')).toBeTruthy();
    expect(store.vehicles.find(v => v.id === 'АВТО-032')).toMatchObject({ name: 'VW T4', status: 'Прийнято' });
  });
  it('учасник кнопки не бачить', async () => {
    setup('member', <VehicleList now={NOW} />);
    await screen.findByText('Автомобілі');
    expect(screen.queryByRole('button', { name: '+ Нове авто' })).toBeNull();
  });
});
