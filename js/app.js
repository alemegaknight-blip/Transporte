/**
 * Controlador de Interfaz Principal — Lima Decide · TuRuta Viva
 * Maneja:
 * - Navegación accesible por pestañas (teclado + actualización de <title>)
 * - Flujo Lima Decide (presets, validación, renderizado del pipeline de 4 etapas y explicación)
 * - Flujo TuRuta Viva (mapa Leaflet, 3 roles de usuario, aforo 1 toque, cabina TTS, alertas viales, QR)
 * - Flujo Registro Voluntario (consentimiento, idempotencia, retiro con <dialog> nativo) y Evaluación IA
 */

import { ZONES, TURUTA_CORRIDORS } from '../data/pilot-data.js';
import {
  evaluateMobilityQuery,
  VoluntaryRegistryStore,
  getPredictorEvaluationSummary
} from './decision-engine.js';
import { TuRutaLiveController, speakSpanish } from './telemetry-engine.js';

const TAB_TITLES = {
  'tab-decide': 'Comparador Pre-Viaje | Lima Decide · TuRuta Viva',
  'tab-live': 'Monitor en Vivo | TuRuta Viva · Lima Decide',
  'tab-registry': 'Registro Voluntario y Evaluación IA | Lima Decide',
  'tab-docs': 'Diagnóstico y Arquitectura | Lima Decide · TuRuta Viva'
};

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function generateIdempotencyKey() {
  return 'IDEMP-' + Math.random().toString(36).slice(2, 8).toUpperCase() + '-' + Date.now().toString(36).slice(-4).toUpperCase();
}

function announce(message, assertive = false) {
  const target = document.getElementById(assertive ? 'live-assertive' : 'live-polite');
  if (!target) return;
  target.textContent = '';
  setTimeout(() => {
    target.textContent = message;
  }, 40);
}

// Estado global de la aplicación
const registryStore = new VoluntaryRegistryStore();
let liveController = null;
let lastQueryResult = null;
let lastLiveSnapshot = null;

// ============================================================================
// 1. NAVEGACIÓN POR PESTAÑAS (ARIA tablist + teclado)
// ============================================================================
function initTabs() {
  const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
  const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));

  function activateTab(tab, focusTab = false) {
    tabs.forEach((t) => {
      const selected = t === tab;
      t.setAttribute('aria-selected', String(selected));
      t.tabIndex = selected ? 0 : -1;
    });
    panels.forEach((p) => {
      p.hidden = p.id !== tab.getAttribute('aria-controls');
    });
    if (TAB_TITLES[tab.id]) {
      document.title = TAB_TITLES[tab.id];
    }
    if (focusTab) tab.focus();

    if (tab.id === 'tab-live') {
      ensureLiveMapInitialized();
    }
    if (tab.id === 'tab-registry') {
      renderRegistryAndEvaluation();
    }
  }

  tabs.forEach((tab, idx) => {
    tab.addEventListener('click', () => activateTab(tab));
    tab.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        activateTab(tabs[(idx + 1) % tabs.length], true);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        activateTab(tabs[(idx - 1 + tabs.length) % tabs.length], true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        activateTab(tabs[0], true);
      } else if (e.key === 'End') {
        e.preventDefault();
        activateTab(tabs[tabs.length - 1], true);
      }
    });
  });

  // Soporte de enlace directo vía URL (?tab=live&corridor=eo-20&stop=stop-au-5) para códigos QR
  const params = new URLSearchParams(window.location.search);
  if (params.get('tab') === 'live') {
    const liveTab = document.getElementById('tab-live');
    if (liveTab) activateTab(liveTab);
  }

  return { activateTab };
}

// ============================================================================
// 2. MÓDULO LIMA DECIDE (COMPARADOR PRE-VIAJE)
// ============================================================================
function populateZoneSelects() {
  const selects = ['origin', 'destination', 'reg-origin', 'reg-destination'];
  selects.forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = ZONES.map((z) => `<option value="${escapeHtml(z)}">${escapeHtml(z)}</option>`).join('');
  });
  document.getElementById('origin').value = 'Jesús María';
  document.getElementById('destination').value = 'San Isidro';
  document.getElementById('reg-origin').value = 'Jesús María';
  document.getElementById('reg-destination').value = 'San Isidro';
}

function readDecideForm() {
  const form = document.getElementById('decide-form');
  const fd = new FormData(form);
  const allowedModes = fd.getAll('allowedModes');
  return {
    profile: fd.get('profile') || 'pasajero',
    origin: fd.get('origin'),
    destination: fd.get('destination'),
    travelDate: fd.get('travelDate'),
    desiredArrival: fd.get('desiredArrival'),
    departureStart: fd.get('departureStart'),
    departureEnd: fd.get('departureEnd'),
    maxBudget: Number(fd.get('maxBudget')),
    maxWalkMeters: Number(fd.get('maxWalkMeters')),
    allowedModes,
    useExternalSource: form.querySelector('#use-external').checked,
    simulateExternalTimeout: form.querySelector('#sim-timeout').checked
  };
}

function clearFormFieldErrors() {
  const form = document.getElementById('decide-form');
  form.querySelectorAll('[aria-invalid="true"]').forEach((el) => el.removeAttribute('aria-invalid'));
  const errBox = document.getElementById('decide-form-errors');
  errBox.hidden = true;
  errBox.innerHTML = '';
}

