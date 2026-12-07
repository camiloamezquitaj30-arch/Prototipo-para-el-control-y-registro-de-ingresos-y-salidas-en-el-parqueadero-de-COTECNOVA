'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || undefined, headless: true,
    args: ['--no-sandbox', '--single-process', '--disable-gpu', ...(process.env.QR_CAMERA_Y4M ? [
      '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
      '--use-file-for-fake-video-capture=' + process.env.QR_CAMERA_Y4M,
    ] : [])],
  });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const text = (str, exact = false) => page.getByText(str, { exact });
    const btn = (name, scope = page) => scope.getByRole('button', { name, exact: true });
    const form = selector => page.locator(`form[data-form="${selector}"]`);
    const submit = selector => form(selector).locator('button[type=submit]').click();
    const title = name => page.getByRole('heading', { name, exact: true }).waitFor();
    const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('cotecnova-parqueadero-v2')));
    const notice = regex => page.locator('#notice').filter({ hasText: regex }).waitFor();
    const fail = regex => page.locator('.gate .hint.error').filter({ hasText: regex }).waitFor();
    async function login(id, password = 'Demo1234') {
      await page.locator('#username').fill(id);
      await page.locator('#password').fill(password);
      await submit('login');
    }
    async function logout() { await btn('Cerrar sesión').click(); await title('Iniciar sesión'); }
    async function manual(plate, driver) {
      const f = form('lookup');
      await f.locator('[name=plate]').fill(plate);
      await f.locator('[name=driver]').fill(driver);
      await submit('lookup');
    }
    async function token(value) {
      await form('lookup').locator('[name=query]').fill(value);
      await submit('lookup');
    }
    async function chooseMode(name) { await btn(name).click(); }
    async function authorize() {
      await form('authorize').locator('[name=visual]').check();
      await submit('authorize');
      await title('Ingreso registrado');
    }
    async function selectMethod(name) { await btn(name).click(); }
    async function register(plate) {
      await btn('Registrar vehículo').click();
      await form('register').locator('[name=plate]').fill(plate);
      await form('register').locator('[name=type]').selectOption('Motocicleta');
      await submit('register');
    }

    await page.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await title('Iniciar sesión');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    const s0 = await state();
    assert(s0.accounts.every(a => !('password' in a) && !!a.credentials.hash));
    assert(s0.permits.every(p => /^[\w-]{16}\.[\w-]{43}$/.test(p.token)));

    // Operación manual: solo muestra la ficha de la pareja correcta y no ocupa un cupo por consultar.
    await login('2001');
    await title('Portería');
    for (const input of await form('lookup').locator('input').all()) assert(await input.getAttribute('required') !== null);
    assert.equal(await form('lookup').locator('input').count(), 2);
    await manual('ABC12D', '1004');
    await fail(/No se encontraron registros/);
    assert.equal(await page.getByRole('heading', {name:'Ficha del conductor'}).count(), 0);
    await manual('ABC-12D', '1002');
    await title('Ficha del conductor');
    await text('Andrés Ríos', true).waitFor();
    assert.equal(await text('Laura Méndez',true).count(), 0);
    assert.equal((await state()).visits.filter(v=>!v.exited).length, 0);
    await authorize();
    const open = (await state()).visits.find(v=>!v.exited);
    assert.equal(open.user, '1002');

    // Aun con su propio QR, el titular no puede duplicar el ingreso de la misma placa.
    await selectMethod('Código QR');
    await token(s0.permits[0].token);
    await fail(/placa ya está dentro/);
    assert(await btn('Autorizar ingreso').isDisabled());
    await chooseMode('Salida');
    await manual('ABC-12D', '1001');
    await fail(/no coincide con el conductor/);
    await selectMethod('Código QR');
    await token(s0.permits[0].token);
    await fail(/no coincide con el conductor/);
    assert.equal((await state()).visits.filter(v=>!v.exited).length, 1);
    await token(s0.permits[1].token);
    await title('Confirmar salida');
    await btn('Confirmar salida').click();
    await title('Salida registrada');
    assert.equal((await state()).visits.find(v=>v.id===open.id).entered, open.entered);
    assert.equal((await state()).visits.filter(v=>!v.exited).length, 0);
    await token(s0.permits[1].token);
    await fail(/no tiene un ingreso activo/);

    // QR PNG real, descifrado por el lector, con validación de firma.
    await logout();
    await login('1001');
    await title('Mis vehículos');
    await btn('Ver credencial QR').click();
    await title('Credencial QR');
    const png = await page.locator('img.qr-image').getAttribute('src');
    const downloadQr = page.waitForEvent('download');
    await page.getByRole('link', {name:'Descargar QR (PNG)'}).click();
    assert.match((await downloadQr).suggestedFilename(), /ABC-12D\.png$/);
    if (process.env.QR_PNG) await fs.writeFile(process.env.QR_PNG, Buffer.from(png.split(',')[1], 'base64'));
    await logout();
    await login('2001');
    await title('Portería');
    await selectMethod('Código QR');
    const tampered = s0.permits[0].token;
    const offset = tampered.indexOf('.') + 2;
    await token(tampered.slice(0,offset) + (tampered[offset]==='A' ? 'B' : 'A') + tampered.slice(offset+1));
    await fail(/inválido o está revocado/);
    await page.locator('[data-setting=qr-image]').setInputFiles({
      name:'credencial.png', mimeType:'image/png', buffer:Buffer.from(png.split(',')[1],'base64'),
    });
    await title('Ficha del conductor');
    await text('Laura Méndez',true).waitFor();
    // Cuadro sintético de cámara: comprueba el lector continuo y el cierre de la pista.
    await page.evaluate(async source => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 460; canvas.height = 420;
      const drawing = canvas.getContext('2d');
      const paint = () => {
        drawing.fillStyle = '#fff'; drawing.fillRect(0,0,460,420);
        drawing.drawImage(image,66,46,328,328);
      };
      paint();
      const stream = canvas.captureStream(8);
      const timer = setInterval(paint,120);
      window.cotecnovaTestCamera = { stream, timer };
      const fake = async () => stream;
      if (navigator.mediaDevices) {
        Object.defineProperty(navigator.mediaDevices,'getUserMedia',{ value:fake, configurable:true });
      } else {
        Object.defineProperty(navigator,'mediaDevices',{ value:{ getUserMedia:fake }, configurable:true });
      }
    }, png);
    await btn('Nueva consulta').click();
    await btn('Abrir cámara').click();
    await title('Ficha del conductor');
    await text('Laura Méndez',true).waitFor();
    assert(await page.evaluate(() => {
      const {stream,timer}=window.cotecnovaTestCamera;
      clearInterval(timer);
      return stream.getTracks().every(track => track.readyState==='ended');
    }));
    await btn('Denegar ingreso').click();
    await form('reject').locator('select').selectOption('El motociclista se niega a retirar el casco');
    await submit('reject');
    await title('Rechazo registrado');
    assert.equal((await state()).rejections.length,1);
    assert.equal((await state()).visits.filter(v=>!v.exited).length,0);

    // Una mala vinculación, un permiso revocado o una caída no muestran la ficha ni registran acceso.
    await selectMethod('Búsqueda manual');
    await manual('HIS-45C','1001'); await fail(/permiso está inactivo/);
    await manual('VEN-55A','1005'); await fail(/vinculación institucional del conductor no está vigente/);
    await manual('ABC-12D','1002'); await title('Ficha del conductor'); await authorize();
    await logout();
    await login('1002'); await title('Mis vehículos');
    await btn('Inactivar permiso').click();
    await title('Inactivar permiso');
    await btn('Cancelar').click();
    await title('Mis vehículos');
    assert((await state()).permits[1].active);
    await btn('Inactivar permiso').click(); await btn('Confirmar inactivación').click();
    await notice(/QR revocado/);
    assert.equal((await state()).permits[1].active,false);
    assert((await state()).permits[0].active);
    await logout();
    await login('2001'); await title('Portería');
    await text('Escenarios de demo',true).click();
    await page.locator('[data-setting=outage]').check();
    await manual('ABC-12D','1001'); await fail(/No se pudo verificar/);
    await chooseMode('Salida'); await manual('ABC-12D','1002');
    await title('Confirmar salida'); await btn('Confirmar salida').click(); await title('Salida registrada');
    await page.locator('[data-setting=outage]').uncheck();

    // Aforo: último cupo, bloqueo en 80 y liberación.
    if (!(await btn('Preparar 79 cupos ocupados').isVisible())) await text('Escenarios de demo',true).click();
    await btn('Preparar 79 cupos ocupados').click(); await notice(/79 cupos ocupados/);
    await chooseMode('Ingreso'); await manual('ABC-12D','1001'); await title('Ficha del conductor'); await authorize();
    assert.equal((await state()).visits.filter(v=>!v.exited).length,80);
    await chooseMode('Salida'); await manual('DEM-00A','1001'); await title('Confirmar salida'); await btn('Confirmar salida').click();
    await title('Salida registrada');
    assert.equal((await state()).visits.filter(v=>!v.exited).length,79);
    await logout();

    // Activación y cupo personal.
    await btn('Activar cuenta').click();
    await form('check-census').locator('input').fill('1004'); await submit('check-census');
    await form('activate-account').locator('[name=password]').fill('Prueba1234');
    await form('activate-account').locator('[name=confirm]').fill('Prueba1234');
    await submit('activate-account'); await notice(/Cuenta activada/);
    await login('1004','Prueba1234'); await title('Mis vehículos');
    await register('HDS02E'); await notice(/HDS-02E registrado/);
    await register('MNO12F'); await notice(/MNO-12F registrado/);
    await register('PLM-10G'); await notice(/Límite alcanzado/);
    await logout();
    await login('1001'); await title('Mis vehículos');
    await btn('Asociar conductor').click();
    await form('share').locator('input').fill('1004'); await submit('share');
    await notice(/no dispone de un cupo personal/);
    await logout();
    await login('2001'); await title('Portería');
    await manual('HDS-02E','1004'); await title('Ficha del conductor'); await authorize();
    assert.equal((await state()).visits.filter(v=>!v.exited).length,80);
    await manual('MNO-12F','1004'); await fail(/Aforo completo/);
    assert(await btn('Autorizar ingreso').isDisabled());
    await logout();

    // Un invitado con cupo recibe un permiso distinto sin duplicar la placa.
    await login('1004','Prueba1234'); await title('Mis vehículos');
    const hds = page.locator('li.vehicle').filter({ hasText: 'HDS-02E' });
    await btn('Asociar conductor', hds).click();
    await form('share').locator('input').fill('1003'); await submit('share');
    await notice(/Clara Morales tiene su propio permiso/);
    const shared = await state();
    assert.equal(shared.vehicles.filter(v=>v.plate==='HDS02E').length,1);
    assert.equal(new Set(shared.permits.filter(v=>v.plate==='HDS02E').map(v=>v.token)).size,2);
    await logout();

    // Reporte descargable real y guardas del periodo.
    await login('1003'); await title('Vicerrectoría'); await btn('Abrir reporte').click();
    await submit('report'); await title('Reporte de ocupación y afluencia');
    const downloadPdf = page.waitForEvent('download');
    await btn('Descargar PDF').click();
    const pdf = await downloadPdf;
    assert.match(pdf.suggestedFilename(), /^Reporte-COTECNOVA-.+\.pdf$/);
    const pdfBytes = await fs.readFile(await pdf.path());
    assert.equal(pdfBytes.subarray(0,5).toString(),'%PDF-');
    if (process.env.REPORT_PDF) await fs.writeFile(process.env.REPORT_PDF,pdfBytes);
    await form('report').locator('[name=from]').fill('2020-01-01');
    await form('report').locator('[name=through]').fill('2020-01-02');
    await submit('report'); await notice(/No existen registros suficientes/);
    assert.equal(await btn('Descargar PDF').count(),0);
    await logout();

    // Administración: nueva cuenta, actualización y revocación de acceso.
    await login('3001'); await title('Cuentas de vigilancia');
    await btn('Crear cuenta de vigilancia').click();
    await form('save-guard').locator('[name=id]').fill('2999');
    await form('save-guard').locator('[name=password]').fill('Guardia123');
    await submit('save-guard'); await notice(/Cuenta 2999 creada/);
    const saved = (await state()).accounts.find(a=>a.id==='2999');
    assert(saved.active && saved.role==='guard' && saved.credentials.hash);
    await logout(); await login('2999','Guardia123'); await title('Portería'); await logout();
    await login('3001'); await title('Cuentas de vigilancia');
    await page.locator('[data-action=edit-guard][data-value="2999"]').click();
    await form('save-guard').locator('[name=password]').fill('NuevaGuardia123');
    await form('save-guard').locator('[name=state]').selectOption('inactive');
    await submit('save-guard'); await notice(/2999 actualizada/);
    await logout(); await login('2999','NuevaGuardia123'); await notice(/Cuenta inactiva/);
    await page.reload(); await title('Iniciar sesión');
    assert((await state()).accounts.find(a=>a.id==='2999'&&!a.active));
    await page.setViewportSize({ width: 1366, height: 768 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth),1366);
    assert.deepEqual(errors, []);
    console.log('OK: ingreso/salida, moto compartida, QR PNG y firma, cámara simulada, inactivación, aforo, cuentas, reporte PDF y persistencia.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
