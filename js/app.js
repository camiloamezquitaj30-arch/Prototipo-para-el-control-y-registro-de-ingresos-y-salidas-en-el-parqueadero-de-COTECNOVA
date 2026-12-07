'use strict';

const CAPACITY = 80;
const PERSONAL_LIMIT = 2;
const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const STORAGE_KEY = 'cotecnova-parqueadero-v2';
const DEMO_PASSWORD = 'Demo1234';
const INSTITUTION_ERROR = 'No se pudo verificar la vinculación. Intente más tarde.';
const ROLE_NAMES = {
  member: 'Miembro',
  guard: 'Vigilante',
  vice: 'Vicerrectora',
  admin: 'Administrador TI',
};
const REASONS = [
  'El rostro no coincide con la fotografía',
  'Los datos del vehículo no coinciden',
  'El motociclista se niega a retirar el casco',
  'Permiso no vigente',
  'Aforo completo',
  'La placa ya registra un ingreso abierto',
  'Otro motivo',
];
const CENSUS = Object.freeze({
  '1001': { name: 'Laura Méndez', role: 'member', label: 'Estudiante', active: true, portrait: 'laura', schedule: 'Diurna' },
  '1002': { name: 'Andrés Ríos', role: 'member', label: 'Docente', active: true, portrait: 'andres', schedule: 'Diurna' },
  '1003': { name: 'Clara Morales', role: 'vice', label: 'Vicerrectora', active: true, portrait: 'clara', schedule: 'Diurna' },
  '1004': { name: 'Sofía Gil', role: 'member', label: 'Administrativa', active: true, portrait: 'sofia', schedule: 'Diurna' },
  '1005': { name: 'Martín Vega', role: 'member', label: 'Estudiante', active: false, portrait: 'martin', schedule: 'Nocturna' },
});
const dateFormat = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'medium',
});
const dayFormat = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota', year: 'numeric', month: 'short', day: '2-digit',
});
const bogotaDateParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
});
const decimal = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });
const app = document.querySelector('#app');
const accountBar = document.querySelector('#account');
const notice = document.querySelector('#notice');

function dateKey(time = Date.now()) {
  const parts = bogotaDateParts.formatToParts(time);
  const value = type => parts.find(part => part.type === type).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function dayStart(key) {
  const time = Date.parse(`${key}T00:00:00-05:00`);
  return Number.isFinite(time) && dateKey(time) === key ? time : NaN;
}

async function seed() {
  const yesterday = dayStart(dateKey()) - DAY;
  const accounts = [
    { id: '1001', role: 'member', active: true },
    { id: '1002', role: 'member', active: true },
    { id: '1003', role: 'vice', active: true },
    { id: '1005', role: 'member', active: true },
    { id: '2001', role: 'guard', active: true },
    { id: '2002', role: 'guard', active: false },
    { id: '3001', role: 'admin', active: true },
  ];
  const securedAccounts = await Promise.all(accounts.map(async account => ({
    ...account, credentials: await Credentials.password(DEMO_PASSWORD),
  })));
  const qrSecret = Credentials.secret();
  const credentials = await Promise.all([1, 2, 3, 4].map(() => Credentials.issue(qrSecret)));
  return {
    qrSecret,
    sequence: 5,
    outage: false,
    accounts: securedAccounts,
    vehicles: [
      { plate: 'ABC12D', type: 'Motocicleta', owner: '1001' },
      { plate: 'HIS45C', type: 'Motocicleta', owner: '1001' },
      { plate: 'VEN55A', type: 'Motocicleta', owner: '1005' },
    ],
    permits: [
      { id: '1', user: '1001', plate: 'ABC12D', active: true, token: credentials[0], created: yesterday },
      { id: '2', user: '1002', plate: 'ABC12D', active: true, token: credentials[1], created: yesterday },
      { id: '3', user: '1001', plate: 'HIS45C', active: false, token: credentials[2], created: yesterday },
      { id: '4', user: '1005', plate: 'VEN55A', active: true, token: credentials[3], created: yesterday },
    ],
    visits: [{
      id: '5', plate: 'ABC12D', permit: '1', user: '1001', entered: yesterday + 8 * 60 * MINUTE,
      exited: yesterday + 10 * 60 * MINUTE, enteredBy: '2001', exitedBy: '2001',
    }],
    rejections: [],
  };
}

let storageWorks = true;
function loadState() {
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    storageWorks = false;
    return null;
  }
}

let data;
let session = null;
let page = 'login';
let activationId = null;
let vehicleFlow = null;
let editId = null;
let reportState = null;
let authPrefill = '';
let gate = newGate();

function newGate(mode = 'entry') {
  return { mode, method: 'manual', plate: '', driver: '', query: '', result: null, receipt: null, error: '', rejecting: false };
}

function persist() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    storageWorks = false;
  }
}

function person(id) {
  return Object.hasOwn(CENSUS, id) ? CENSUS[id] : null;
}

function census(id) {
  check(!data.outage, INSTITUTION_ERROR);
  return person(id);
}

function findAccount(id) { return data.accounts.find(account => account.id === id); }
function vehicle(plate) { return data.vehicles.find(item => item.plate === plate); }
function permit(id) { return data.permits.find(item => item.id === id); }
function openVisit(plate) { return data.visits.find(visit => !visit.exited && visit.plate === plate); }
function occupied() { return data.visits.filter(visit => !visit.exited).length; }
function personalCount(id) { return data.permits.filter(p => p.user === id && p.active).length; }
function sharedDrivers(item) {
  return data.permits.filter(p => p.plate === item.plate && p.user !== item.owner && p.active);
}
function nextId() { return String(++data.sequence); }
function normalizedPlate(value) { return value.toUpperCase().replace(/[\s-]+/g, ''); }
function displayPlate(plate) { return `${plate.slice(0, 3)}-${plate.slice(3)}`; }
function formattedPlateInput(value) {
  const plate = normalizedPlate(value);
  return validPlate(plate) ? displayPlate(plate) : value;
}


function validPlate(plate) { return /^[A-Z]{3}\d{2}[A-Z0-9]$/.test(plate); }
function validId(id) { return /^\d{4,12}$/.test(id); }
function isInstitutional(role) { return role === 'member' || role === 'vice'; }

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function authorizeRole(...roles) {
  const account = session && findAccount(session);
  check(account?.active && roles.includes(account.role), 'No tienes acceso a esta operación.');
  if (isInstitutional(account.role)) {
    const profile = census(account.id);
    check(profile?.active && profile.role === account.role, 'Tu vinculación no está vigente. Consulta con Registro y Control.');
  }
  return account;
}

async function connect(id, password) {
  const account = findAccount(id);
  check(account?.credentials, 'Usuario o contraseña inválidos.');
  const credentials = await Credentials.password(password, account.credentials.salt);
  check(credentials.hash === account.credentials.hash, 'Usuario o contraseña inválidos.');
  if (isInstitutional(account.role)) {
    const profile = census(id);
    check(profile?.active && profile.role === account.role, 'Tu vinculación no está vigente. Consulta con Registro y Control.');
  }
  check(account.active && Object.hasOwn(ROLE_NAMES, account.role), 'Cuenta inactiva o sin un rol autorizado.');
  session = account.id;
  authPrefill = '';
  const home = { member: 'vehicles', vice: 'vice', guard: 'gate', admin: 'admin' };
  navigate(home[account.role]);
}