function renderDecideResults(result, tabApi) {
  const container = document.getElementById('decide-results');
  const errBox = document.getElementById('decide-form-errors');
  clearFormFieldErrors();

  // Caso HTTP 422: Error de validación
  if (!result.ok) {
    errBox.hidden = false;
    errBox.innerHTML = `
      <strong>No se pudo evaluar la consulta (HTTP ${result.httpStatus}):</strong>
      <ul style="margin:0.4rem 0 0; padding-inline-start:1.2rem;">
        ${result.errors.map((e) => `<li>${escapeHtml(e.message)}</li>`).join('')}
      </ul>
    `;
    const fieldMap = {
      origin: 'origin',
      destination: 'destination',
      desiredArrival: 'desired-arrival',
      departureStart: 'departure-start',
      departureEnd: 'departure-end',
      maxBudget: 'max-budget',
      maxWalkMeters: 'max-walk'
    };
    result.errors.forEach((e) => {
      const targetId = fieldMap[e.field];
      if (targetId) {
        document.getElementById(targetId)?.setAttribute('aria-invalid', 'true');
      }
    });
    errBox.focus();
    announce('Se encontraron errores de validación en el formulario de consulta.', true);
    container.innerHTML = `
      <div class="card">
        <ol class="pipeline-steps">
          <li class="pipeline-step fail"><strong>1. Validación</strong><br>Entrada inválida (422)</li>
          <li class="pipeline-step"><strong>2. Estimación</strong><br>Detenida</li>
          <li class="pipeline-step"><strong>3. Filtros</strong><br>Detenida</li>
          <li class="pipeline-step"><strong>4. Recomendación</strong><br>Detenida</li>
        </ol>
        <p class="hint">Corrige los campos señalados en rojo para ejecutar la comparación.</p>
      </div>
    `;
    return;
  }

  // Caso fuera de cobertura (RF03)
  if (!result.inCoverage) {
    const nearbyHtml =
      result.nearbyOptions.length > 0
        ? `
        <h4 style="margin:0.75rem 0 0.4rem;">Trayectos cercanos habilitados en el piloto (RF10):</h4>
        <div class="btn-row">
          ${result.nearbyOptions
            .map(
              (o) =>
                `<button type="button" class="btn btn-outline btn-sm" data-switch-route="${escapeHtml(o.origin)}|${escapeHtml(o.destination)}">Probar ${escapeHtml(o.origin)} → ${escapeHtml(o.destination)}</button>`
            )
            .join('')}
        </div>
      `
        : '';

    container.innerHTML = `
      <div class="card">
        <ol class="pipeline-steps">
          <li class="pipeline-step done"><strong>1. Validación</strong><br>Entrada coherente</li>
          <li class="pipeline-step fail"><strong>2. Cobertura</strong><br>Fuera del piloto</li>
          <li class="pipeline-step"><strong>3. Filtros</strong><br>Lista vacía</li>
          <li class="pipeline-step"><strong>4. Explicación</strong><br>Sin invención</li>
        </ol>
        <div class="banner banner-warn">
          <strong>Fuera de cobertura del piloto (HTTP 200):</strong> ${escapeHtml(result.summaryMessage)}<br>
          <small>${escapeHtml(result.honestyNotice)}</small>
        </div>
        ${nearbyHtml}
      </div>
    `;

    container.querySelectorAll('[data-switch-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [orig, dest] = btn.dataset.switchRoute.split('|');
        document.getElementById('origin').value = orig;
        document.getElementById('destination').value = dest;
        runDecideComparison(tabApi);
      });
    });

    announce(`El trayecto ${result.query.origin} a ${result.query.destination} está fuera de cobertura del piloto.`);
    return;
  }

  // Caso dentro de cobertura: renderizar pipeline + explicación + gráfico + tabla + tarjetas
  const externalBanner = result.externalStatus
    ? `<div class="banner ${result.externalStatus.fallbackApplied ? 'banner-warn' : 'banner-info'}">
         <strong>Adaptador externo (RF10 / RNF05):</strong> ${escapeHtml(result.externalStatus.message)}
       </div>`
    : '';

  const recBanner = result.recommended
    ? `<div class="banner banner-ok">
         <strong>✅ Recomendación principal: ${escapeHtml(result.recommended.codigo)} — ${escapeHtml(result.recommended.nombre)}</strong><br>
         ${escapeHtml(result.explanation)}
       </div>`
    : `<div class="banner banner-warn">
         <strong>⚠️ Ninguna alternativa cumple todas tus restricciones</strong><br>
         ${escapeHtml(result.explanation)}
       </div>`;

  const maxDur = Math.max(...result.alternatives.map((a) => a.duracionEstimadaMin), 60);

  const summaryTableRows = result.alternatives
    .map((a) => {
      const badgeClass = a.viable ? 'badge-ok' : 'badge-err';
      const icon = a.viable ? '✅' : '✖';
      const costText = a.costoSoles === null ? 'Sin datos' : `S/ ${a.costoSoles.toFixed(2)}`;
      return `
        <tr>
          <th scope="row">${escapeHtml(a.codigo)}</th>
          <td data-label="Salida">${escapeHtml(a.salida)}</td>
          <td data-label="Llegada"><strong>${escapeHtml(a.llegadaEstimada)}</strong></td>
          <td data-label="Duración">${a.duracionEstimadaMin} min</td>
          <td data-label="Costo">${costText}</td>
          <td data-label="Caminata">${a.caminataM.toLocaleString('es-PE')} m</td>
          <td data-label="Resultado"><span class="badge ${badgeClass}">${icon} ${escapeHtml(a.primaryStatus)}</span></td>
        </tr>
      `;
    })
    .join('');

  const cardsHtml = result.alternatives
    .map((a) => {
      const cardClass = a.primaryStatus === 'Recomendada' ? 'is-recommended' : a.viable ? '' : 'is-rejected';
      const badgeClass = a.viable ? 'badge-ok' : 'badge-err';
      const statusIcon = a.primaryStatus === 'Recomendada' ? '★' : a.viable ? '✓' : '✖';
      const costText = a.costoSoles === null ? 'Sin datos' : `S/ ${a.costoSoles.toFixed(2)}`;
      const barPct = Math.round((a.duracionEstimadaMin / maxDur) * 100);
      const barColor = a.viable ? '#10b981' : '#ef4444';

      const reasonsHtml =
        a.rejectionReasons.length > 0
          ? `<div class="banner banner-err" style="margin:0.65rem 0 0.5rem; padding:0.6rem 0.8rem; font-size:0.84rem;">
               <strong>Motivos de descarte:</strong>
               <ul style="margin:0.25rem 0 0; padding-inline-start:1.15rem;">
                 ${a.rejectionReasons.map((r) => `<li><strong>${escapeHtml(r.label)}:</strong> ${escapeHtml(r.detail)}</li>`).join('')}
               </ul>
             </div>`
          : '';

      const tramosHtml = a.tramos
        .map(
          (t) =>
            `<li><strong>${escapeHtml(t.tipo.toUpperCase())}:</strong> ${escapeHtml(t.descripcion)} — ${t.duracionMin} min${
              t.distanciaM ? ` (${t.distanciaM.toLocaleString('es-PE')} m)` : ''
            }</li>`
        )
        .join('');

      return `
        <article class="alt-card ${cardClass}">
          <div class="alt-top">
            <div>
              <h4 style="margin:0; font-size:1rem;">${escapeHtml(a.codigo)}: ${escapeHtml(a.nombre)}</h4>
              <div class="hint">${escapeHtml(a.recorrido)}</div>
            </div>
            <span class="badge ${badgeClass}">${statusIcon} ${escapeHtml(a.primaryStatus)}</span>
          </div>

          <div class="alt-metrics">
            <div class="metric-box"><span class="metric-label">Salida</span><span class="metric-value">${escapeHtml(a.salida)}</span></div>
            <div class="metric-box"><span class="metric-label">Llegada est.</span><span class="metric-value">${escapeHtml(a.llegadaEstimada)}</span></div>
            <div class="metric-box"><span class="metric-label">Puerta a puerta</span><span class="metric-value">${a.duracionEstimadaMin} min</span></div>
            <div class="metric-box"><span class="metric-label">Costo</span><span class="metric-value">${costText}</span></div>
            <div class="metric-box"><span class="metric-label">Caminata</span><span class="metric-value">${a.caminataM.toLocaleString('es-PE')} m</span></div>
          </div>

          <div aria-hidden="true" class="bar-track">
            <div class="bar-fill" style="width:${barPct}%; background:${barColor};"></div>
          </div>

          <p class="hint" style="margin:0.4rem 0;">
            <strong>Incertidumbre (RF08):</strong> ${escapeHtml(a.uncertaintyMessage)}
          </p>
          <p class="hint" style="margin:0.2rem 0;">
            <strong>Procedencia (RF15):</strong> ${escapeHtml(a.fuente.nombre)} · Tipo: <code>${escapeHtml(a.fuente.tipo)}</code> · Ref: ${escapeHtml(a.fuente.fechaReferencia)} · Motor: <code>${escapeHtml(a.estimatorVersion)}</code>${
        a.fuenteExternaAplicada ? ' + <strong>Fuente externa (+2 min)</strong>' : ''
      }
          </p>

          ${reasonsHtml}

          <details style="margin-block-start:0.55rem;">
            <summary style="cursor:pointer; font-size:0.85rem; font-weight:600; color:#0369a1;">Ver desglose de ${a.tramos.length} tramos puerta a puerta</summary>
            <ol style="margin:0.45rem 0 0; padding-inline-start:1.25rem; font-size:0.84rem;">
              ${tramosHtml}
            </ol>
          </details>

          <div class="btn-row" style="margin-block-start:0.75rem;">
            <button type="button" class="btn btn-outline btn-sm" data-choose-alt="${escapeHtml(a.id)}">📝 Elegir y registrar viaje real</button>
            <button type="button" class="btn btn-secondary btn-sm" data-open-corridor="${escapeHtml(result.corridor.corridorId)}">📡 Ver corredor en vivo</button>
          </div>
        </article>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">2. Comparación explicada (${escapeHtml(result.query.origin)} → ${escapeHtml(result.query.destination)})</h3>
        <span class="badge badge-neutral">${result.viableAlternatives.length} de ${result.alternatives.length} viables</span>
      </div>

      <ol class="pipeline-steps">
        <li class="pipeline-step done"><strong>1. Validación</strong><br>Cobertura OK</li>
        <li class="pipeline-step done"><strong>2. Estimación</strong><br>${result.alternatives.length} opciones</li>
        <li class="pipeline-step done"><strong>3. Condiciones</strong><br>${result.viableAlternatives.length} viables</li>
        <li class="pipeline-step done"><strong>4. Explicación</strong><br>${result.recommended ? escapeHtml(result.recommended.codigo) : 'Sin viable'}</li>
      </ol>

      ${externalBanner}
      ${recBanner}

      <div class="table-wrap" tabindex="0" role="region" aria-labelledby="compare-table-caption" style="margin-block-end:1rem;">
        <table class="responsive-table">
          <caption id="compare-table-caption">Resumen comparativo de horarios, costos y evaluación (datos de piloto simulados)</caption>
          <thead>
            <tr>
              <th scope="col">Opción</th>
              <th scope="col">Salida</th>
              <th scope="col">Llegada</th>
              <th scope="col">Duración</th>
              <th scope="col">Costo</th>
              <th scope="col">Caminata</th>
              <th scope="col">Resultado</th>
            </tr>
          </thead>
          <tbody>${summaryTableRows}</tbody>
        </table>
      </div>

      ${cardsHtml}

      <p class="hint" style="margin-block:0.5rem 0 0;">
        <strong>Honestidad del resultado (RNF07):</strong> ${escapeHtml(result.honestyNotice)}
      </p>
    </div>
  `;

  // Acciones en las tarjetas: pasar al registro voluntario o abrir el mapa en vivo
  container.querySelectorAll('[data-choose-alt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const alt = result.alternatives.find((item) => item.id === btn.dataset.chooseAlt);
      if (!alt) return;
      document.getElementById('reg-origin').value = result.query.origin;
      document.getElementById('reg-destination').value = result.query.destination;
      document.getElementById('reg-alt-name').value = `${alt.codigo} — ${alt.nombre}`;
      document.getElementById('reg-mode').value = alt.modo;
      document.getElementById('reg-departure').value = alt.salida;
      document.getElementById('reg-arrival').value = alt.llegadaEstimada;
      document.getElementById('reg-cost').value = alt.costoSoles ?? '';
      document.getElementById('reg-idempotency').value = generateIdempotencyKey();
      tabApi.activateTab(document.getElementById('tab-registry'), true);
      announce(`Alternativa ${alt.codigo} cargada en el formulario de registro voluntario.`);
    });
  });

  container.querySelectorAll('[data-open-corridor]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cid = btn.dataset.openCorridor;
      tabApi.activateTab(document.getElementById('tab-live'), true);
      const sel = document.getElementById('corridor-select');
      if (sel && TURUTA_CORRIDORS[cid]) {
        sel.value = cid;
        liveController?.loadCorridor(cid);
      }
    });
  });

  announce(
    result.recommended
      ? `Comparación completada. ${result.recommended.codigo} recomendada.`
      : 'Comparación completada. Ninguna alternativa cumple todas las restricciones.'
  );
}

