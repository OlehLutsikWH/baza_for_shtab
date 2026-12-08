// Використання:
//   DATABASE_URL=postgres://... npx tsx scripts/import-xlsx.ts --file шлях/до/таблиці.xlsx                    (лише план)
//   DATABASE_URL=postgres://... npx tsx scripts/import-xlsx.ts --file ... --apply                              (записати нове)
//   DATABASE_URL=postgres://... npx tsx scripts/import-xlsx.ts --file ... --update                             (план оновлення з таблиці)
//   DATABASE_URL=postgres://... npx tsx scripts/import-xlsx.ts --file ... --update --apply                     (записати нове й оновити наявне)
// --update: таблиця STO_BAZA_Oblik — головне джерело. Наявні авто, роботи, запчастини й фінанси
// оновлюються з файлу (статуси, дати, примітки…); порожня клітинка у файлі нічого не стирає; нічого не видаляється.
// Файл таблиці НЕ комітити: у ньому реальні дані.
import pg from 'pg';
import { parseWorkbook } from '../src/import/parse';
import { planSync, applyPlan, formatReport } from '../src/import/sync';

const args = process.argv.slice(2);
const file = args[args.indexOf('--file') + 1];
const apply = args.includes('--apply');
const update = args.includes('--update');
if (!file || args.indexOf('--file') < 0) { console.error('Вкажіть --file шлях.xlsx'); process.exit(2); }
if (!process.env.DATABASE_URL) { console.error('Задайте DATABASE_URL'); process.exit(2); }

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const parsed = await parseWorkbook(file);
  const plan = await planSync(client as any, parsed, { update });
  if (!apply) {
    console.log(formatReport(plan));
    console.log(`\nЩоб записати${update ? ' нові рядки й оновлення' : ' нові рядки'}, додайте --apply`);
  } else { const done = await applyPlan(client as any, plan); console.log(formatReport(plan, done)); }
} finally { await client.end(); }