function activationCandidate(id) {
  check(validId(id), 'Escribe una cédula de 4 a 12 dígitos.');
  const profile = census(id);
  check(profile, 'La cédula no figura en el censo. Consulta con Registro y Control.');
  check(profile.active && isInstitutional(profile.role), 'La vinculación no está vigente. Consulta con Registro y Control.');
  check(!findAccount(id), 'Esta cédula ya tiene una cuenta activada.');
  return profile;
}

async function addPermit(user, plate) {
  const token = await Credentials.issue(data.qrSecret);
  data.permits.push({ id: nextId(), user, plate, active: true, token, created: Date.now() });
}

function ownedActivePermit(id, roleAccount) {
  const selected = permit(id);
  check(selected?.active && selected.user === roleAccount.id, 'Ese permiso no está activo en tu cuenta.');
  return selected;
}

function eligibility(selected) {
  const profile = census(selected.user);
  if (!selected.active) return 'El permiso está inactivo.';
  if (!profile?.active) return 'La vinculación institucional del conductor no está vigente.';
  if (findAccount(selected.user)?.active === false) return 'La cuenta del conductor está inactiva.';
  return '';
}

function entryBlock(selected) {
  const denial = eligibility(selected);
  if (denial) return denial;
  if (openVisit(selected.plate)) return 'La placa ya está dentro. Registra la salida antes de autorizar otro ingreso.';
  if (occupied() >= CAPACITY) return 'Aforo completo. Se alcanzó el máximo de 80 cupos.';
  return '';
}

async function lookup(values) {
  const exit = gate.mode === 'exit';
  let selected, plate, driver;
  if (gate.method === 'qr') {
    const token = (values.query || '').trim();
    check(token, 'Escanea un QR, carga su imagen o escribe el token de la credencial.');
    const authentic = await Credentials.authentic(data.qrSecret, token);
    selected = authentic && data.permits.find(p => p.token === token);
    check(selected?.active, exit
      ? 'QR inválido o revocado. Si el vehículo está dentro, consulta por placa y cédula del conductor.'
      : 'Acceso denegado. El código QR es inválido o está revocado.');
    ({ plate, user: driver } = selected);
  } else {
    plate = normalizedPlate(values.plate || '');
    driver = (values.driver || '').trim();
    check(validPlate(plate), 'Escribe una placa válida, por ejemplo ABC-12D.');
    check(validId(driver), 'Escribe la cédula del conductor (4 a 12 dígitos).');
  }

  if (exit) {
    check(vehicle(plate) || data.visits.some(item => item.plate === plate), 'La placa no existe en los registros.');
    check(person(driver), 'La cédula no existe en los registros de conductores.');
    const visit = openVisit(plate);
    check(visit, 'El vehículo no tiene un ingreso activo pendiente de salida.');
    check(visit.user === driver, 'La cédula no coincide con el conductor registrado en el ingreso activo.');
    return { kind: 'exit', id: visit.id, qrPermit: selected?.id };
  }

  check(!data.outage, INSTITUTION_ERROR);
  if (gate.method === 'manual') {
    const matches = data.permits.filter(p => p.plate === plate && p.user === driver);
    check(matches.length, 'No se encontraron registros asociados a la placa y cédula ingresadas.');
    selected = matches.find(p => p.active) || matches[matches.length - 1];
  }
  const denial = eligibility(selected);
  check(!denial, `Acceso denegado. ${denial}`);
  return { kind: 'permit', id: selected.id };
}

function buildReport(from, through, now = Date.now()) {
  const first = dayStart(from);
  const last = dayStart(through);
  check(Number.isFinite(first) && Number.isFinite(last) && first <= last, 'Selecciona un rango de fechas válido.');
  const latest = dayStart(dateKey(now));
  check(first <= latest, 'El periodo todavía no comienza.');
  const end = Math.min(last, latest) + DAY;
  const visits = data.visits.filter(visit => visit.entered < end && (!visit.exited || visit.exited >= first));
  const entries = visits.filter(visit => visit.entered >= first).length;
  const exits = visits.filter(visit => visit.exited && visit.exited < end).length;
  check(entries && exits, 'No existen registros suficientes. Selecciona un periodo con al menos un ingreso y una salida.');
  const days = [];
  for (let day = first; day < end; day += DAY) {
    const boundary = day + DAY;
    const minutes = visits.reduce((total, visit) => {
      const overlap = Math.min(boundary, visit.exited || now) - Math.max(day, visit.entered);
      return total + Math.max(0, overlap) / MINUTE;
    }, 0);
    days.push({
      day,
      entries: visits.filter(visit => visit.entered >= day && visit.entered < boundary).length,
      exits: visits.filter(visit => visit.exited >= day && visit.exited < boundary).length,
      average: minutes / (DAY / MINUTE),
    });
  }
  return { from, through: dateKey(end - 1), entries, exits, days };
}