function runDecideComparison(tabApi) {
  const query = readDecideForm();
  lastQueryResult = evaluateMobilityQuery(query);
  renderDecideResults(lastQueryResult, tabApi);
}

function initDecideModule(tabApi) {
  populateZoneSelects();
  const form = document.getElementById('decide-form');

  // Limpiar errores mientras el usuario corrige (Modern Web Guidance: clear on input)
  form.addEventListener('input', (e) => {
    if (e.target.getAttribute('aria-invalid') === 'true') {
      e.target.removeAttribute('aria-invalid');
    }
  });

  // Cambiar modos sugeridos al alternar perfil Pasajero / Conductor particular
  form.querySelectorAll('input[name="profile"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (radio.value === 'conductor' && radio.checked) {
        document.getElementById('mode-auto').checked = true;
        if (Number(document.getElementById('max-budget').value) < 15) {
          document.getElementById('max-budget').value = 15;
        }
      }
    });
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    runDecideComparison(tabApi);
  });

  document.getElementById('btn-reset-decide').addEventListener('click', () => {
    applyPreset('ref', tabApi);
  });

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset, tabApi));
  });

  // Ejecutar caso de referencia al iniciar para mostrar el MVP inmediatamente funcional
  runDecideComparison(tabApi);
}

function applyPreset(presetKey, tabApi) {
  const setModes = (modes) => {
    document.getElementById('mode-bus').checked = modes.includes('bus');
    document.getElementById('mode-taxi').checked = modes.includes('taxi');
    document.getElementById('mode-auto').checked = modes.includes('auto');
  };

  document.getElementById('use-external').checked = false;
  document.getElementById('sim-timeout').checked = false;

  if (presetKey === 'ref') {
    document.getElementById('profile-pasajero').checked = true;
    document.getElementById('origin').value = 'Jesús María';
    document.getElementById('destination').value = 'San Isidro';
    document.getElementById('travel-date').value = '2026-11-24';
    document.getElementById('desired-arrival').value = '08:30';
    document.getElementById('departure-start').value = '07:00';
    document.getElementById('departure-end').value = '07:30';
    document.getElementById('max-budget').value = 6;
    document.getElementById('max-walk').value = 2000;
    setModes(['bus', 'taxi']);
  } else if (presetKey === 'budget2') {
    applyPreset('ref', tabApi);
    document.getElementById('max-budget').value = 2;
  } else if (presetKey === 'out') {
    document.getElementById('profile-pasajero').checked = true;
    document.getElementById('origin').value = 'Jesús María';
    document.getElementById('destination').value = 'Miraflores';
    document.getElementById('desired-arrival').value = '08:30';
    document.getElementById('departure-start').value = '07:00';
    document.getElementById('departure-end').value = '07:30';
    document.getElementById('max-budget').value = 10;
    document.getElementById('max-walk').value = 2000;
    setModes(['bus', 'taxi']);
  } else if (presetKey === 'driver') {
    document.getElementById('profile-conductor').checked = true;
    document.getElementById('origin').value = 'Jesús María';
    document.getElementById('destination').value = 'San Isidro';
    document.getElementById('desired-arrival').value = '08:30';
    document.getElementById('departure-start').value = '07:00';
    document.getElementById('departure-end').value = '07:30';
    document.getElementById('max-budget').value = 15;
    document.getElementById('max-walk').value = 1500;
    setModes(['auto', 'bus']);
  } else if (presetKey === 'sjl') {
    document.getElementById('profile-pasajero').checked = true;
    document.getElementById('origin').value = 'San Juan de Lurigancho';
    document.getElementById('destination').value = 'San Isidro';
    document.getElementById('desired-arrival').value = '08:15';
    document.getElementById('departure-start').value = '06:00';
    document.getElementById('departure-end').value = '06:50';
    document.getElementById('max-budget').value = 7;
    document.getElementById('max-walk').value = 1600;
    setModes(['bus', 'taxi']);
  } else if (presetKey === 'invalid-window') {
    document.getElementById('origin').value = 'Jesús María';
    document.getElementById('destination').value = 'San Isidro';
    document.getElementById('desired-arrival').value = '08:30';
    document.getElementById('departure-start').value = '07:45';
    document.getElementById('departure-end').value = '07:10';
    document.getElementById('max-budget').value = 6;
    document.getElementById('max-walk').value = 2000;
    setModes(['bus', 'taxi']);
  }

  runDecideComparison(tabApi);
}

