import test from 'node:test';
import assert from 'node:assert/strict';

import {
  evaluateMobilityQuery,
  VoluntaryRegistryStore,
  getPredictorEvaluationSummary
} from '../js/decision-engine.js';
import {
  haversineMeters,
  matchPointToRoute,
  calculateDynamicEtaMinutes,
  calculateHeadways
} from '../js/telemetry-engine.js';
import { TURUTA_CORRIDORS } from '../data/pilot-data.js';

// ============================================================================
// PRUEBAS LIMA DECIDE (Anexo Informe 3 — 100% alineadas a la documentación)
// ============================================================================

test('1. Consulta de referencia (Jesús María -> San Isidro, S/ 6): A recomendada, B tarde, C excede presupuesto', () => {
  const res = evaluateMobilityQuery({
    profile: 'pasajero',
    origin: 'Jesús María',
    destination: 'San Isidro',
    travelDate: '2026-11-24',
    desiredArrival: '08:30',
    departureStart: '07:00',
    departureEnd: '07:30',
    maxBudget: 6,
    maxWalkMeters: 2000,
    allowedModes: ['bus', 'taxi']
  });

  assert.equal(res.ok, true);
  assert.equal(res.httpStatus, 200);
  assert.equal(res.inCoverage, true);
  assert.equal(res.recommended.codigo, 'Opción A');
  assert.equal(res.recommended.llegadaEstimada, '08:20');
  assert.equal(res.recommended.costoSoles, 4.0);

  const optB = res.alternatives.find((a) => a.codigo === 'Opción B');
  assert.equal(optB.viable, false);
  assert.equal(optB.llegadaEstimada, '08:40');
  assert.equal(optB.primaryStatus, 'Llegada tardía');

  const optC = res.alternatives.find((a) => a.codigo === 'Opción C');
  assert.equal(optC.viable, false);
  assert.equal(optC.primaryStatus, 'Excede el presupuesto');
});

test('2. Presupuesto reducido a S/ 2: ninguna alternativa viable y no se emite recomendación', () => {
  const res = evaluateMobilityQuery({
    origin: 'Jesús María',
    destination: 'San Isidro',
    desiredArrival: '08:30',
    departureStart: '07:00',
    departureEnd: '07:30',
    maxBudget: 2,
    maxWalkMeters: 2000,
    allowedModes: ['bus', 'taxi']
  });

  assert.equal(res.ok, true);
  assert.equal(res.httpStatus, 200);
  assert.equal(res.viableAlternatives.length, 0);
  assert.equal(res.recommended, null);
});

test('3. Jesús María -> Miraflores: fuera de cobertura del piloto, lista vacía + opciones cercanas', () => {
  const res = evaluateMobilityQuery({
    origin: 'Jesús María',
    destination: 'Miraflores',
    desiredArrival: '08:30',
    departureStart: '07:00',
    departureEnd: '07:30',
    maxBudget: 10,
    maxWalkMeters: 2000,
    allowedModes: ['bus', 'taxi']
  });

  assert.equal(res.ok, true);
  assert.equal(res.httpStatus, 200);
  assert.equal(res.inCoverage, false);
  assert.equal(res.alternatives.length, 0);
  assert.ok(res.nearbyOptions.length > 0);
});

test('4. Ventana de salida invertida: rechazada con HTTP 422 y mensaje de validación', () => {
  const res = evaluateMobilityQuery({
    origin: 'Jesús María',
    destination: 'San Isidro',
    desiredArrival: '08:30',
    departureStart: '07:45',
    departureEnd: '07:10',
    maxBudget: 6,
    maxWalkMeters: 2000,
    allowedModes: ['bus']
  });

  assert.equal(res.ok, false);
  assert.equal(res.httpStatus, 422);
  assert.ok(res.errors.some((e) => e.message.toLowerCase().includes('invertida')));
});

test('5. Solo se muestran modos admitidos y tope de caminata descarta opciones que lo exceden', () => {
  const res = evaluateMobilityQuery({
    origin: 'Jesús María',
    destination: 'San Isidro',
    desiredArrival: '08:30',
    departureStart: '07:00',
    departureEnd: '07:30',
    maxBudget: 10,
    maxWalkMeters: 950,
    allowedModes: ['taxi']
  });

  assert.equal(res.ok, true);
  assert.ok(res.alternatives.every((a) => a.modo === 'taxi'));
  assert.equal(res.recommended.codigo, 'Opción C');

  const resWalkStrict = evaluateMobilityQuery({
    origin: 'Jesús María',
    destination: 'San Isidro',
    desiredArrival: '08:30',
    departureStart: '07:00',
    departureEnd: '07:30',
    maxBudget: 10,
    maxWalkMeters: 500,
    allowedModes: ['bus']
  });
  const optA = resWalkStrict.alternatives.find((a) => a.codigo === 'Opción A');
  assert.equal(optA.viable, false);
  assert.equal(optA.primaryStatus, 'Supera caminata máxima');
});

test('6. Costo sin datos no se asume como cero y perfil conductor devuelve Opción D', () => {
  const res = evaluateMobilityQuery({
    profile: 'conductor',
    origin: 'Jesús María',
    destination: 'San Isidro',
    desiredArrival: '08:30',
    departureStart: '07:00',
    departureEnd: '07:30',
    maxBudget: 15,
    maxWalkMeters: 2500,
    allowedModes: ['auto', 'bus']
  });

  const optD = res.alternatives.find((a) => a.codigo === 'Opción D');
  assert.ok(optD);
  assert.equal(optD.viable, true);

  const optE = res.alternatives.find((a) => a.codigo === 'Opción E');
  assert.ok(optE);
  assert.equal(optE.costoSoles, null);
  assert.equal(optE.viable, false);
  assert.ok(optE.rejectionReasons.some((r) => r.code === 'COSTO_SIN_DATOS'));
});