/* QR versión 4-L, modo byte y máscara 0: solo contiene un identificador aleatorio y su firma local. */
function qrImage(token) {
  const size = 33;
  const dataLength = 80;
  const errorLength = 20;
  const bits = [];
  function append(number, length) {
    for (let i = length - 1; i >= 0; i--) bits.push((number >>> i) & 1);
  }
  append(4, 4);
  append(token.length, 8);
  for (const char of token) append(char.charCodeAt(0), 8);
  append(0, 4);
  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    codewords.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
  }
  for (let pad = 0; codewords.length < dataLength; pad++) codewords.push(pad % 2 ? 0x11 : 0xec);

  function multiply(a, b) {
    let product = 0;
    while (b) {
      if (b & 1) product ^= a;
      a <<= 1;
      if (a & 0x100) a ^= 0x11d;
      b >>>= 1;
    }
    return product;
  }
  const generator = Array(errorLength).fill(0);
  generator[errorLength - 1] = 1;
  for (let i = 0, root = 1; i < errorLength; i++, root = multiply(root, 2)) {
    for (let j = 0; j < errorLength; j++) {
      generator[j] = multiply(generator[j], root) ^ (generator[j + 1] || 0);
    }
  }
  const remainder = Array(errorLength).fill(0);
  for (const byte of codewords) {
    const factor = byte ^ remainder.shift();
    remainder.push(0);
    generator.forEach((coefficient, i) => { remainder[i] ^= multiply(coefficient, factor); });
  }
  bits.length = 0;
  for (const byte of [...codewords, ...remainder]) append(byte, 8);
  const matrix = Array.from({ length: size }, () => Array(size).fill(null));
  const set = (x, y, on) => { matrix[y][x] = Boolean(on); };

  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        if (cx + dx < 0 || cx + dx >= size || cy + dy < 0 || cy + dy >= size) continue;
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, distance !== 2 && distance !== 4);
      }
    }
  }
  for (let i = 8; i < size - 8; i++) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      set(26 + dx, 26 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }
  const format = 0x77c4; // Corrección L y máscara 0.
  const formatBit = i => (format >>> i) & 1;
  for (let i = 0; i <= 5; i++) set(8, i, formatBit(i));
  set(8, 7, formatBit(6));
  set(8, 8, formatBit(7));
  set(7, 8, formatBit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, formatBit(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, formatBit(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, formatBit(i));
  set(8, size - 8, true);
  let offset = 0;
  let upwards = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right--;
    for (let row = 0; row < size; row++) {
      const y = upwards ? size - 1 - row : row;
      for (const x of [right, right - 1]) {
        if (matrix[y][x] !== null) continue;
        set(x, y, (bits[offset++] || 0) ^ ((x + y) % 2 === 0));
      }
    }
    upwards = !upwards;
  }
  const canvas = document.createElement('canvas');
  const scale = 8;
  canvas.width = canvas.height = (size + 8) * scale;
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000000';
  matrix.forEach((row, y) => row.forEach((on, x) => {
    if (on) context.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
  }));
  return canvas.toDataURL('image/png');
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function button(label, action, variant = 'secondary', value = '') {
  return `<button type="button" class="btn ${variant}" data-action="${action}" data-value="${escapeHtml(value)}">${label}</button>`;
}

function submit(label, variant = '') {
  return `<button class="btn ${variant}" type="submit">${label}</button>`;
}

function nav(label, target, variant = 'secondary') {
  return button(label, 'navigate', variant, target);
}

function heading(title, subtitle = '', section = '') {
  return `<div class="heading">
    ${section ? `<p class="eyebrow">${section}</p>` : ''}
    <h1 data-focus tabindex="-1">${title}</h1>
    ${subtitle ? `<p>${subtitle}</p>` : ''}
  </div>`;
}

function status(active, words = ['Activo', 'Inactivo']) {
  return `<span class="pill ${active ? '' : 'inactive'}">${words[active ? 0 : 1]}</span>`;
}

function readout(entries) {
  return `<dl class="readout">${entries.map(([label, value]) =>
    `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`
  ).join('')}</dl>`;
}

function portrait(profile, mini = false) {
  return `<img class="avatar ${mini ? 'mini' : ''}" src="retratos/${profile.portrait}.png"
    width="${mini ? 43 : 112}" height="${mini ? 47 : 126}"
    alt="${mini ? '' : `Retrato ficticio de ${escapeHtml(profile.name)}`}">`;
}

function outageControl() {
  return `<label class="check"><input type="checkbox" data-setting="outage" ${data.outage ? 'checked' : ''}>
    <span>Simular consulta institucional no disponible</span></label>`;
}

function loginView() {
  return `<div class="auth-grid">
    <section class="hero">
      <div>
        <h1 data-focus tabindex="-1">Parqueadero COTECNOVA</h1>
        <p>Gestiona tus permisos vehiculares o accede al módulo asignado a tu cuenta.</p>
      </div>
      <div class="hero-summary"><strong>80</strong><small>cupos de estacionamiento</small></div>
    </section>
    <section class="panel auth-column">
      <div class="section-head">
        <h2>Iniciar sesión</h2><p>Usa tus credenciales del parqueadero.</p>
      </div>
      <form class="stack" data-form="login">
        <label>Usuario (cédula)<input id="username" name="id" inputmode="numeric" autocomplete="username" required
          maxlength="12" value="${escapeHtml(authPrefill)}"></label>
        <label>Contraseña<input id="password" name="password" type="password" autocomplete="current-password" required maxlength="64"></label>
        ${submit('Iniciar sesión', 'full')}
      </form>
      <div class="quick inline">${nav('Activar cuenta', 'activate')}</div>
      <hr>
      <h3>Accesos de prueba</h3>
      <p class="form-help muted-line">Selecciona un perfil para rellenar el formulario.</p>
      <div class="grid-2 quick">
        ${button('Miembro', 'quick', 'secondary', '1001')}
        ${button('Vigilante', 'quick', 'secondary', '2001')}
        ${button('Vicerrectora', 'quick', 'secondary', '1003')}
        ${button('Administrador TI', 'quick', 'secondary', '3001')}
      </div>
      <details class="demo-controls" ${data.outage ? 'open' : ''}>
        <summary>Más opciones de demo</summary>
        <div class="stack">
          <div class="inline">
            ${button('Miembro asociado', 'quick', 'secondary', '1002')}
            ${button('Vigilante inactivo', 'quick', 'secondary', '2002')}
          </div>
          ${outageControl()}
          ${button('Restablecer datos de demo', 'navigate', 'danger-outline', 'reset')}
          ${storageWorks ? '' : '<p class="hint warning">El navegador bloqueó el almacenamiento local. Los cambios durarán hasta cerrar o recargar la página.</p>'}
        </div>
      </details>
    </section>
  </div>`;
}

function activationView() {
  const profile = activationId && person(activationId);
  return `<div class="narrow">
    <div class="back">${nav('Volver al acceso', 'login')}</div>
    ${heading('Activar cuenta', 'Verifica tu cédula institucional y crea tu contraseña.')}
    ${profile ? `<form class="panel stack" data-form="activate-account">
      ${readout([['Nombre', profile.name], ['Rol institucional', profile.label], ['Cédula', activationId]])}
      <label>Nueva contraseña<input name="password" type="password" minlength="8" maxlength="64"
        autocomplete="new-password" required><span class="form-help">Al menos 8 caracteres.</span></label>
      <label>Confirmar contraseña<input name="confirm" type="password" maxlength="64" autocomplete="new-password" required></label>
      <div class="inline">${submit('Activar cuenta')}${button('Cambiar cédula', 'clear-activation')}</div>
    </form>` : `<form class="panel stack" data-form="check-census">
      <label>Cédula institucional<input name="id" inputmode="numeric" maxlength="12" required></label>
      <p class="form-help">Prueba con la cédula 1004, vigente y sin cuenta inicial.</p>
      <div>${submit('Verificar vinculación')}</div>
    </form>`}
  </div>`;
}

function vehicleConnections(label, ids) {
  if (!ids.length) return '';
  return `<div class="vehicle-connections">
    <p class="connection-label">${label}</p>
    <ul class="connection-list" role="list">${ids.map(id => `<li>
      <strong>${escapeHtml(person(id).name)}</strong><span>Cédula ${escapeHtml(id)}</span>
    </li>`).join('')}</ul>
  </div>`;
}

function vehiclesView(account) {
  const mine = data.permits.filter(p => p.user === account.id);
  mine.sort((a, b) => Number(b.active) - Number(a.active));
  const count = personalCount(account.id);
  return `<div class="stack-lg">
    <div>
      ${account.role === 'vice' ? `<div class="back">${nav('Volver a Vicerrectoría', 'vice')}</div>` : ''}
      ${heading('Mis vehículos', 'Consulta tus permisos y administra tus vehículos propios y compartidos.', 'Autogestión vehicular')}
      <section class="panel quota split">
        <div><p class="eyebrow">Cupo personal</p><strong>${count} de 2</strong> permisos activos</div>
        ${nav('Registrar vehículo', 'register', '')}
      </section>
    </div>
    ${mine.length ? `<ul class="list">${mine.map(p => {
      const item = vehicle(p.plate);
      const owner = item.owner === account.id;
      const connections = owner ? sharedDrivers(item).map(driver => driver.user) : [item.owner];
      return `<li class="panel vehicle">
        <div class="split">
          <div><h3 class="plate">${displayPlate(p.plate)}</h3><p class="quiet">${item.type}${item.model ? ' · ' + escapeHtml(item.model) : ''} · ${owner ? 'Titular' : 'Compartido'}</p></div>
          ${status(p.active)}
        </div>
        ${vehicleConnections(owner ? 'Compartido con' : 'Compartido por', connections)}
        ${p.active ? `<div class="inline actions">
          ${button('Ver credencial QR', 'vehicle-flow', 'secondary', `qr:${p.id}`)}
          ${owner ? button('Asociar conductor', 'vehicle-flow', 'secondary', `share:${p.id}`) : ''}
          ${button('Inactivar permiso', 'vehicle-flow', 'danger-outline', `deactivate:${p.id}`)}
        </div>` : '<p class="muted-line">Credencial QR revocada.</p>'}
      </li>`;
    }).join('')}</ul>` : '<p class="empty">Aún no tienes vehículos vinculados.</p>'}
  </div>`;
}

function registerView() {
  return `<div class="narrow">
    <div class="back">${nav('Volver a Mis vehículos', 'vehicles')}</div>
    ${heading('Registrar vehículo', 'Ingresa la placa y el tipo del vehículo.', 'Autogestión vehicular')}
    <form class="panel stack" data-form="register">
      <label>Placa<input name="plate" data-setting="plate" placeholder="Ej. HDS-02E" autocapitalize="characters"
        spellcheck="false" maxlength="12" required>
        <span class="form-help">Escribe la placa con guion. Ejemplos: HDS-02E o ABC-123.</span></label>
      <label>Tipo de vehículo<select name="type" required>
        <option value="">Selecciona un tipo</option><option>Motocicleta</option><option>Automóvil</option>
      </select></label>
      <label>Modelo (opcional)<input name="model" maxlength="40" placeholder="Ej. 2024" autocomplete="off"></label>
      <div class="inline">${submit('Guardar vehículo')}${nav('Cancelar', 'vehicles')}</div>
    </form>
  </div>`;
}

function vehicleFlowView() {
  const selected = permit(vehicleFlow.id);
  const plate = displayPlate(selected.plate);
  const type = vehicle(selected.plate).type;
  const name = { qr: 'Credencial QR', share: 'Asociar conductor', deactivate: 'Inactivar permiso' };
  let content;
  if (vehicleFlow.kind === 'qr') {
    const image = qrImage(selected.token);
    content = `<section class="panel stack align-start">
      <img class="qr-image" width="296" height="296" alt="Código QR del permiso de ${plate}" src="${image}">
      <div><strong>Token para consulta alternativa</strong><br><code class="qr-token">${selected.token}</code></div>
      <div><a class="btn" download="credencial-qr-${plate}.png" href="${image}">Descargar QR (PNG)</a></div>
      <p class="form-help">Credencial de demo: la firma se verifica con los datos locales. El QR no contiene cédula, nombre ni placa.</p>
    </section>`;
  } else if (vehicleFlow.kind === 'share') {
    content = `<form class="panel stack" data-form="share">
      <label>Cédula del conductor<input name="id" inputmode="numeric" maxlength="12" required></label>
      <p class="form-help">El conductor debe estar vigente, tener un cupo personal disponible y nunca haber estado asociado a esta placa.</p>
      <div class="inline">${submit('Guardar asociación')}${nav('Cancelar', 'vehicles')}</div>
    </form>`;
  } else {
    content = `<form class="panel stack" data-form="deactivate">
      <p>Se revocará tu credencial QR y se liberará un cupo personal. Los demás conductores conservarán sus permisos.</p>
      ${openVisit(selected.plate) ? '<p class="hint warning">Hay un ingreso abierto. Portería podrá registrar la salida con la placa y la cédula del conductor.</p>' : ''}
      <div class="inline">${submit('Confirmar inactivación', 'danger')}${nav('Cancelar', 'vehicles')}</div>
    </form>`;
  }
  return `<div class="narrow">
    <div class="back">${nav('Volver a Mis vehículos', 'vehicles')}</div>
    ${heading(name[vehicleFlow.kind], `${plate} · ${type}`, 'Autogestión vehicular')}
    ${content}
  </div>`;
}

function segments(label, action, current, values) {
  return `<div class="segments" role="group" aria-label="${label}">
    ${values.map(([key, name]) => `<button type="button" class="btn" data-action="${action}"
      data-value="${key}" aria-pressed="${current === key}">${name}</button>`).join('')}
  </div>`;
}

function occupancyView() {
  const used = occupied();
  const free = CAPACITY - used;
  return `<div class="occupancy ${free ? '' : 'full-house'}" aria-label="Aforo del parqueadero" aria-live="polite">
    <div><small>Aforo ocupado</small><strong>${used} / ${CAPACITY}</strong></div>
    <span class="available">${free ? `${free} ${free === 1 ? 'cupo disponible' : 'cupos disponibles'}` : 'Aforo completo'}</span>
  </div>`;
}

function lookupView() {
  const isEntry = gate.mode === 'entry';
  const isQr = gate.method === 'qr';
  const qr = `<label class="wide-lookup">Token QR
      <input id="lookup-input" name="query" placeholder="Pega el token de la credencial"
        value="${escapeHtml(gate.query)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="180" required></label>`;
  const manual = `<label>Placa del vehículo
      <input id="lookup-input" name="plate" data-setting="plate" placeholder="Ej. ABC-12D"
        value="${escapeHtml(gate.plate)}" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="12" required></label>
    <label>Cédula del conductor
      <input name="driver" inputmode="numeric" placeholder="Ej. 1002" value="${escapeHtml(gate.driver)}"
        autocomplete="off" maxlength="12" required></label>`;
  return `<section class="panel stack" aria-label="Consultar en portería">
    ${segments('Método de consulta', 'method', gate.method, [['manual', 'Búsqueda manual'], ['qr', 'Código QR']])}
    ${isQr ? `<div class="stack qr-controls">
      <div class="inline">
        ${button('Abrir cámara', 'camera-open')}
        <label class="qr-file">Cargar imagen del QR<input type="file" accept="image/*" data-setting="qr-image"></label>
      </div>
      <div class="stack qr-camera" hidden>
        <video playsinline muted aria-label="Vista previa de la cámara"></video>
        <p class="form-help">Centra el código QR dentro de la cámara.</p>
        <div>${button('Cerrar cámara', 'camera-close')}</div>
      </div>
    </div>` : ''}
    <form class="lookup-row" data-form="lookup">
      ${isQr ? qr : manual}
      ${submit(isEntry ? 'Consultar' : 'Consultar ingreso abierto')}
    </form>
    ${isQr ? `<details class="demo-controls">
      <summary>Usar una credencial de prueba</summary>
      <div class="inline">
        ${button('Usar QR de Laura', 'sample-qr', 'secondary', '1')}
        ${button('Usar QR de Andrés', 'sample-qr', 'secondary', '2')}
        ${button('Usar QR revocado', 'sample-qr', 'secondary', '3')}
      </div>
    </details>` : `<p class="form-help">${isEntry
      ? 'Escribe ambos datos. Consultar no registra el ingreso.'
      : 'Usa la cédula del conductor que registró el ingreso, sea titular o asociado.'}</p>`}
  </section>`;
}

function gateResult() {
  if (gate.error) return `<p class="hint error" data-result tabindex="-1">${escapeHtml(gate.error)}</p>`;
  if (gate.receipt) {
    const { visit, label, details } = gate.receipt;
    return `<section class="panel receipt stack" data-result tabindex="-1">
      <h2>${label}</h2><p><strong>${displayPlate(visit.plate)}</strong> · ${escapeHtml(details)}</p>
      <div class="inline">${button('Nueva consulta', 'clear-gate')}${gate.mode === 'entry' && visit.entered ? button('Cambiar a Salida', 'mode', 'secondary', 'exit') : ''}</div>
    </section>`;
  }
  if (!gate.result) return '';
  if (gate.result.kind === 'exit') {
    const visit = data.visits.find(item => item.id === gate.result.id);
    return `<section class="panel stack" data-result tabindex="-1">
      <h2>Confirmar salida</h2>
      ${readout([['Placa', displayPlate(visit.plate)], ['Hora de entrada', dateFormat.format(visit.entered)],
        ['Conductor de ingreso', person(visit.user)?.name || 'Conductor de demo'], ['Cédula', visit.user],
        ['Estado', 'Ingreso abierto']])}
      <div class="inline action-row">${button('Confirmar salida', 'confirm-exit', '')}${button('Cancelar', 'clear-gate')}</div>
    </section>`;
  }
  const selected = permit(gate.result.id);
  const profile = person(selected.user);
  const item = vehicle(selected.plate);
  const denial = data.outage ? INSTITUTION_ERROR : eligibility(selected);
  const blocked = denial || entryBlock(selected);
  const isShared = sharedDrivers(item).length > 0 || item.owner !== selected.user;
  return `<section class="panel stack" data-result tabindex="-1">
    <div class="split"><h2>Ficha del conductor</h2>
      ${denial ? '<span class="pill alert">Acceso denegado</span>' : status(true, ['Permiso vigente'])}</div>
    ${denial ? '' : `<div class="person">
      ${portrait(profile)}
      <div><h3>${profile.name}</h3><p>${profile.label}</p><p class="quiet">Cédula ${selected.user}</p><small>Retrato ficticio</small></div>
    </div>`}
    ${readout([['Placa', displayPlate(selected.plate)], ['Tipo', item.type],
      ['Vehículo compartido', isShared ? 'Sí' : 'No'], ['Vehículo', openVisit(selected.plate) ? 'Dentro del parqueadero' : 'Fuera del parqueadero']])}
    ${blocked ? `<p class="hint error">${escapeHtml(blocked)}</p>` : ''}
    ${gate.rejecting ? `<form class="stack" data-form="reject">
      <h3>Denegar ingreso</h3>
      <label>Motivo del rechazo<select name="reason" required><option value="">Selecciona un motivo</option>
        ${REASONS.map(reason => `<option>${reason}</option>`).join('')}
      </select></label>
      <div class="inline action-row">${submit('Guardar rechazo', 'danger')}${button('Cancelar rechazo', 'cancel-reject')}</div>
    </form>` : `<form class="stack" data-form="authorize">
      ${blocked ? '' : `<label class="check"><input type="checkbox" name="visual" required>
        <span>Verifiqué el rostro y el vehículo.${item.type === 'Motocicleta' ? ' El conductor se retiró el casco.' : ''}</span></label>`}
      <div class="inline action-row">
        ${blocked ? '<button type="button" class="btn" disabled>Autorizar ingreso</button>' : submit('Autorizar ingreso')}
        ${button('Denegar ingreso', 'show-reject', 'danger-outline')}
        ${button('Nueva consulta', 'clear-gate')}
      </div>
    </form>`}
  </section>`;
}

function recentDecisions() {
  const activity = [
    ...data.rejections.map(r => ({
      time: r.time, label: 'Rechazo', plate: r.plate, text: r.reason,
    })),
    ...data.visits.filter(v => !v.fixture || v.exited).map(v => v.exited ? ({
      time: v.exited, label: 'Salida', plate: v.plate,
      text: `Entrada: ${dateFormat.format(v.entered)}`,
    }) : ({ time: v.entered, label: 'Ingreso', plate: v.plate, text: 'Ingreso abierto' })),
  ].sort((a, b) => b.time - a.time).slice(0, 8);
  return activity.length ? `<ul class="list">${activity.map(event => `<li>
    <strong>${displayPlate(event.plate)} · ${event.label}</strong><br><small>${dateFormat.format(event.time)} · ${escapeHtml(event.text)}</small>
  </li>`).join('')}</ul>` : '<p>Sin decisiones registradas.</p>';
}

function gateView() {
  return `<div class="gate">
    ${heading('Portería', 'Consulta un permiso o registra la salida de un vehículo.')}
    <div class="gate-dock">
      ${occupancyView()}
      ${segments('Modo de portería', 'mode', gate.mode, [['entry', 'Ingreso'], ['exit', 'Salida']])}
    </div>
    <div class="stack gate-body">
      ${lookupView()}
      ${gateResult()}
      <details class="panel fold">
        <summary>Últimas decisiones</summary><div>${recentDecisions()}</div>
      </details>
      <details class="panel fold" ${data.outage ? 'open' : ''}>
        <summary>Escenarios de demo</summary>
        <div class="stack">
          <p class="form-help">Completa hasta 79 ingresos abiertos para probar el último cupo. Si se creó DEM-00A, prueba su salida con la cédula ficticia 1001.</p>
          <div>${button('Preparar 79 cupos ocupados', 'fill-occupancy')}</div>
          ${outageControl()}
        </div>
      </details>
    </div>
  </div>`;
}

function viceView() {
  return `<div>
    ${heading('Vicerrectoría', 'Selecciona el módulo que quieres abrir.')}
    <div class="grid-2 single-mobile">
      <section class="panel role-link">
        <h2>Autogestión vehicular</h2><p class="muted-line">Administra los permisos de tus propios vehículos y los compartidos.</p>
        ${nav('Ir a Mis vehículos', 'vehicles')}
      </section>
      <section class="panel role-link">
        <h2>Ocupación y afluencia</h2><p class="muted-line">Consulta ingresos, salidas y ocupación promedio por día.</p>
        ${nav('Abrir reporte', 'report', '')}
      </section>
    </div>
  </div>`;
}

function reportView() {
  const { from, through, report, period } = reportState;
  const year = Number(dateKey().slice(0, 4));
  const periods = [
    ['recent', 'Últimos 7 días'], ['first', `Primer semestre de ${year}`],
    ['second', `Segundo semestre de ${year}`], ['custom', 'Rango personalizado'],
  ];
  return `<div class="stack-lg">
    <div class="no-print">
      <div class="back">${nav('Volver a Vicerrectoría', 'vice')}</div>
      ${heading('Ocupación y afluencia', 'Selecciona el periodo para consultar los movimientos.', 'Vicerrectoría')}
      <form class="panel stack" data-form="report">
        <label>Periodo<select name="period" data-setting="period">${periods.map(([id, label]) =>
          `<option value="${id}" ${period === id ? 'selected' : ''}>${label}</option>`
        ).join('')}</select></label>
        <div class="grid-2 single-mobile">
          <label>Desde<input name="from" type="date" value="${escapeHtml(from)}" required></label>
          <label>Hasta<input name="through" type="date" value="${escapeHtml(through)}" required></label>
        </div>
        <div class="inline">${submit('Generar reporte')}${report ? button('Descargar PDF', 'export-report') : ''}</div>
      </form>
    </div>
    ${report ? printableReport(report) : ''}
  </div>`;
}

function printableReport(report) {
  const { from, through, entries, exits, days } = report;
  return `<section class="panel stack" id="printable" tabindex="-1">
    <h2>Reporte de ocupación y afluencia</h2>
    <p>COTECNOVA · ${dayFormat.format(dayStart(from))} a ${dayFormat.format(dayStart(through))}</p>
    <div class="grid-2 report-metrics">
      <div class="hint"><span>Ingresos</span><strong>${entries}</strong></div>
      <div class="hint"><span>Salidas</span><strong>${exits}</strong></div>
    </div>
    <div class="report-table"><table aria-label="Ocupación y afluencia por día">
      <thead><tr><th scope="col">Fecha</th><th scope="col">Ingresos</th><th scope="col">Salidas</th><th scope="col">Ocupación prom. / 80</th></tr></thead>
      <tbody>${days.map(day => `<tr><th scope="row">${dayFormat.format(day.day)}</th>
        <td>${day.entries}</td><td>${day.exits}</td>
        <td>${decimal.format(day.average)} / 80 · ${decimal.format(day.average * 100 / CAPACITY)} %
          <meter min="0" max="${CAPACITY}" value="${day.average}" aria-label="Ocupación promedio"></meter>
        </td></tr>`).join('')}</tbody>
    </table></div>
    <p class="form-help">Demo · Hora de Colombia. Promedio diario = minutos de permanencia acumulados / 1.440.
      Los ingresos abiertos aportan hasta el momento de generar el reporte. Los rechazos no cuentan como ingresos.</p>
  </section>`;
}

function adminView() {
  const guards = data.accounts.filter(account => account.role === 'guard');
  const current = editId && findAccount(editId);
  const editing = page === 'account-edit';
  if (editing) {
    return `<div class="narrow">
      <div class="back">${nav('Volver a cuentas de vigilancia', 'admin')}</div>
      ${heading(current ? 'Editar cuenta de vigilancia' : 'Crear cuenta de vigilancia', 'El usuario de acceso es la cédula del vigilante.', 'Administración TI')}
      <form class="panel stack" data-form="save-guard">
        <label>Usuario (cédula)<input name="id" inputmode="numeric" maxlength="12" ${current ? `value="${current.id}" readonly` : ''}
          required autocomplete="off"></label>
        <label>${current ? 'Nueva contraseña' : 'Contraseña'}<input name="password" type="password" minlength="8" maxlength="64"
          autocomplete="new-password" ${current ? '' : 'required'}>
          <span class="form-help">${current ? 'Déjala vacía para conservar la contraseña actual.' : 'Al menos 8 caracteres.'}</span></label>
        <label>Estado<select name="state">
          <option value="active">Activa</option><option value="inactive" ${current && !current.active ? 'selected' : ''}>Inactiva</option>
        </select></label>
        <div class="inline">${submit('Guardar cuenta')}${nav('Cancelar', 'admin')}</div>
      </form>
    </div>`;
  }
  return `<div class="stack-lg">
    <div>
      ${heading('Cuentas de vigilancia', 'Crea cuentas operativas, actualiza sus contraseñas o controla su acceso.', 'Administración TI')}
      ${button('Crear cuenta de vigilancia', 'edit-guard', '')}
    </div>
    <ul class="list">${guards.map(guard => `<li class="panel split">
      <div class="inline"><div><h3>${guard.id}</h3><small>Rol Vigilante</small></div>${status(guard.active, ['Activa', 'Inactiva'])}</div>
      <div class="inline">
        ${button('Editar', 'edit-guard', 'secondary', guard.id)}
        ${button(guard.active ? 'Desactivar' : 'Activar', 'toggle-guard', guard.active ? 'danger-outline' : 'secondary', guard.id)}
      </div>
    </li>`).join('')}</ul>
  </div>`;
}

function identityView(account) {
  if (!account) return '';
  return `<div class="identity">
    <div><strong>${person(account.id)?.name || account.id}</strong><small>${ROLE_NAMES[account.role]}</small></div>
    ${button('Cerrar sesión', 'logout', 'header-btn')}
  </div>`;
}

function render() {
  QRReader.stop();
  const account = session && findAccount(session);
  accountBar.innerHTML = identityView(account);
  switch (page) {
    case 'activate': app.innerHTML = activationView(); break;
    case 'vehicles': app.innerHTML = vehiclesView(account); break;
    case 'register': app.innerHTML = registerView(); break;
    case 'vehicle-flow': app.innerHTML = vehicleFlowView(); break;
    case 'gate': app.innerHTML = gateView(); break;
    case 'vice': app.innerHTML = viceView(); break;
    case 'report': app.innerHTML = reportView(); break;
    case 'admin':
    case 'account-edit': app.innerHTML = adminView(); break;
    case 'reset':
      app.innerHTML = `<div class="narrow">${heading('Restablecer datos de demo', 'Se borrarán los cambios de la demostración en este navegador.')}
        <div class="panel inline">${button('Confirmar restablecimiento', 'reset-data', 'danger')}${nav('Cancelar', 'login')}</div></div>`;
      break;
    default: app.innerHTML = loginView();
  }
}

function message(text = '', type = '') {
  notice.className = `notice ${type}`;
  notice.textContent = text;
  if (text && type === 'error') {
    notice.tabIndex = -1;
    notice.focus();
  }
}

function renderResult() {
  render();
  const target = app.querySelector('[data-result]');
  if (!target) return;
  target.focus({ preventScroll: true });
  const dock = app.querySelector('.gate-dock');
  const top = target.getBoundingClientRect().top;
  if (top >= window.innerHeight - 100 || top < dock.getBoundingClientRect().bottom) {
    const offset = dock.offsetHeight + 16;
    window.scrollTo(0, Math.max(0, window.scrollY + top - offset));
  }
}

function navigate(target) {
  if (target === 'vehicles' || target === 'register') authorizeRole('member', 'vice');
  if (target === 'vice' || target === 'report') authorizeRole('vice');
  if (target === 'gate') authorizeRole('guard');
  if (target === 'admin') authorizeRole('admin');
  if (target === 'report' && page !== 'report') {
    const now = Date.now();
    reportState = { from: dateKey(now - 6 * DAY), through: dateKey(now), period: 'recent', report: null };
  }
  if (target !== 'activate') activationId = null;
  if (target !== 'vehicle-flow') vehicleFlow = null;
  page = target;
  render();
  window.scrollTo(0, 0);
  app.querySelector('[data-focus]')?.focus({ preventScroll: true });
}

function fixtureOccupancy() {
  const used = occupied();
  if (used >= CAPACITY - 1) {
    message(`Ya hay ${used} cupos ocupados. Registra una salida para bajar el aforo.`);
    return;
  }
  const entered = Date.now();
  for (let i = 0, missing = CAPACITY - 1 - used; missing > 0; i++) {
    const plate = `DEM${String(i % 100).padStart(2, '0')}${String.fromCharCode(65 + Math.floor(i / 100))}`;
    if (vehicle(plate) || data.visits.some(visit => visit.plate === plate)) continue;
    data.visits.push({ id: nextId(), plate, user: '1001', permit: null, entered, exited: null, enteredBy: session, fixture: true });
    missing--;
  }
  persist();
  gate = newGate(gate.mode);
  render();
  message('Escenario preparado. Hay 79 cupos ocupados y queda un cupo disponible.');
}

function activeGateResult(kind, mode) {
  authorizeRole('guard');
  check(gate.mode === mode && gate.result?.kind === kind, 'Haz una nueva consulta.');
  return gate.result.id;
}

function openVehicleFlow(value) {
  const account = authorizeRole('member', 'vice');
  const [kind, id] = value.split(':');
  const selected = ownedActivePermit(id, account);
  if (kind === 'share') check(vehicle(selected.plate).owner === account.id, 'Solo el titular puede asociar a otro conductor.');
  vehicleFlow = { kind, id };
  navigate('vehicle-flow');
}

let pendingAction = Promise.resolve();
function run(action) {
  const execute = async () => {
    if (!data) return;
    if (storageWorks) data = loadState() || data;
    try {
      message();
      await action();
    } catch (error) {
      message(error.message, 'error');
    }
  };
  pendingAction = pendingAction.then(async () => {
    if (navigator.locks?.request && storageWorks) {
      try {
        await navigator.locks.request(STORAGE_KEY, execute);
        return;
      } catch { /* Algunos navegadores no permiten Web Locks con archivos locales. */ }
    }
    await execute();
  });
  return pendingAction;
}

async function consultGate(values) {
  authorizeRole('guard');
  if (gate.method === 'manual') {
    gate.plate = formattedPlateInput(values.plate || '');
    gate.driver = (values.driver || '').trim();
  } else {
    gate.query = (values.query || '').trim();
  }
  gate.receipt = null;
  gate.rejecting = false;
  gate.result = null;
  gate.error = '';
  try {
    gate.result = await lookup(values);
  } catch (error) {
    gate.error = error.message;
  }
  renderResult();
}

function receiveQr(token) {
  return run(() => {
    if (page === 'gate' && gate.method === 'qr') return consultGate({ query: token });
  });
}

const formActions = {
  login: values => connect(values.id.trim(), values.password),
  'check-census': values => {
    activationCandidate(values.id.trim());
    activationId = values.id.trim();
    render();
    app.querySelector('input[name=password]').focus();
  },
  'activate-account': async values => {
    const profile = activationCandidate(activationId || '');
    check(values.password.length >= 8 && values.password === values.confirm, 'Usa al menos 8 caracteres y confirma la misma contraseña.');
    const id = activationId;
    data.accounts.push({ id, credentials: await Credentials.password(values.password), role: profile.role, active: true });
    persist();
    authPrefill = id;
    navigate('login');
    message('Cuenta activada. Ya puedes iniciar sesión con tu contraseña.');
  },
  register: async values => {
    const account = authorizeRole('member', 'vice');
    const plate = normalizedPlate(values.plate);
    const model = (values.model || '').trim().slice(0, 40);
    check(validPlate(plate), 'Escribe una placa válida, por ejemplo HDS-02E o ABC-123.');
    check(['Motocicleta', 'Automóvil'].includes(values.type), 'Selecciona un tipo de vehículo.');
    check(personalCount(account.id) < PERSONAL_LIMIT, 'Límite alcanzado: tienes dos permisos activos entre propios y compartidos.');
    let existing = vehicle(plate);
    if (existing) {
      const hasActive = data.permits.some(p => p.plate === plate && p.active);
      check(!hasActive && !openVisit(plate), 'La placa ya está registrada y activa o tiene un ingreso abierto. Si es compartida, solicita autorización al titular.');
      check(existing.owner === account.id, 'La placa pertenece a otro titular. Solo su titular puede volver a registrarla.');
      existing.type = values.type;
      if (model) existing.model = model;
    } else {
      data.vehicles.push({ plate, type: values.type, model, owner: account.id });
    }
    await addPermit(account.id, plate);
    persist();
    navigate('vehicles');
    message(`Vehículo ${displayPlate(plate)} registrado. El permiso quedó activo.`);
  },
  share: async values => {
    const account = authorizeRole('member', 'vice');
    const selected = ownedActivePermit(vehicleFlow.id, account);
    check(vehicle(selected.plate).owner === account.id, 'Solo el titular puede asociar a otro conductor.');
    const id = values.id.trim();
    check(validId(id), 'Escribe una cédula de 4 a 12 dígitos.');
    const profile = census(id);
    check(profile?.active && isInstitutional(profile.role), 'El conductor no tiene vinculación institucional vigente.');
    check(!data.permits.some(p => p.plate === selected.plate && p.user === id), 'La persona ya figura vinculada a esa placa, incluso si su permiso está inactivo.');
    check(personalCount(id) < PERSONAL_LIMIT, 'El conductor ya tiene dos permisos activos y no dispone de un cupo personal.');
    await addPermit(id, selected.plate);
    persist();
    navigate('vehicles');
    message(`${profile.name} tiene su propio permiso y credencial para ${displayPlate(selected.plate)}.`);
  },
  deactivate: () => {
    const account = authorizeRole('member', 'vice');
    const selected = ownedActivePermit(vehicleFlow.id, account);
    selected.active = false;
    selected.revoked = Date.now();
    const stillOpen = openVisit(selected.plate);
    persist();
    navigate('vehicles');
    message(`Permiso de ${displayPlate(selected.plate)} inactivado. QR revocado y cupo personal liberado.${stillOpen ? ' El ingreso sigue abierto hasta que portería registre la salida.' : ''}`);
  },
  lookup: consultGate,

  authorize: values => {
    const selected = permit(activeGateResult('permit', 'entry'));
    check(selected, 'El permiso ya no está disponible.');
    const blocked = entryBlock(selected);
    if (blocked) {
      renderResult();
      check(false, blocked);
    }
    check(values.visual, 'Confirma la verificación visual del conductor y el vehículo.');
    const visit = {
      id: nextId(), plate: selected.plate, permit: selected.id, user: selected.user,
      entered: Date.now(), exited: null, enteredBy: session,
    };
    data.visits.push(visit);
    persist();
    gate = { ...newGate('entry'), method: gate.method };
    gate.receipt = { visit, label: 'Ingreso registrado', details: `${person(visit.user).name} · ${dateFormat.format(visit.entered)}. El vehículo está dentro.` };
    renderResult();
  },
  reject: values => {
    const selected = permit(activeGateResult('permit', 'entry'));
    check(selected && gate.rejecting, 'Selecciona un conductor para registrar el rechazo.');
    check(REASONS.includes(values.reason), 'Selecciona un motivo de rechazo.');
    const rejection = { id: nextId(), plate: selected.plate, user: selected.user, time: Date.now(), reason: values.reason, guard: session };
    data.rejections.push(rejection);
    persist();
    gate = { ...newGate('entry'), method: gate.method };
    gate.receipt = { visit: rejection, label: 'Rechazo registrado', details: `${rejection.reason} · ${dateFormat.format(rejection.time)}. El aforo no cambió.` };
    renderResult();
  },
  report: values => {
    authorizeRole('vice');
    reportState = { from: values.from, through: values.through, period: values.period, report: null };
    try {
      reportState.report = buildReport(values.from, values.through);
    } finally {
      render();
    }
    app.querySelector('#printable')?.focus();
  },
  'save-guard': async values => {
    authorizeRole('admin');
    const id = values.id.trim();
    const active = values.state === 'active';
    const current = editId && findAccount(editId);
    check(validId(id), 'Escribe una cédula de 4 a 12 dígitos.');
    check(values.password.length >= 8 || (current && !values.password), 'Escribe una contraseña de al menos 8 caracteres.');
    if (editId) {
      check(current?.role === 'guard' && id === current.id, 'No se encontró esa cuenta de vigilancia.');
      current.active = active;
      if (values.password) current.credentials = await Credentials.password(values.password);
    } else {
      check(!findAccount(id) && !person(id), 'La cédula ya existe en el sistema o en el censo institucional.');
      data.accounts.push({ id, role: 'guard', active, credentials: await Credentials.password(values.password) });
    }
    persist();
    navigate('admin');
    message(`Cuenta ${id} ${current ? 'actualizada' : 'creada'} en estado ${active ? 'activo' : 'inactivo'}.`);
  },
};

const clickActions = {
  navigate,
  quick: id => {
    document.querySelector('#username').value = id;
    document.querySelector('#password').value = DEMO_PASSWORD;
    document.querySelector('[data-form=login] button').focus();
  },
  'clear-activation': () => { activationId = null; render(); app.querySelector('input[name=id]').focus(); },
  logout: () => {
    session = null;
    authPrefill = '';
    gate = newGate();
    navigate('login');
  },
  'reset-data': async () => {
    check(!session && page === 'reset', 'Cierra sesión para restablecer la demo.');
    data = await seed();
    persist();
    gate = newGate();
    authPrefill = '';
    reportState = null;
    navigate('login');
    message('Datos de demo restablecidos.');
  },
  'vehicle-flow': openVehicleFlow,
  mode: mode => {
    authorizeRole('guard');
    if (gate.mode === mode) return;
    gate = newGate(mode);
    render();
    app.querySelector('[data-action=mode][aria-pressed=true]').focus();
  },
  method: method => {
    authorizeRole('guard');
    if (gate.method === method) return;
    gate = { ...newGate(gate.mode), method };
    render();
    app.querySelector('#lookup-input').focus();
  },
  'sample-qr': id => {
    authorizeRole('guard');
    app.querySelector('#lookup-input').value = permit(id).token;
    app.querySelector('[data-form=lookup] button[type=submit]').focus();
  },
  'clear-gate': () => {
    authorizeRole('guard');
    gate = { ...newGate(gate.mode), method: gate.method };
    render();
    app.querySelector('#lookup-input').focus();
  },
  'camera-open': () => {
    authorizeRole('guard');
    const panel = app.querySelector('.qr-camera');
    panel.hidden = false;
    void QRReader.start(panel.querySelector('video'), receiveQr, error => {
      panel.hidden = true;
      message(error, 'error');
    });
  },
  'camera-close': () => {
    QRReader.stop();
    app.querySelector('.qr-camera').hidden = true;
    app.querySelector('[data-action=camera-open]').focus();
  },

  'show-reject': () => {
    activeGateResult('permit', 'entry');
    gate.rejecting = true;
    renderResult();
    app.querySelector('[name=reason]').focus({ preventScroll: true });
  },
  'cancel-reject': () => {
    activeGateResult('permit', 'entry');
    gate.rejecting = false;
    renderResult();
  },
  'confirm-exit': () => {
    const id = activeGateResult('exit', 'exit');
    const visit = data.visits.find(item => item.id === id && !item.exited);
    check(visit, 'El vehículo ya no tiene un ingreso activo pendiente de salida.');
    if (gate.result.qrPermit) {
      const validated = permit(gate.result.qrPermit);
      check(validated?.active && validated.user === visit.user && validated.plate === visit.plate,
        'QR revocado. Consulta la salida por placa y cédula del conductor.');
    }
    visit.exited = Date.now();
    visit.exitedBy = session;
    persist();
    gate = { ...newGate('exit'), method: gate.method };
    gate.receipt = { visit, label: 'Salida registrada', details: `Entrada: ${dateFormat.format(visit.entered)}. Salida: ${dateFormat.format(visit.exited)}. Cupo liberado.` };
    renderResult();
  },
  'fill-occupancy': () => { authorizeRole('guard'); fixtureOccupancy(); },
  'export-report': async () => {
    authorizeRole('vice');
    const form = app.querySelector('[data-form=report]');
    if (!reportState.report || form.elements.from.value !== reportState.from || form.elements.through.value !== reportState.through) {
      reportState.report = null;
      app.querySelector('#printable')?.remove();
      app.querySelector('[data-action=export-report]')?.remove();
      check(false, 'Genera el reporte para el nuevo periodo antes de exportar.');
    }
    const fresh = buildReport(reportState.from, reportState.through);
    reportState.report = fresh;
    render();
    await downloadReportPdf(fresh, {
      capacity: CAPACITY, day: value => dateKey(value), number: value => decimal.format(value),
    });
    message('El reporte PDF está listo para descargar.');
  },

  'edit-guard': id => {
    authorizeRole('admin');
    check(!id || findAccount(id)?.role === 'guard', 'No se encontró esa cuenta de vigilancia.');
    editId = id || null;
    navigate('account-edit');
  },
  'toggle-guard': id => {
    authorizeRole('admin');
    const guard = findAccount(id);
    check(guard?.role === 'guard', 'No se encontró esa cuenta de vigilancia.');
    guard.active = !guard.active;
    persist();
    render();
    message(`Cuenta ${id} ${guard.active ? 'activada' : 'desactivada'}.`);
  },
};

document.addEventListener('submit', event => {
  const action = formActions[event.target.dataset.form];
  if (!action) return;
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.target));
  void run(() => action(values));
});