// ============================================================================
// 3. MÓDULO TURUTA VIVA (MONITOR GEOESPACIAL EN VIVO)
// ============================================================================
function ensureLiveMapInitialized() {
  if (!liveController) {
    liveController = new TuRutaLiveController({
      mapElementId: 'turuta-map',
      onStateUpdate: renderLiveSnapshot,
      onConnectionChange: (conn) => {
        const el = document.getElementById('ws-status');
        if (!el) return;
        el.textContent = conn.label;
        el.className = `ws-status ${conn.mode === 'live' ? 'live' : conn.mode === 'error' ? 'error' : 'sim'}`;
      },
      onProximityAlert: ({ bus, stop, etaMin }) => {
        const banner = document.getElementById('proximity-banner');
        if (!banner) return;
        banner.hidden = false;
        banner.innerHTML = `🔔 <strong>Alerta de cercanía (RF05):</strong> ${escapeHtml(bus.codigoInterno)} (${escapeHtml(bus.placa)}) está a solo <strong>${etaMin} min</strong> de <strong>${escapeHtml(stop.nombre)}</strong>.`;
        announce(`Tu bus está a ${etaMin} minutos de ${stop.nombre}.`, true);
      }
    });
    liveController.init();

    // Aplicar parámetros de URL si se escaneó QR
    const params = new URLSearchParams(window.location.search);
    const cid = params.get('corridor');
    const sid = params.get('stop');
    if (cid && TURUTA_CORRIDORS[cid]) {
      document.getElementById('corridor-select').value = cid;
      liveController.loadCorridor(cid);
    }
    if (sid) {
      liveController.selectStop(sid);
    }
  } else {
    setTimeout(() => liveController.invalidateSize(), 150);
  }
}

