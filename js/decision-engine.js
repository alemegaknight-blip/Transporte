/**
 * Motor Inteligente de Decisión de Movilidad — Lima Decide
 * Implementa el pipeline de 4 etapas (Sección 6.2 de la Arquitectura):
 *   1. Validación de coherencia y cobertura
 *   2. Estimación puerta a puerta, rango de incertidumbre y procedencia
 *   3. Comprobación de condiciones (presupuesto, modos, caminata, horario, costo faltante)
 *   4. Ordenamiento y explicación honesta
 *
 * Incluye además:
 *   - Servicio de registro voluntario con consentimiento, coherencia, idempotencia y retiro (RF11-RF14)
 *   - Evaluación de línea base vs modelo predictivo (RF16)
 */

import {
  COVERED_CORRIDORS,
  DATA_SOURCES,
  ENGINE_METADATA,
  EVALUATION_BENCHMARK
} from '../data/pilot-data.js';

export function parseTimeToMinutes(hhmm) {
  if (typeof hhmm !== 'string' || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function formatMinutesToTime(totalMin) {
  const normalized = ((totalMin % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Etapa 1: Validación de coherencia de la consulta (RF01, RF03)
 */
export function validateQuery(query) {
  const errors = [];

  if (!query.origin || !query.destination) {
    errors.push({ field: 'origin', message: 'Debes seleccionar un distrito de origen y uno de destino.' });
  } else if (query.origin === query.destination) {
    errors.push({ field: 'destination', message: 'El origen y el destino no pueden ser el mismo distrito.' });
  }

  const desiredArrivalMin = parseTimeToMinutes(query.desiredArrival);
  const depStartMin = parseTimeToMinutes(query.departureStart);
  const depEndMin = parseTimeToMinutes(query.departureEnd);

  if (desiredArrivalMin === null) {
    errors.push({ field: 'desiredArrival', message: 'Ingresa una hora deseada de llegada válida (HH:MM).' });
  }
  if (depStartMin === null || depEndMin === null) {
    errors.push({ field: 'departureStart', message: 'Ingresa una ventana de salida válida (HH:MM).' });
  }
  if (depStartMin !== null && depEndMin !== null && depStartMin > depEndMin) {
    errors.push({
      field: 'departureEnd',
      message: 'La ventana de salida está invertida: la hora de inicio debe ser anterior o igual a la hora fin.'
    });
  }
  if (depStartMin !== null && desiredArrivalMin !== null && depStartMin >= desiredArrivalMin) {
    errors.push({
      field: 'desiredArrival',
      message: 'La hora deseada de llegada debe ser posterior al inicio de tu ventana de salida.'
    });
  }

  if (typeof query.maxBudget !== 'number' || Number.isNaN(query.maxBudget) || query.maxBudget < 0) {
    errors.push({ field: 'maxBudget', message: 'El presupuesto máximo debe ser un monto igual o mayor a S/ 0.' });
  }

  if (typeof query.maxWalkMeters !== 'number' || Number.isNaN(query.maxWalkMeters) || query.maxWalkMeters < 0) {
    errors.push({ field: 'maxWalkMeters', message: 'La caminata máxima debe ser un número igual o mayor a 0 metros.' });
  }

  if (!Array.isArray(query.allowedModes) || query.allowedModes.length === 0) {
    errors.push({ field: 'allowedModes', message: 'Selecciona al menos un modo de transporte permitido.' });
  }

  return {
    valid: errors.length === 0,
    httpStatus: errors.length === 0 ? 200 : 422,
    errors
  };
}

/**
 * Ejecuta el pipeline completo de 4 etapas de Lima Decide.
 */
export function evaluateMobilityQuery(rawQuery) {
  const query = {
    profile: rawQuery.profile || 'pasajero',
    origin: (rawQuery.origin || '').trim(),
    destination: (rawQuery.destination || '').trim(),
    travelDate: rawQuery.travelDate || ENGINE_METADATA.dataReferenceDate,
    desiredArrival: rawQuery.desiredArrival || '08:30',
    departureStart: rawQuery.departureStart || '07:00',
    departureEnd: rawQuery.departureEnd || '07:30',
    maxBudget: Number(rawQuery.maxBudget),
    maxWalkMeters: Number(rawQuery.maxWalkMeters),
    allowedModes: Array.isArray(rawQuery.allowedModes) ? rawQuery.allowedModes : ['bus', 'taxi'],
    useExternalSource: Boolean(rawQuery.useExternalSource),
    simulateExternalTimeout: Boolean(rawQuery.simulateExternalTimeout)
  };

  // --- ETAPA 1: Validación y cobertura ---
  const validation = validateQuery(query);
  if (!validation.valid) {
    return {
      ok: false,
      httpStatus: 422,
      stageFailed: 'validacion',
      errors: validation.errors,
      query,
      metadata: ENGINE_METADATA
    };
  }

  const corridorKey = `${query.origin}->${query.destination}`;
  const corridor = COVERED_CORRIDORS.find((c) => c.key === corridorKey);

  // Manejo de fuente externa opcional con resiliencia (RF10, RNF05)
  let externalStatus = null;
  if (query.useExternalSource) {
    if (query.simulateExternalTimeout) {
      externalStatus = {
        used: false,
        fallbackApplied: true,
        message: 'La fuente externa opcional excedió el límite de respuesta (< 15 s). Se aplicó el respaldo local autorizado sin bloquear tu consulta.'
      };
    } else {
      externalStatus = {
        used: true,
        fallbackApplied: false,
        source: DATA_SOURCES.SRC_EXT_FEED,
        message: 'Fuente externa opcional consultada (ajuste referencial de congestión incorporado e identificado).'
      };
    }
  }

  if (!corridor) {
    const nearbyOptions = COVERED_CORRIDORS.filter(
      (c) => c.origin === query.origin || c.destination === query.destination
    ).map((c) => ({
      origin: c.origin,
      destination: c.destination,
      description: c.description
    }));

    return {
      ok: true,
      httpStatus: 200,
      inCoverage: false,
      query,
      alternatives: [],
      viableAlternatives: [],
      recommended: null,
      externalStatus,
      nearbyOptions,
      summaryMessage: `El trayecto ${query.origin} → ${query.destination} está fuera de la cobertura actual del piloto académico.`,
      honestyNotice: 'Lima Decide no inventa rutas ni estimaciones fuera de trayectos verificados.',
      metadata: ENGINE_METADATA
    };
  }

  const desiredArrivalMin = parseTimeToMinutes(query.desiredArrival);
  const depStartMin = parseTimeToMinutes(query.departureStart);
  const depEndMin = parseTimeToMinutes(query.departureEnd);

  // Filtrar catálogo visible según modos permitidos (RF06, Anexo Informe 3: "Solo se muestran los modos admitidos")
  const modeCandidates = corridor.alternatives.filter((alt) => query.allowedModes.includes(alt.modo));

  // --- ETAPA 2 & 3: Estimación + Comprobación de condiciones ---
  const evaluated = modeCandidates.map((alt) => {
    const depMin = parseTimeToMinutes(alt.salida);
    // Si la fuente externa opcional está activa (sin timeout), añade +2 min de congestión observada simulada solo en bus
    const externalDeltaMin = (externalStatus && externalStatus.used && alt.modo === 'bus') ? 2 : 0;
    const duracionFinal = alt.duracionMin + externalDeltaMin;
    const llegadaMin = depMin + duracionFinal;
    const llegadaStr = formatMinutesToTime(llegadaMin);
    const delayMin = llegadaMin - desiredArrivalMin; // >0 es tarde, <=0 a tiempo

    const source = DATA_SOURCES[alt.fuenteId] || DATA_SOURCES.SRC_PILOT_SIM;
    const hasSufficientEvidence = alt.muestraObservada >= 15 && alt.rangoMin !== null && alt.rangoMax !== null;
    const rangeMin = hasSufficientEvidence ? alt.rangoMin + externalDeltaMin : null;
    const rangeMax = hasSufficientEvidence ? alt.rangoMax + externalDeltaMin : null;
    const uncertaintySpread = hasSufficientEvidence ? (rangeMax - rangeMin) : 999;

    // Comprobación estricta de condiciones (RF06)
    const rejectionReasons = [];

    if (depMin < depStartMin || depMin > depEndMin) {
      rejectionReasons.push({
        code: 'FUERA_VENTANA_SALIDA',
        label: 'Fuera de ventana de salida',
        detail: `Sale a las ${alt.salida}, fuera de tu ventana (${query.departureStart}–${query.departureEnd}).`
      });
    }

    if (delayMin > 0) {
      rejectionReasons.push({
        code: 'LLEGADA_TARDIA',
        label: 'Llegada tardía',
        detail: `Llega a las ${llegadaStr}, ${delayMin} min después de tu hora deseada (${query.desiredArrival}).`
      });
    }

    if (alt.costoSoles === null || alt.costoSoles === undefined) {
      // Regla explícita del Anexo Informe 3: Un costo faltante NO se considera cero
      rejectionReasons.push({
        code: 'COSTO_SIN_DATOS',
        label: 'Costo sin datos',
        detail: 'No existe tarifa verificada para esta opción; no se asume costo S/ 0 y no se puede confirmar contra tu presupuesto.'
      });
    } else if (alt.costoSoles > query.maxBudget) {
      const diff = (alt.costoSoles - query.maxBudget).toFixed(2);
      rejectionReasons.push({
        code: 'EXCEDE_PRESUPUESTO',
        label: 'Excede el presupuesto',
        detail: `Cuesta S/ ${alt.costoSoles.toFixed(2)}, supera tu tope de S/ ${query.maxBudget.toFixed(2)} en S/ ${diff}.`
      });
    }

    if (alt.caminataM > query.maxWalkMeters) {
      const diffWalk = alt.caminataM - query.maxWalkMeters;
      rejectionReasons.push({
        code: 'SUPERA_CAMINATA',
        label: 'Supera caminata máxima',
        detail: `Requiere ${alt.caminataM.toLocaleString('es-PE')} m de caminata (+${diffWalk.toLocaleString('es-PE')} m sobre tu límite).`
      });
    }

    const viable = rejectionReasons.length === 0;
    const primaryStatus = viable ? 'Viable' : rejectionReasons[0].label;

    return {
      ...alt,
      duracionEstimadaMin: duracionFinal,
      llegadaEstimada: llegadaStr,
      llegadaEstimadaMin: llegadaMin,
      margenLlegadaMin: -delayMin, // positivo = llega antes
      retrasoMin: Math.max(0, delayMin),
      hasSufficientEvidence,
      rangoEstimadoMin: rangeMin,
      rangoEstimadoMax: rangeMax,
      uncertaintySpread,
      uncertaintyMessage: hasSufficientEvidence
        ? `Rango ${alt.nivelNominal} % respaldado: ${rangeMin}–${rangeMax} min (n = ${alt.muestraObservada} viajes de referencia).`
        : `Evidencia insuficiente (n = ${alt.muestraObservada}). Se muestra solo estimación básica sin rango validado.`,
      fuente: source,
      fuenteExternaAplicada: Boolean(externalStatus && externalStatus.used && externalDeltaMin > 0),
      estimatorVersion: ENGINE_METADATA.estimatorBaselineVersion,
      viable,
      primaryStatus,
      rejectionReasons
    };
  });

  // --- ETAPA 4: Ordenamiento y explicación (RF07) ---
  // Criterio documentado (Sección 6.2):
  // 1) Viables primero; 2) Menor incertidumbre; 3) Menor costo; 4) Menor caminata; 5) Menor duración.
  const viableAlternatives = evaluated
    .filter((a) => a.viable)
    .sort((a, b) => {
      if (a.uncertaintySpread !== b.uncertaintySpread) return a.uncertaintySpread - b.uncertaintySpread;
      if (a.costoSoles !== b.costoSoles) return a.costoSoles - b.costoSoles;
      if (a.caminataM !== b.caminataM) return a.caminataM - b.caminataM;
      return a.duracionEstimadaMin - b.duracionEstimadaMin;
    });

  const recommended = viableAlternatives.length > 0 ? viableAlternatives[0] : null;
  if (recommended) {
    recommended.primaryStatus = 'Recomendada';
  }

  let explanation = '';
  if (recommended) {
    const bufferText =
      recommended.margenLlegadaMin > 0
        ? `llega ${recommended.margenLlegadaMin} min antes de las ${query.desiredArrival}`
        : `llega justo a las ${query.desiredArrival}`;
    explanation = `Se recomienda ${recommended.codigo} (${recommended.nombre}) porque cumple todas tus restricciones: ${bufferText} (${recommended.llegadaEstimada}), cuesta S/ ${recommended.costoSoles.toFixed(2)} (dentro de tu tope de S/ ${query.maxBudget.toFixed(2)}), implica ${recommended.caminataM.toLocaleString('es-PE')} m de caminata y presenta la menor incertidumbre disponible (${recommended.rangoEstimadoMin}–${recommended.rangoEstimadoMax} min).`;
  } else {
    explanation = 'Ninguna alternativa cumple todas tus restricciones actuales. No se emite recomendación forzada: revisa los motivos de rechazo para ajustar presupuesto, ventana de salida, caminata máxima o modos permitidos.';
  }

  return {
    ok: true,
    httpStatus: 200,
    inCoverage: true,
    corridor: {
      key: corridor.key,
      corridorId: corridor.corridorId,
      description: corridor.description,
      distanceKm: corridor.distanceKm
    },
    query,
    alternatives: evaluated,
    viableAlternatives,
    recommended,
    explanation,
    externalStatus,
    honestyNotice:
      'Aviso de honestidad: la puntualidad es una estimación basada en datos de referencia, no una garantía. La decisión final siempre es tuya.',
    metadata: ENGINE_METADATA
  };
}

/**
 * Servicio de Registro Voluntario Post-Viaje (RF11, RF12, RF13, RF14)
 * Implementa: consentimiento obligatorio, coherencia temporal, idempotencia y retiro.
 */
export class VoluntaryRegistryStore {
  constructor(storageKey = 'lima_decide_voluntary_records_v1') {
    this.storageKey = storageKey;
    this.memoryRecords = [];
  }

  _readAll() {
    if (typeof localStorage === 'undefined') return [...this.memoryRecords];
    try {
      const raw = localStorage.getItem(this.storageKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [...this.memoryRecords];
    }
  }

  _writeAll(records) {
    this.memoryRecords = [...records];
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(this.storageKey, JSON.stringify(records));
      } catch {
        // Fallback silencioso a memoria si almacenamiento está restringido
      }
    }
  }

  listRecords() {
    return this._readAll();
  }

  submitRecord(payload) {
    // RF11: Consentimiento explícito obligatorio
    if (!payload.consentAccepted) {
      return {
        ok: false,
        httpStatus: 400,
        error: 'Debes aceptar explícitamente el aviso de finalidad y conservación antes de registrar un viaje.'
      };
    }

    if (!payload.pseudonymCode || payload.pseudonymCode.trim().length < 3) {
      return {
        ok: false,
        httpStatus: 422,
        error: 'Ingresa un código seudónimo válido (mínimo 3 caracteres, sin datos personales directos).'
      };
    }

    if (!payload.idempotencyKey || payload.idempotencyKey.trim().length < 4) {
      return {
        ok: false,
        httpStatus: 422,
        error: 'Se requiere una clave de idempotencia para evitar registros duplicados.'
      };
    }

    const startMin = parseTimeToMinutes(payload.realDeparture);
    const endMin = parseTimeToMinutes(payload.realArrival);
    if (startMin === null || endMin === null) {
      return {
        ok: false,
        httpStatus: 422,
        error: 'Las horas reales de salida y llegada deben tener formato válido HH:MM.'
      };
    }

    // Regla de integridad 8.4: Coherencia temporal
    if (endMin <= startMin) {
      return {
        ok: false,
        httpStatus: 422,
        error: 'Incoherencia temporal: la hora de llegada real debe ser posterior a la hora de salida real.'
      };
    }

    const durationMin = endMin - startMin;
    if (durationMin > 300) {
      return {
        ok: false,
        httpStatus: 422,
        error: 'Duración fuera de rango plausible (> 5 horas para trayecto urbano del piloto).'
      };
    }

    const records = this._readAll();
    const key = payload.idempotencyKey.trim();

    // RF12: Idempotencia — un reintento devuelve el registro existente sin duplicarlo
    const existing = records.find((r) => r.idempotencyKey === key);
    if (existing) {
      return {
        ok: true,
        httpStatus: 200,
        deduplicated: true,
        record: existing,
        message: `Registro ya existente con la clave "${key}". Por idempotencia no se creó un duplicado.`
      };
    }

    const newRecord = {
      id: `REG-${Date.now().toString(36).toUpperCase()}`,
      pseudonymCode: payload.pseudonymCode.trim(),
      consultaId: payload.consultaId || null, // RF13: puede existir sin consulta previa
      origin: payload.origin,
      destination: payload.destination,
      alternativeName: payload.alternativeName || 'Recorrido libre',
      mode: payload.mode || 'bus',
      realDeparture: payload.realDeparture,
      realArrival: payload.realArrival,
      realDurationMin: durationMin,
      realCostSoles: payload.realCostSoles === '' || payload.realCostSoles === null ? null : Number(payload.realCostSoles),
      idempotencyKey: key,
      noticeVersion: ENGINE_METADATA.noticeVersion,
      dataType: 'observada', // Separado estrictamente de datos simulados
      createdAt: new Date().toISOString()
    };

    records.unshift(newRecord);
    this._writeAll(records);

    return {
      ok: true,
      httpStatus: 201,
      deduplicated: false,
      record: newRecord,
      message: 'Observación voluntaria registrada correctamente con trazabilidad y código seudónimo.'
    };
  }

  // RF14: Retiro de registros a solicitud del participante
  withdrawByPseudonym(pseudonymCode) {
    const code = (pseudonymCode || '').trim().toLowerCase();
    const records = this._readAll();
    const remaining = records.filter((r) => r.pseudonymCode.toLowerCase() !== code);
    const removedCount = records.length - remaining.length;
    this._writeAll(remaining);
    return { removedCount, remainingCount: remaining.length };
  }

  withdrawSingleRecord(recordId) {
    const records = this._readAll();
    const remaining = records.filter((r) => r.id !== recordId);
    const removedCount = records.length - remaining.length;
    this._writeAll(remaining);
    return { removedCount, remainingCount: remaining.length };
  }
}

/**
 * Calcula estado de evaluación del predictor vs línea base (RF16, AD-05, AD-06)
 */
export function getPredictorEvaluationSummary(voluntaryRecordsCount = 0) {
  const improvementPct = Number(
    (
      ((EVALUATION_BENCHMARK.baselineMaeMin - EVALUATION_BENCHMARK.predictorMaeMin) /
        EVALUATION_BENCHMARK.baselineMaeMin) *
      100
    ).toFixed(1)
  );
  const meetsThreshold = improvementPct >= EVALUATION_BENCHMARK.adoptionThresholdPct;
  const hasRealPilotData = voluntaryRecordsCount >= 20;
  const activeEstimator = meetsThreshold && hasRealPilotData ? 'Modelo Predictivo IA' : 'Línea Base (Referencia Histórica)';

  return {
    ...EVALUATION_BENCHMARK,
    improvementPct,
    meetsThreshold,
    voluntaryRecordsCount,
    hasRealPilotData,
    activeEstimator,
    adoptionExplanation: !meetsThreshold
      ? `El modelo candidato mejora ${improvementPct} % el MAE, pero aún está por debajo del umbral obligatorio de ≥ ${EVALUATION_BENCHMARK.adoptionThresholdPct} %. Se mantiene la Línea Base.`
      : !hasRealPilotData
      ? `Se requieren al menos 20 observaciones voluntarias reales independientes (actuales: ${voluntaryRecordsCount}) sin mezclar datos simulados.`
      : 'El modelo predictivo superó el umbral en datos posteriores independientes y se encuentra activo.'
  };
}