test('7. Resiliencia de fuente externa (RNF05): caída externa aplica respaldo local sin bloquear', () => {
  const res = evaluateMobilityQuery({
    origin: 'Jesús María',
    destination: 'San Isidro',
    desiredArrival: '08:30',
    departureStart: '07:00',
    departureEnd: '07:30',
    maxBudget: 6,
    maxWalkMeters: 2000,
    allowedModes: ['bus'],
    useExternalSource: true,
    simulateExternalTimeout: true
  });

  assert.equal(res.ok, true);
  assert.equal(res.externalStatus.fallbackApplied, true);
  assert.equal(res.recommended.codigo, 'Opción A');
});

test('8. Registro voluntario: exige consentimiento, valida coherencia, aplica idempotencia y permite retiro', () => {
  const store = new VoluntaryRegistryStore();

  // Sin consentimiento -> error 400
  const noConsent = store.submitRecord({
    origin: 'Jesús María',
    destination: 'San Isidro',
    realDeparture: '07:20',
    realArrival: '08:22',
    pseudonymCode: 'LIM-TEST-1',
    idempotencyKey: 'KEY-001',
    consentAccepted: false
  });
  assert.equal(noConsent.ok, false);
  assert.equal(noConsent.httpStatus, 400);

  // Llegada anterior a salida -> error 422
  const badTime = store.submitRecord({
    origin: 'Jesús María',
    destination: 'San Isidro',
    realDeparture: '08:30',
    realArrival: '07:50',
    pseudonymCode: 'LIM-TEST-1',
    idempotencyKey: 'KEY-002',
    consentAccepted: true
  });
  assert.equal(badTime.ok, false);
  assert.equal(badTime.httpStatus, 422);

  // Registro válido -> 201
  const created = store.submitRecord({
    origin: 'Jesús María',
    destination: 'San Isidro',
    realDeparture: '07:20',
    realArrival: '08:22',
    pseudonymCode: 'LIM-TEST-1',
    idempotencyKey: 'KEY-003',
    consentAccepted: true
  });
  assert.equal(created.ok, true);
  assert.equal(created.httpStatus, 201);
  assert.equal(created.deduplicated, false);

  // Reintento con misma clave de idempotencia -> 200 sin duplicar
  const retry = store.submitRecord({
    origin: 'Jesús María',
    destination: 'San Isidro',
    realDeparture: '07:20',
    realArrival: '08:22',
    pseudonymCode: 'LIM-TEST-1',
    idempotencyKey: 'KEY-003',
    consentAccepted: true
  });
  assert.equal(retry.ok, true);
  assert.equal(retry.httpStatus, 200);
  assert.equal(retry.deduplicated, true);
  assert.equal(store.listRecords().length, 1);

  // Retiro por seudónimo (RF14)
  const withdrawn = store.withdrawByPseudonym('LIM-TEST-1');
  assert.equal(withdrawn.removedCount, 1);
  assert.equal(store.listRecords().length, 0);
});

test('9. Regla de adopción IA (RF16 / AD-05): mantiene Línea Base si mejora < 10%', () => {
  const summary = getPredictorEvaluationSummary(5);
  assert.equal(summary.meetsThreshold, false);
  assert.equal(summary.activeEstimator, 'Línea Base (Referencia Histórica)');
});

// ============================================================================
// PRUEBAS TURUTA VIVA (Geoespacial, Map Matching, ETA y Anti-trencito)
// ============================================================================

test('10. Map Matching geodésico clasifica punto sobre Av. Brasil y rechaza punto lejano', () => {
  const corridor = TURUTA_CORRIDORS['eo-20'];
  // Punto exacto en Paradero Alfonso Ugarte / Brasil
  const onRoute = matchPointToRoute(-12.0671, -77.0428, corridor.routePoints, 40);
  assert.equal(onRoute.matched, true);
  assert.ok(onRoute.distanceMeters <= 10);

  // Punto lejano en Miraflores
  const offRoute = matchPointToRoute(-12.1211, -77.0293, corridor.routePoints, 40);
  assert.equal(offRoute.matched, false);
  assert.ok(offRoute.distanceMeters > 1000);
});

test('11. Distancia Haversine y ETA dinámico calculan valores realistas en Lima', () => {
  const dist = haversineMeters(-12.0671, -77.0428, -12.0850, -77.0501);
  assert.ok(dist > 2000 && dist < 2300);
  const eta = calculateDynamicEtaMinutes(dist, 24);
  assert.ok(eta >= 4 && eta <= 7);
});

test('12. Control de intervalos (Anti-trencito / Headways RF06) detecta riesgo de trencito', () => {
  const corridor = TURUTA_CORRIDORS['eo-20'];
  const buses = [
    { id: 'b1', placa: 'AAA-111', segmentIndex: 4, progress: 0.2, speedKmh: 24, isPrimary: true },
    { id: 'b2', placa: 'BBB-222', segmentIndex: 4, progress: 0.4, speedKmh: 20, isPrimary: false },
    { id: 'b3', placa: 'CCC-333', segmentIndex: 1, progress: 0.1, speedKmh: 25, isPrimary: false }
  ];
  const hw = calculateHeadways(corridor.routePoints, buses[0], buses);
  assert.equal(hw.status, 'MUY_CERCA');
  assert.ok(hw.ahead.minutes <= 2);
});