function renderLiveSnapshot(snap) {
  lastLiveSnapshot = snap;

  // Cabecera del mapa
  document.getElementById('map-corridor-title').textContent = `${snap.corridor.codigoAtu} · ${snap.corridor.nombreComercial}`;
  document.getElementById('map-telemetry-counter').textContent = snap.lastTelemetryTimestamp
    ? `· Actualización ${snap.lastTelemetryTimestamp} (#${snap.telemetryCount})`
    : '';

  // Selector de paraderos (solo repoblar si cambió el corredor)
  const stopSelect = document.getElementById('stop-select');
  if (stopSelect.dataset.corridor !== snap.corridor.id) {
    stopSelect.dataset.corridor = snap.corridor.id;
    stopSelect.innerHTML = snap.corridor.stops
      .map((s) => `<option value="${escapeHtml(s.id)}">#${s.orden} · ${escapeHtml(s.nombre)}</option>`)
      .join('');
  }
  stopSelect.value = snap.selectedStop.id;

  // Panel ETA Pasajero
  const etaPanel = document.getElementById('passenger-eta-panel');
  const etaBadge = document.getElementById('eta-live-badge');
  if (snap.nextBus && snap.nextBus.etaMin !== null) {
    etaBadge.textContent = `ETA ${snap.nextBus.etaMin} min`;
    etaBadge.className = 'badge badge-ok';
    etaPanel.innerHTML = `
      <strong>${escapeHtml(snap.nextBus.codigoInterno)} (${escapeHtml(snap.nextBus.placa)})</strong><br>
      Llegada estimada a <strong>${escapeHtml(snap.selectedStop.nombre)}</strong>:
      <strong>${snap.nextBus.etaMin} min</strong> (${snap.nextBus.distanceToStopM.toLocaleString('es-PE')} m · ${snap.nextBus.speedKmh.toFixed(1)} km/h)<br>
      Aforo colaborativo actual: <strong>${escapeHtml(snap.nextBus.occupancy)}</strong>
    `;
  } else {
    etaBadge.textContent = 'Bus en retorno';
    etaBadge.className = 'badge badge-neutral';
    etaPanel.innerHTML = `
      Las unidades actuales ya pasaron <strong>${escapeHtml(snap.selectedStop.nombre)}</strong>. Esperando próximo despacho del corredor ${escapeHtml(snap.corridor.codigoAtu)}.
    `;
  }

  // Badge de aforo actual
  const occBadge = document.getElementById('current-occupancy-badge');
  const occ = snap.primaryBus.occupancy;
  occBadge.textContent = occ;
  occBadge.className = `badge ${occ === 'VERDE' ? 'badge-ok' : occ === 'ROJO' ? 'badge-err' : 'badge-warn'}`;

  // Estado Map Matching
  const mmEl = document.getElementById('map-match-status');
  if (snap.lastMapMatch) {
    const mm = snap.lastMapMatch;
    mmEl.innerHTML = mm.matched
      ? `✅ <strong>Map Matching activo (${escapeHtml(mm.corridorCode)}):</strong> a ${mm.distanceMeters} m de la polilínea (umbral ≤ ${mm.thresholdMeters} m) · ${escapeHtml(mm.sourceLabel)} (${escapeHtml(mm.timestamp)}).`
      : `⚠️ <strong>Fuera de traza (${escapeHtml(mm.corridorCode)}):</strong> a ${mm.distanceMeters} m de la ruta · ${escapeHtml(mm.sourceLabel)}.`;
  }

  // Botón de auto-simulación
  const toggleBtn = document.getElementById('btn-toggle-autosim');
  toggleBtn.textContent = snap.isAutoSimulating ? '⏸ Pausar Auto-Simulación' : '▶ Reanudar Auto-Simulación';

  // Vista 2B: Cabina de Conductor (Headways + Demanda en próximos paraderos)
  const hw = snap.headways;
  const hwBar = document.getElementById('headway-status-bar');
  hwBar.textContent = hw.recommendation;
  hwBar.className = `cockpit-status-bar ${hw.status === 'OPTIMO' ? 'ok' : hw.status === 'MUY_CERCA' ? 'danger' : 'warn'}`;

  document.getElementById('headway-ahead-val').textContent = hw.ahead ? `${hw.ahead.minutes} min` : 'Líder';
  document.getElementById('headway-ahead-dist').textContent = hw.ahead
    ? `${hw.ahead.distanceMeters.toLocaleString('es-PE')} m · ${hw.ahead.bus.placa}`
    : 'Sin unidad delante';

  document.getElementById('headway-behind-val').textContent = hw.behind ? `${hw.behind.minutes} min` : 'Última';
  document.getElementById('headway-behind-dist').textContent = hw.behind
    ? `${hw.behind.distanceMeters.toLocaleString('es-PE')} m · ${hw.behind.bus.placa}`
    : 'Sin unidad detrás';

  const demandList = document.getElementById('upcoming-demand-list');
  if (snap.upcomingStops.length === 0) {
    demandList.innerHTML = '<li class="demand-item"><span>Último tramo del recorrido</span><span>Fin de ruta</span></li>';
  } else {
    demandList.innerHTML = snap.upcomingStops
      .map(
        (s) => `
        <li class="demand-item ${escapeHtml(s.demandLevel)}">
          <div>
            <strong>${escapeHtml(s.nombre)}</strong><br>
            <small style="color:#94a3b8;">A ${s.distanceMeters.toLocaleString('es-PE')} m (~${s.etaMin} min)</small>
          </div>
          <div style="text-align:right;">
            <strong>${s.demand} personas</strong><br>
            <small>Demanda ${escapeHtml(s.demandLevel)}</small>
          </div>
        </li>
      `
      )
      .join('');
  }

  // Vista 2C: Alertas de Paraderos Colapsados (Conductor particular / Taxista)
  const congContainer = document.getElementById('congestion-alerts-list');
  congContainer.innerHTML = snap.congestionAlerts
    .map(
      (a) => `
      <div class="banner ${a.severidad === 'CRITICA' ? 'banner-err' : 'banner-warn'}" style="margin-block-end:0.75rem;">
        <div style="display:flex; justify-content:space-between; gap:0.5rem; align-items:center; flex-wrap:wrap;">
          <strong>⚠ ${escapeHtml(a.paradero)}</strong>
          <span class="badge ${a.severidad === 'CRITICA' ? 'badge-err' : 'badge-warn'}">${escapeHtml(a.severidad)} · ${a.busesDetenidos} buses</span>
        </div>
        <div style="margin-block:0.35rem; font-size:0.86rem;">
          <strong>${escapeHtml(a.tipo)}</strong> (${escapeHtml(a.carrilAfectado)}).<br>
          <strong>Sugerencia:</strong> ${escapeHtml(a.recomendacion)}
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-focus-alert="${escapeHtml(a.id)}">📍 Ver cuello de botella en mapa</button>
      </div>
    `
    )
    .join('');

  congContainer.querySelectorAll('[data-focus-alert]').forEach((btn) => {
    btn.addEventListener('click', () => liveController?.focusCongestionAlert(btn.dataset.focusAlert));
  });
}