document.addEventListener('click', event => {
  const trigger = event.target.closest('button[data-action]');
  const action = trigger && clickActions[trigger.dataset.action];
  if (action) void run(() => action(trigger.dataset.value));
});

document.addEventListener('change', event => {
  const input = event.target;
  const setting = input.dataset.setting;
  if (setting === 'plate') {
    input.value = formattedPlateInput(input.value);
  } else if (setting === 'outage') {
    void run(() => {
      check(!session || authorizeRole('guard'), 'Opción de demo no disponible.');
      data.outage = input.checked;
      persist();
      if (page === 'gate') {
        gate.result = null;
        gate.receipt = null;
        gate.error = '';
        gate.rejecting = false;
        render();
        app.querySelector('.gate .fold:last-child').open = true;
        app.querySelector('[data-setting=outage]').focus();
      }
      message(data.outage ? 'Consulta institucional simulada: no disponible.' : 'Consulta institucional simulada: disponible.');
    });
  } else if (setting === 'qr-image') {
    const file = input.files[0];
    if (!file) return;
    const request = gate;
    void QRReader.image(file).then(value => {
      if (page === 'gate' && gate === request && input.isConnected) return receiveQr(value);
    }).catch(error => {
      if (page === 'gate' && gate === request && input.isConnected) message(error.message, 'error');
    }).finally(() => { input.value = ''; });

  } else if (setting === 'period') {
    const year = dateKey().slice(0, 4);
    reportState.period = input.value;
    const form = input.form;
    const presets = {
      recent: [dateKey(Date.now() - 6 * DAY), dateKey()],
      first: [`${year}-01-01`, `${year}-06-30`],
      second: [`${year}-07-01`, `${year}-12-31`],
    };
    if (presets[input.value]) [form.elements.from.value, form.elements.through.value] = presets[input.value];
    reportState.report = null;
    app.querySelector('#printable')?.remove();
    app.querySelector('[data-action=export-report]')?.remove();
  } else if (input.form?.dataset.form === 'report') {
    input.form.elements.period.value = 'custom';
    reportState.report = null;
    app.querySelector('#printable')?.remove();
    app.querySelector('[data-action=export-report]')?.remove();
  }
});

