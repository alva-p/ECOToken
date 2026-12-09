import { expect, test, type Page } from '@playwright/test';

// E11-HU01: registro de empresa → ingreso de material por la cooperativa →
// mint on-chain (anvil) → la empresa ve su saldo.
const API = process.env.E2E_API_URL ?? 'http://localhost:3100';

/** CUIT válido al azar (dígito verificador módulo 11), único por corrida. */
function cuitAleatorio(): string {
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  for (;;) {
    const base = `30${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    const r = 11 - ([...base].reduce((s, d, i) => s + +d * pesos[i], 0) % 11);
    if (r === 10) continue;
    return base + (r === 11 ? 0 : r);
  }
}

async function login(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Ingresar' }).click();
}

test('registro → ingreso de material → mint → saldo', async ({
  page,
  request,
}) => {
  const id = Date.now();
  const empresa = {
    razonSocial: `E2E Reciclados ${id}`,
    cuit: cuitAleatorio(),
    email: `e2e-${id}@ecotoken.test`,
  };
  const kg = 5; // PLASTICO = 10 ECO/kg en el seed → 50 ECO

  // 1) La empresa se registra desde la web pública.
  await page.goto('/registro');
  await page.getByLabel('Razón social').fill(empresa.razonSocial);
  await page.getByLabel('CUIT').fill(empresa.cuit);
  await page.getByLabel(/Email de contacto/).fill(empresa.email);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Enviar registro' }).click();
  await expect(page.getByText('Tu registro quedó enviado')).toBeVisible();

  // 2) El admin la aprueba (por API: es preparación, no parte del flujo bajo prueba).
  const { token: admin } = await (
    await request.post(`${API}/auth/login`, {
      data: { email: 'admin@ecotoken.test', password: 'admin1234' },
    })
  ).json();
  const auth = { Authorization: `Bearer ${admin}` };
  const pendientes: { id: string; cuit: string }[] = await (
    await request.get(`${API}/empresas/pendientes`, { headers: auth })
  ).json();
  const pendiente = pendientes.find((e) => e.cuit === empresa.cuit);
  expect(pendiente, 'la empresa registrada figura como pendiente').toBeTruthy();
  const aprobacion = await request.patch(
    `${API}/empresas/${pendiente!.id}/aprobar`,
    { headers: auth },
  );
  expect(aprobacion.ok()).toBeTruthy();
  const { passwordTemporal } = (await aprobacion.json()).credencialesTemporales;

  // 3) La cooperativa registra la entrega de material para esa empresa.
  await login(page, 'coop@ecotoken.test', 'coop1234');
  await expect(page).toHaveURL(/\/cooperativa/);
  await page.getByLabel('Buscar organización').fill(empresa.razonSocial);
  await page.getByRole('button', { name: empresa.razonSocial }).click();
  await page.getByRole('radio', { name: /pl[aá]stico/i }).click();
  await page.getByLabel('Peso recibido en kilogramos').fill(String(kg));
  await page.getByRole('button', { name: 'Confirmar registro' }).click();
  const resultado = page.getByRole('status');
  await expect(resultado).toContainText('Entrega registrada correctamente');
  await expect(resultado).toContainText('50 ECO reconocidos');

  // 4) Mint on-chain: el comprobante (link a la tx) aparece al confirmarse.
  await expect(
    resultado.getByRole('link', { name: /Ver comprobante/ }),
  ).toBeVisible({ timeout: 60_000 });

  // 5) La empresa entra (cambia la contraseña temporal) y ve su saldo on-chain.
  await page.evaluate(() => localStorage.clear());
  await login(page, empresa.email, passwordTemporal);
  const nueva = `E2eNueva${id}`;
  await page.getByLabel('Contraseña temporal (la actual)').fill(passwordTemporal);
  await page.getByLabel('Contraseña nueva', { exact: true }).fill(nueva);
  await page.getByLabel('Repetí la contraseña nueva').fill(nueva);
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await expect(page.getByText('Elegí tu contraseña')).toBeHidden();
  await expect(page).toHaveURL(/\/empresa/);

  const saldo = page
    .getByText('Saldo actual · reconocimiento ambiental acumulado')
    .locator('../..');
  await expect(saldo).toContainText(/(^|\D)50\s*ECO/);
  await expect(saldo).toContainText('En tiempo real'); // leído de la cadena
});