function initLiveModule() {
  // Selector de rol (Pasajero / Cabina Conductor / Particular)
  const roleButtons = Array.from(document.querySelectorAll('[data-live-role]'));
  const rolePanels = {
    pasajero: document.getElementById('live-role-pasajero'),
    conductor: document.getElementById('live-role-conductor'),
    particular: document.getElementById('live-role-particular')
  };

  roleButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const role = btn.dataset.liveRole;
      roleButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      Object.entries(rolePanels).forEach(([k, el]) => {
        el.hidden = k !== role;
      });
      announce(`Vista de TuRuta Viva cambiada a ${btn.textContent.trim()}.`);
    });
  });

  document.getElementById('corridor-select').addEventListener('change', (e) => {
    liveController?.loadCorridor(e.target.value);
  });

  document.getElementById('stop-select').addEventListener('change', (e) => {
    liveController?.selectStop(e.target.value);
  });

  document.getElementById('proximity-min').addEventListener('change', (e) => {
    liveController?.setProximityThreshold(e.target.value);
  });

  document.getElementById('btn-step-sim').addEventListener('click', () => {
    liveController?.stepSimulation({ pushToCloud: true });
  });

  document.getElementById('btn-toggle-autosim').addEventListener('click', () => {
    liveController?.toggleAutoSimulation();
  });

  document.getElementById('btn-center-bus').addEventListener('click', () => {
    liveController?.centerOnPrimaryBus();
  });

  document.getElementById('btn-map-match').addEventListener('click', async () => {
    const res = await liveController?.testMapMatching({ useRealGps: true });
    if (res) {
      announce(
        res.matched
          ? `Emparejamiento exitoso con ruta ${res.corridorCode} a ${res.distanceMeters} metros.`
          : `Ubicación a ${res.distanceMeters} metros de la ruta ${res.corridorCode}.`
      );
    }
  });

  // Reporte de aforo en 1 toque (RF04)
  document.querySelectorAll('[data-aforo]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const level = btn.dataset.aforo;
      const res = await liveController?.reportOccupancy(level);
      if (res) {
        const fb = document.getElementById('aforo-feedback');
        fb.textContent = `✅ Aforo "${res.level}" reportado para ${res.bus} a las ${res.timestamp} (sincronizado en mapa).`;
        announce(`Aforo ${res.level} reportado correctamente.`);
      }
    });
  });

  // Asistente de voz TTS para cabina (RF07)
  document.getElementById('btn-speak-cockpit').addEventListener('click', () => {
    if (!lastLiveSnapshot) return;
    const hw = lastLiveSnapshot.headways;
    const nextStop = lastLiveSnapshot.upcomingStops[0];
    const stopText = nextStop
      ? `Próximo paradero: ${nextStop.nombre}, con ${nextStop.demand} pasajeros esperando.`
      : 'Te acercas al final del recorrido.';
    const ok = speakSpanish(`Cabina TuRuta Viva. ${hw.recommendation} ${stopText}`);
    if (!ok) {
      announce('Tu navegador no soporta síntesis de voz TTS.', true);
    }
  });

  document.getElementById('toggle-auto-tts').addEventListener('change', (e) => {
    liveController?.setTtsAuto(e.target.checked);
  });

  // Voz para alertas de automovilista/taxista (RF09)
  document.getElementById('btn-speak-traffic').addEventListener('click', () => {
    if (!lastLiveSnapshot || !lastLiveSnapshot.congestionAlerts.length) return;
    const a = lastLiveSnapshot.congestionAlerts[0];
    speakSpanish(`Alerta vial en ${a.paradero}. ${a.tipo}. ${a.recomendacion}`);
  });

  // Modal Código QR (native <dialog>)
  const qrDialog = document.getElementById('dialog-qr');
  document.getElementById('btn-open-qr').addEventListener('click', () => {
    ensureLiveMapInitialized();
    const stopName = lastLiveSnapshot?.selectedStop?.nombre || 'Paradero Alfonso Ugarte / Brasil';
    const stopId = lastLiveSnapshot?.selectedStop?.id || 'stop-au-5';
    const corridorId = lastLiveSnapshot?.corridor?.id || 'eo-20';
    const baseUrl = window.location.origin.startsWith('http')
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://alemegaknight-blip.github.io/Transporte/';
    const targetUrl = `${baseUrl}?tab=live&corridor=${encodeURIComponent(corridorId)}&stop=${encodeURIComponent(stopId)}`;

    document.getElementById('qr-stop-label').textContent = `${stopName} (${corridorId.toUpperCase()})`;
    document.getElementById('qr-url-preview').textContent = targetUrl;
    document.getElementById('qr-image').src = `https://api.qrserver.com/v1/create-qr-code/?size=210x210&data=${encodeURIComponent(targetUrl)}`;
    qrDialog.showModal();
  });
}