window.addEventListener('storage', async event => {
  if (event.key !== STORAGE_KEY) return;
  data = loadState() || await seed();
  if (session && !findAccount(session)?.active) {
    clickActions.logout();
    message('La cuenta dejó de estar activa. Se cerró la sesión.', 'error');
    return;
  }
  if (page === 'gate') gate = newGate(gate.mode);
  if (page === 'vehicle-flow') {
    const selected = permit(vehicleFlow.id);
    if (!selected?.active || data.outage) {
      vehicleFlow = null;
      page = 'vehicles';
    }
  }
  if (page === 'report') reportState.report = null;
  render();
});

async function init() {
  app.innerHTML = '<p class="panel" role="status">Preparando los datos de demostración…</p>';
  try {
    check(window.isSecureContext && crypto.subtle, 'Abre el prototipo en un navegador moderno desde el archivo local o desde localhost/HTTPS.');
    const setup = async () => {
      data = loadState();
      if (!data) {
        data = await seed();
        persist();
      }
    };
    if (navigator.locks?.request && storageWorks) {
      try { await navigator.locks.request(STORAGE_KEY, setup); } catch { await setup(); }
    } else await setup();
    render();
  } catch (error) {
    app.textContent = '';
    message(error.message, 'error');
  }
}
window.addEventListener('pagehide', QRReader.stop);
void init();