// ============================================================================
// 4. MÓDULO REGISTRO VOLUNTARIO Y EVALUACIÓN IA (RF11 - RF16)
// ============================================================================
function renderRegistryAndEvaluation() {
  const records = registryStore.listRecords();
  const evalSummary = getPredictorEvaluationSummary(records.length);

  // Panel Evaluación IA (RF16)
  const activeBadge = document.getElementById('active-estimator-badge');
  activeBadge.textContent = evalSummary.activeEstimator;
  activeBadge.className = `badge ${evalSummary.activeEstimator.includes('IA') ? 'badge-ok' : 'badge-warn'}`;

  document.getElementById('ai-evaluation-panel').innerHTML = `
    <div class="grid-3" style="margin-block-end:0.85rem;">
      <div class="metric-box">
        <span class="metric-label">MAE Línea Base</span>
        <span class="metric-value">${evalSummary.baselineMaeMin} min</span>
      </div>
      <div class="metric-box">
        <span class="metric-label">MAE Modelo IA</span>
        <span class="metric-value">${evalSummary.predictorMaeMin} min (-${evalSummary.improvementPct}%)</span>
      </div>
      <div class="metric-box">
        <span class="metric-label">Cobertura Rango 80%</span>
        <span class="metric-value">${evalSummary.observedCoveragePct}%</span>
      </div>
    </div>
    <p style="margin:0 0 0.5rem; font-size:0.88rem;">
      <strong>Regla de adopción (AD-05 / AD-06):</strong> ${escapeHtml(evalSummary.adoptionExplanation)}
    </p>
    <p class="hint" style="margin:0;">
      Separación estricta de datos: <strong>${evalSummary.simulatedSamplesCount} muestras simuladas</strong> (solo calibración) ·
      <strong>${evalSummary.voluntaryRecordsCount} observaciones voluntarias</strong> registradas en este navegador.
      Meta de cobertura: ${escapeHtml(evalSummary.targetCoverageRange)}.
    </p>
  `;

  // Tabla de observaciones guardadas
  const tableContainer = document.getElementById('registry-table-container');
  if (records.length === 0) {
    tableContainer.innerHTML = `<p class="hint">Aún no has registrado viajes voluntarios en este dispositivo. Usa el formulario de la izquierda para añadir uno.</p>`;
    return;
  }

  tableContainer.innerHTML = `
    <div class="table-wrap" tabindex="0" role="region" aria-labelledby="registry-table-caption">
      <table class="responsive-table">
        <caption id="registry-table-caption">Observaciones voluntarias almacenadas localmente (${records.length})</caption>
        <thead>
          <tr>
            <th scope="col">Seudónimo</th>
            <th scope="col">Trayecto</th>
            <th scope="col">Salida → Llegada</th>
            <th scope="col">Duración</th>
            <th scope="col">Idempotencia</th>
            <th scope="col">Acción</th>
          </tr>
        </thead>
        <tbody>
          ${records
            .map(
              (r) => `
            <tr>
              <th scope="row"><code>${escapeHtml(r.pseudonymCode)}</code></th>
              <td data-label="Trayecto">${escapeHtml(r.origin)} → ${escapeHtml(r.destination)}<br><small class="hint">${escapeHtml(r.alternativeName)}</small></td>
              <td data-label="Horario">${escapeHtml(r.realDeparture)} → ${escapeHtml(r.realArrival)}</td>
              <td data-label="Duración"><strong>${r.realDurationMin} min</strong></td>
              <td data-label="Idempotencia"><code style="font-size:0.75rem;">${escapeHtml(r.idempotencyKey)}</code></td>
              <td data-label="Acción"><button type="button" class="btn btn-secondary btn-sm" data-remove-rec="${escapeHtml(r.id)}">Retirar</button></td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  tableContainer.querySelectorAll('[data-remove-rec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      registryStore.withdrawSingleRecord(btn.dataset.removeRec);
      renderRegistryAndEvaluation();
      announce('Registro voluntario retirado permanentemente.');
    });
  });
}

function initRegistryModule() {
  const form = document.getElementById('registry-form');
  const idempInput = document.getElementById('reg-idempotency');
  idempInput.value = generateIdempotencyKey();

  document.getElementById('btn-new-idemp').addEventListener('click', () => {
    idempInput.value = generateIdempotencyKey();
  });

  function submitRegistryForm() {
    const fd = new FormData(form);
    const result = registryStore.submitRecord({
      origin: fd.get('origin'),
      destination: fd.get('destination'),
      alternativeName: fd.get('alternativeName'),
      mode: fd.get('mode'),
      realDeparture: fd.get('realDeparture'),
      realArrival: fd.get('realArrival'),
      realCostSoles: fd.get('realCostSoles'),
      pseudonymCode: fd.get('pseudonymCode'),
      idempotencyKey: fd.get('idempotencyKey'),
      consentAccepted: document.getElementById('reg-consent').checked,
      consultaId: lastQueryResult?.corridor?.key || null
    });

    const fb = document.getElementById('registry-feedback');
    fb.hidden = false;
    if (!result.ok) {
      fb.className = 'banner banner-err';
      fb.textContent = `❌ ${result.error}`;
      announce(result.error, true);
      return;
    }

    fb.className = result.deduplicated ? 'banner banner-warn' : 'banner banner-ok';
    fb.textContent = `${result.deduplicated ? '♻️ Idempotencia (HTTP 200): ' : '✅ Guardado (HTTP 201): '}${result.message}`;
    announce(result.message);
    renderRegistryAndEvaluation();
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitRegistryForm();
  });

  document.getElementById('btn-test-retry').addEventListener('click', () => {
    submitRegistryForm();
  });

  // Retiro masivo por código seudónimo usando native <dialog> (RF14)
  const withdrawDialog = document.getElementById('dialog-withdraw');
  document.getElementById('btn-open-withdraw').addEventListener('click', () => {
    const code = document.getElementById('reg-pseudonym').value.trim() || 'LIM-2026-A';
    document.getElementById('withdraw-code-preview').textContent = code;
    withdrawDialog.showModal();
  });

  withdrawDialog.addEventListener('close', () => {
    const choice = withdrawDialog.returnValue;
    withdrawDialog.returnValue = '';
    if (choice === 'confirm') {
      const code = document.getElementById('reg-pseudonym').value.trim() || 'LIM-2026-A';
      const { removedCount } = registryStore.withdrawByPseudonym(code);
      renderRegistryAndEvaluation();
      const fb = document.getElementById('registry-feedback');
      fb.hidden = false;
      fb.className = 'banner banner-info';
      fb.textContent =
        removedCount > 0
          ? `🗑️ Se retiraron ${removedCount} registro(s) asociados al código "${code}".`
          : `No se encontraron registros asociados al código "${code}".`;
      announce(fb.textContent);
    }
  });

  renderRegistryAndEvaluation();
}

// Progressive enhancement para <dialog closedby="any"> (Modern Web Guidance)
function initDialogClosedByFallback() {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

// Registro de Service Worker PWA
function registerServiceWorker() {
  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Silencioso en entornos sin soporte SW
    });
  }
}

// Inicialización principal
document.addEventListener('DOMContentLoaded', () => {
  initDialogClosedByFallback();
  const tabApi = initTabs();
  initDecideModule(tabApi);
  initLiveModule();
  initRegistryModule();
  registerServiceWorker();
});
