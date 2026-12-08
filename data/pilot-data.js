/**
 * Datos verificados y simulados del piloto académico:
 * - Lima Decide (Sistema Inteligente de Decisión de Movilidad)
 * - TuRuta Viva (Telemetría Colaborativa y Monitoreo Geoespacial)
 *
 * Nota de honestidad (RNF07 / AD-05): Todos los datos de prueba están
 * etiquetados explícitamente como simulados o de referencia académica.
 */

export const ENGINE_METADATA = {
  version: 'mvp-1.2.0',
  estimatorBaselineVersion: 'baseline-v1.0',
  estimatorModelVersion: 'predictor-v0.9-eval',
  dataReferenceDate: '2026-11-24',
  noticeVersion: 'aviso-privacidad-v1.0'
};

export const TRANSPORT_MODES = [
  { id: 'bus', label: 'Bus tradicional / Corredor', icon: '🚌', enabledInPilot: true },
  { id: 'taxi', label: 'Taxi / Colectivo / App', icon: '🚕', enabledInPilot: true },
  { id: 'auto', label: 'Auto particular', icon: '🚗', enabledInPilot: true }
];

export const ZONES = [
  'Jesús María',
  'San Isidro',
  'Cercado de Lima',
  'San Juan de Lurigancho',
  'Comas',
  'Miraflores'
];

export const DATA_SOURCES = {
  SRC_PILOT_SIM: {
    id: 'SRC_PILOT_SIM',
    nombre: 'Catálogo simulado de referencia SENATI (Informe 3)',
    tipo: 'simulada',
    fechaReferencia: '2026-11-24'
  },
  SRC_ATU_REF: {
    id: 'SRC_ATU_REF',
    nombre: 'Trazas y tarifas referenciales ATU / Piloto Lima',
    tipo: 'verificada',
    fechaReferencia: '2026-11-20'
  },
  SRC_CROWD_OBS: {
    id: 'SRC_CROWD_OBS',
    nombre: 'Observaciones voluntarias de participantes del piloto',
    tipo: 'observada',
    fechaReferencia: '2026-11-24'
  },
  SRC_EXT_FEED: {
    id: 'SRC_EXT_FEED',
    nombre: 'Fuente externa opcional de tiempos de viaje (simulada)',
    tipo: 'externa',
    fechaReferencia: '2026-11-24'
  }
};

/**
 * Trayectos con cobertura activa en el piloto de Lima Decide.
 * Nota: "Jesús María -> Miraflores" se deja deliberadamente FUERA de cobertura
 * para verificar RF03 y el caso de prueba documentado en el Anexo del Informe 3.
 */
export const COVERED_CORRIDORS = [
  {
    key: 'Jesús María->San Isidro',
    origin: 'Jesús María',
    destination: 'San Isidro',
    distanceKm: 5.4,
    corridorId: 'eo-20',
    description: 'Eje Av. Brasil / Av. Salaverry / Av. Javier Prado Oeste',
    alternatives: [
      {
        id: 'ALT-JM-SI-A',
        codigo: 'Opción A',
        nombre: 'Bus directo Av. Salaverry (Corredor / Ruta Tradicional)',
        modo: 'bus',
        recorrido: 'Av. Garzón → Av. Salaverry → Av. Dos de Mayo → Centro Financiero',
        salida: '07:20',
        duracionMin: 60,
        rangoMin: 54,
        rangoMax: 68,
        nivelNominal: 80,
        muestraObservada: 24,
        costoSoles: 4.0,
        caminataM: 1200,
        fuenteId: 'SRC_PILOT_SIM',
        tramos: [
          { orden: 1, tipo: 'caminata', descripcion: 'Caminata al paradero Av. Salaverry', duracionMin: 8, distanciaM: 600 },
          { orden: 2, tipo: 'espera', descripcion: 'Espera en paradero (frecuencia media)', duracionMin: 7, distanciaM: 0 },
          { orden: 3, tipo: 'bus', descripcion: 'Bus tradicional / Corredor Av. Salaverry', duracionMin: 37, distanciaM: 4200 },
          { orden: 4, tipo: 'caminata', descripcion: 'Caminata al destino en San Isidro', duracionMin: 8, distanciaM: 600 }
        ]
      },
      {
        id: 'ALT-JM-SI-B',
        codigo: 'Opción B',
        nombre: 'Bus económico Av. Brasil + transbordo Javier Prado',
        modo: 'bus',
        recorrido: 'Av. Brasil Cdra 10 → Pershing → Av. Javier Prado',
        salida: '07:25',
        duracionMin: 75,
        rangoMin: 67,
        rangoMax: 86,
        nivelNominal: 80,
        muestraObservada: 19,
        costoSoles: 3.0,
        caminataM: 1000,
        fuenteId: 'SRC_PILOT_SIM',
        tramos: [
          { orden: 1, tipo: 'caminata', descripcion: 'Caminata al paradero Av. Brasil', duracionMin: 6, distanciaM: 500 },
          { orden: 2, tipo: 'espera', descripcion: 'Espera inicial', duracionMin: 9, distanciaM: 0 },
          { orden: 3, tipo: 'bus', descripcion: 'Bus EO-20 "La 50" hasta Pershing', duracionMin: 26, distanciaM: 2800 },
          { orden: 4, tipo: 'transbordo', descripcion: 'Transbordo en Av. Javier Prado', duracionMin: 10, distanciaM: 100 },
          { orden: 5, tipo: 'bus', descripcion: 'Tramo Av. Javier Prado hacia San Isidro', duracionMin: 18, distanciaM: 2100 },
          { orden: 6, tipo: 'caminata', descripcion: 'Caminata final', duracionMin: 6, distanciaM: 400 }
        ]
      },
      {
        id: 'ALT-JM-SI-C',
        codigo: 'Opción C',
        nombre: 'Taxi / Colectivo rápido por Av. Salaverry',
        modo: 'taxi',
        recorrido: 'Av. San Felipe → Av. Salaverry → Av. Camino Real',
        salida: '07:10',
        duracionMin: 50,
        rangoMin: 43,
        rangoMax: 59,
        nivelNominal: 80,
        muestraObservada: 18,
        costoSoles: 8.0,
        caminataM: 900,
        fuenteId: 'SRC_PILOT_SIM',
        tramos: [
          { orden: 1, tipo: 'caminata', descripcion: 'Caminata al punto de abordaje', duracionMin: 5, distanciaM: 450 },
          { orden: 2, tipo: 'espera', descripcion: 'Espera de unidad', duracionMin: 5, distanciaM: 0 },
          { orden: 3, tipo: 'taxi', descripcion: 'Trayecto directo en taxi / colectivo', duracionMin: 34, distanciaM: 4600 },
          { orden: 4, tipo: 'caminata', descripcion: 'Caminata final', duracionMin: 6, distanciaM: 450 }
        ]
      },
      {
        id: 'ALT-JM-SI-D',
        codigo: 'Opción D',
        nombre: 'Auto particular vía Av. Salaverry / Av. Aurelio Miró Quesada',
        modo: 'auto',
        recorrido: 'Av. Garzón → Av. Salaverry → Av. Miró Quesada → Estacionamiento',
        salida: '07:20',
        duracionMin: 52,
        rangoMin: 44,
        rangoMax: 63,
        nivelNominal: 80,
        muestraObservada: 16,
        costoSoles: 11.5,
        caminataM: 350,
        fuenteId: 'SRC_PILOT_SIM',
        tramos: [
          { orden: 1, tipo: 'auto', descripcion: 'Conducción en hora punta (incluye congestión en Salaverry)', duracionMin: 42, distanciaM: 5200 },
          { orden: 2, tipo: 'espera', descripcion: 'Ingreso a cochera / búsqueda de estacionamiento', duracionMin: 6, distanciaM: 0 },
          { orden: 3, tipo: 'caminata', descripcion: 'Caminata desde estacionamiento al destino', duracionMin: 4, distanciaM: 350 }
        ]
      },
      {
        id: 'ALT-JM-SI-E',
        codigo: 'Opción E',
        nombre: 'Ruta alimentadora vecinal (tarifa sin verificar)',
        modo: 'bus',
        recorrido: 'Av. Arenales → Av. Petit Thouars → San Isidro',
        salida: '07:15',
        duracionMin: 64,
        rangoMin: null,
        rangoMax: null,
        nivelNominal: 80,
        muestraObservada: 4,
        costoSoles: null, // Deliberadamente sin datos: NO se asume S/ 0
        caminataM: 2200,
        fuenteId: 'SRC_PILOT_SIM',
        tramos: [
          { orden: 1, tipo: 'caminata', descripcion: 'Caminata larga hasta Av. Arenales', duracionMin: 16, distanciaM: 1300 },
          { orden: 2, tipo: 'espera', descripcion: 'Espera variable', duracionMin: 8, distanciaM: 0 },
          { orden: 3, tipo: 'bus', descripcion: 'Bus tradicional Av. Arenales', duracionMin: 29, distanciaM: 3600 },
          { orden: 4, tipo: 'caminata', descripcion: 'Caminata al destino', duracionMin: 11, distanciaM: 900 }
        ]
      }
    ]
  },
  {
    key: 'Cercado de Lima->Jesús María',
    origin: 'Cercado de Lima',
    destination: 'Jesús María',
    distanceKm: 4.8,
    corridorId: 'eo-20',
    description: 'Corredor Piloto TuRuta Viva: Av. Alfonso Ugarte → Av. Brasil',
    alternatives: [
      {
        id: 'ALT-CL-JM-A',
        codigo: 'Opción A',
        nombre: 'Bus EO-20 "La 50" directo por Av. Alfonso Ugarte / Brasil',
        modo: 'bus',
        recorrido: 'Plaza Dos de Mayo → Alfonso Ugarte → Av. Brasil Cdra 10',
        salida: '07:15',
        duracionMin: 38,
        rangoMin: 32,
        rangoMax: 46,
        nivelNominal: 80,
        muestraObservada: 31,
        costoSoles: 2.5,
        caminataM: 650,
        fuenteId: 'SRC_ATU_REF',
        tramos: [
          { orden: 1, tipo: 'caminata', descripcion: 'Caminata a Paradero Alfonso Ugarte', duracionMin: 5, distanciaM: 350 },
          { orden: 2, tipo: 'espera', descripcion: 'Espera (monitoreada en TuRuta Viva)', duracionMin: 5, distanciaM: 0 },
          { orden: 3, tipo: 'bus', descripcion: 'Bus EO-20 "La 50" en ruta', duracionMin: 24, distanciaM: 4100 },
          { orden: 4, tipo: 'caminata', descripcion: 'Caminata desde Brasil Cdra 10', duracionMin: 4, distanciaM: 300 }
        ]
      },
      {
        id: 'ALT-CL-JM-B',
        codigo: 'Opción B',
        nombre: 'Taxi por Av. Bolivia y Av. Salaverry',
        modo: 'taxi',
        recorrido: 'Av. Bolivia → Paseo Colón → Av. Garzón',
        salida: '07:25',
        duracionMin: 29,
        rangoMin: 24,
        rangoMax: 36,
        nivelNominal: 80,
        muestraObservada: 17,
        costoSoles: 11.0,
        caminataM: 200,
        fuenteId: 'SRC_PILOT_SIM',
        tramos: [
          { orden: 1, tipo: 'espera', descripcion: 'Espera de taxi', duracionMin: 4, distanciaM: 0 },
          { orden: 2, tipo: 'taxi', descripcion: 'Trayecto directo', duracionMin: 23, distanciaM: 4500 },
          { orden: 3, tipo: 'caminata', descripcion: 'Caminata final', duracionMin: 2, distanciaM: 200 }
        ]
      },
      {
        id: 'ALT-CL-JM-C',
        codigo: 'Opción C',
        nombre: 'Auto particular por Av. Guzmán Blanco / Garzón',
        modo: 'auto',
        recorrido: 'Av. Alfonso Ugarte → Plaza Bolognesi → Av. Guzmán Blanco',
        salida: '07:20',
        duracionMin: 33,
        rangoMin: 27,
        rangoMax: 42,
        nivelNominal: 80,
        muestraObservada: 15,
        costoSoles: 8.5,
        caminataM: 300,
        fuenteId: 'SRC_PILOT_SIM',
        tramos: [
          { orden: 1, tipo: 'auto', descripcion: 'Conducción urbana', duracionMin: 29, distanciaM: 4600 },
          { orden: 2, tipo: 'caminata', descripcion: 'Caminata desde cochera', duracionMin: 4, distanciaM: 300 }
        ]
      }
    ]
  },
  {
    key: 'San Juan de Lurigancho->San Isidro',
    origin: 'San Juan de Lurigancho',
    destination: 'San Isidro',
    distanceKm: 17.5,
    corridorId: 'io-07',
    description: 'Corredor crítico de alta congestión (1.5 – 2.2 h en hora punta)',
    alternatives: [
      {
        id: 'ALT-SJL-SI-A',
        codigo: 'Opción A',
        nombre: 'Bus tradicional + Corredor Javier Prado (salida temprana)',
        modo: 'bus',
        recorrido: 'Av. Próceres → Puente Nuevo → Vía Evitamiento → Av. Javier Prado',
        salida: '06:15',
        duracionMin: 98,
        rangoMin: 86,
        rangoMax: 114,
        nivelNominal: 80,
        muestraObservada: 22,
        costoSoles: 5.5,
        caminataM: 1350,
        fuenteId: 'SRC_ATU_REF',
        tramos: [
          { orden: 1, tipo: 'caminata', descripcion: 'Caminata a Av. Próceres', duracionMin: 9, distanciaM: 700 },
          { orden: 2, tipo: 'espera', descripcion: 'Cola en paradero de salida', duracionMin: 12, distanciaM: 0 },
          { orden: 3, tipo: 'bus', descripcion: 'Bus hacia Puente Nuevo / Evitamiento', duracionMin: 41, distanciaM: 9800 },
          { orden: 4, tipo: 'transbordo', descripcion: 'Transbordo en Trébol Javier Prado', duracionMin: 9, distanciaM: 200 },
          { orden: 5, tipo: 'bus', descripcion: 'Corredor Javier Prado hacia San Isidro', duracionMin: 21, distanciaM: 6800 },
          { orden: 6, tipo: 'caminata', descripcion: 'Caminata al destino', duracionMin: 6, distanciaM: 450 }
        ]
      },
      {
        id: 'ALT-SJL-SI-B',
        codigo: 'Opción B',
        nombre: 'Bus directo Av. Abancay → Av. Arequipa (hora punta)',
        modo: 'bus',
        recorrido: 'Túnel Santa Rosa → Av. Tacna → Av. Arequipa → San Isidro',
        salida: '06:35',
        duracionMin: 125,
        rangoMin: 108,
        rangoMax: 145,
        nivelNominal: 80,
        muestraObservada: 20,
        costoSoles: 4.5,
        caminataM: 1100,
        fuenteId: 'SRC_PILOT_SIM',
        tramos: [
          { orden: 1, tipo: 'caminata', descripcion: 'Caminata al paradero', duracionMin: 7, distanciaM: 550 },
          { orden: 2, tipo: 'espera', descripcion: 'Espera en hora punta', duracionMin: 14, distanciaM: 0 },
          { orden: 3, tipo: 'bus', descripcion: 'Recorrido por Rímac / Tacna / Arequipa', duracionMin: 97, distanciaM: 16200 },
          { orden: 4, tipo: 'caminata', descripcion: 'Caminata final', duracionMin: 7, distanciaM: 550 }
        ]
      },
      {
        id: 'ALT-SJL-SI-C',
        codigo: 'Opción C',
        nombre: 'Taxi por aplicativo vía Túnel Santa Rosa + Vía Expresa',
        modo: 'taxi',
        recorrido: 'Túnel Santa Rosa → Av. Tacna → Paseo de la República',
        salida: '06:45',
        duracionMin: 78,
        rangoMin: 65,
        rangoMax: 95,
        nivelNominal: 80,
        muestraObservada: 16,
        costoSoles: 34.0,
        caminataM: 150,
        fuenteId: 'SRC_PILOT_SIM',
        tramos: [
          { orden: 1, tipo: 'espera', descripcion: 'Espera de taxi en SJL', duracionMin: 8, distanciaM: 0 },
          { orden: 2, tipo: 'taxi', descripcion: 'Trayecto con tarifa dinámica hora punta', duracionMin: 68, distanciaM: 17100 },
          { orden: 3, tipo: 'caminata', descripcion: 'Ingreso al destino', duracionMin: 2, distanciaM: 150 }
        ]
      },
      {
        id: 'ALT-SJL-SI-D',
        codigo: 'Opción D',
        nombre: 'Auto particular por Evitamiento y Javier Prado',
        modo: 'auto',
        recorrido: 'Malecón Checa → Vía de Evitamiento → Javier Prado',
        salida: '06:30',
        duracionMin: 88,
        rangoMin: 74,
        rangoMax: 106,
        nivelNominal: 80,
        muestraObservada: 15,
        costoSoles: 24.5,
        caminataM: 400,
        fuenteId: 'SRC_PILOT_SIM',
        tramos: [
          { orden: 1, tipo: 'auto', descripcion: 'Conducción + peaje Evitamiento', duracionMin: 83, distanciaM: 17300 },
          { orden: 2, tipo: 'caminata', descripcion: 'Desde estacionamiento', duracionMin: 5, distanciaM: 400 }
        ]
      }
    ]
  },
  {
    key: 'Comas->Miraflores',
    origin: 'Comas',
    destination: 'Miraflores',
    distanceKm: 21.0,
    corridorId: 'eo-20',
    description: 'Eje Lima Norte – Centro – Sur (Av. Universitaria / Av. Brasil)',
    alternatives: [
      {
        id: 'ALT-CO-MI-A',
        codigo: 'Opción A',
        nombre: 'Bus Av. Universitaria + Corredor Azul (Arequipa)',
        modo: 'bus',
        recorrido: 'Av. Universitaria → Plaza San Miguel → Av. Pardo / Arequipa',
        salida: '06:20',
        duracionMin: 105,
        rangoMin: 92,
        rangoMax: 122,
        nivelNominal: 80,
        muestraObservada: 18,
        costoSoles: 5.5,
        caminataM: 1400,
        fuenteId: 'SRC_ATU_REF',
        tramos: [
          { orden: 1, tipo: 'caminata', descripcion: 'Caminata a Av. Universitaria', duracionMin: 9, distanciaM: 700 },
          { orden: 2, tipo: 'espera', descripcion: 'Espera de unidad', duracionMin: 11, distanciaM: 0 },
          { orden: 3, tipo: 'bus', descripcion: 'Tramo Lima Norte – Jesús María', duracionMin: 54, distanciaM: 14500 },
          { orden: 4, tipo: 'transbordo', descripcion: 'Transbordo hacia Miraflores', duracionMin: 8, distanciaM: 150 },
          { orden: 5, tipo: 'bus', descripcion: 'Tramo hacia Óvalo Miraflores', duracionMin: 16, distanciaM: 5200 },
          { orden: 6, tipo: 'caminata', descripcion: 'Caminata final', duracionMin: 7, distanciaM: 550 }
        ]
      },
      {
        id: 'ALT-CO-MI-B',
        codigo: 'Opción B',
        nombre: 'Auto particular por Panamericana Norte y Costa Verde',
        modo: 'auto',
        recorrido: 'Av. Túpac Amaru → Panamericana Norte → Circuito de Playas',
        salida: '06:35',
        duracionMin: 82,
        rangoMin: 70,
        rangoMax: 98,
        nivelNominal: 80,
        muestraObservada: 15,
        costoSoles: 28.0,
        caminataM: 350,
        fuenteId: 'SRC_PILOT_SIM',
        tramos: [
          { orden: 1, tipo: 'auto', descripcion: 'Conducción vía Costa Verde', duracionMin: 78, distanciaM: 21400 },
          { orden: 2, tipo: 'caminata', descripcion: 'Desde estacionamiento', duracionMin: 4, distanciaM: 350 }
        ]
      }
    ]
  }
];

/**
 * Datos geoespaciales reales de Lima Metropolitana para TuRuta Viva
 * (Polilíneas GeoJSON, paraderos autorizados, unidades simuladas y alertas de congestión)
 */
export const TURUTA_CORRIDORS = {
  'eo-20': {
    id: 'eo-20',
    codigoAtu: 'EO-20',
    nombreComercial: 'La 50 — Corredor Av. Alfonso Ugarte / Av. Brasil',
    empresa: 'Empresa de Transportes Unidos S.A.',
    ruc: '20104589321',
    viajeActivoId: 'f0eebc99-9c0b-4ef8-bb6d-6bb9bd380a77',
    color: '#0284c7',
    tarifaRef: 'S/ 2.00 – S/ 3.00',
    center: [-12.0671, -77.0445],
    zoom: 14,
    routePoints: [
      [-12.0435, -77.0419],
      [-12.0463, -77.0428],
      [-12.0508, -77.0426],
      [-12.0550, -77.0425],
      [-12.0604, -77.0417],
      [-12.0638, -77.0421],
      [-12.0671, -77.0428],
      [-12.0715, -77.0445],
      [-12.0760, -77.0462],
      [-12.0805, -77.0481],
      [-12.0850, -77.0501],
      [-12.0890, -77.0534],
      [-12.0928, -77.0568]
    ],
    stops: [
      { id: 'stop-au-1', orden: 1, nombre: 'Paradero Plaza Unión', lat: -12.0435, lng: -77.0419, routeIndex: 0, demand: 14 },
      { id: 'stop-au-2', orden: 2, nombre: 'Paradero Dos de Mayo', lat: -12.0463, lng: -77.0428, routeIndex: 1, demand: 22 },
      { id: 'stop-au-3', orden: 3, nombre: 'Paradero Hospital Loayza', lat: -12.0550, lng: -77.0425, routeIndex: 3, demand: 19 },
      { id: 'stop-au-4', orden: 4, nombre: 'Paradero Plaza Bolognesi', lat: -12.0604, lng: -77.0417, routeIndex: 4, demand: 31 },
      { id: 'stop-au-5', orden: 5, nombre: 'Paradero Alfonso Ugarte / Brasil', lat: -12.0671, lng: -77.0428, routeIndex: 6, demand: 38 },
      { id: 'stop-au-6', orden: 6, nombre: 'Paradero Hospital del Niño (Brasil Cdra 6)', lat: -12.0760, lng: -77.0462, routeIndex: 8, demand: 26 },
      { id: 'stop-au-7', orden: 7, nombre: 'Paradero Brasil Cdra 10 / Jesús María', lat: -12.0850, lng: -77.0501, routeIndex: 10, demand: 34 },
      { id: 'stop-au-8', orden: 8, nombre: 'Paradero Óvalo Brasil / Magdalena', lat: -12.0928, lng: -77.0568, routeIndex: 12, demand: 16 }
    ],
    initialBuses: [
      {
        id: 'bus-eo20-1',
        placa: 'A4F-782',
        codigoInterno: 'EO-20 · Unidad 104',
        viajeId: 'f0eebc99-9c0b-4ef8-bb6d-6bb9bd380a77',
        segmentIndex: 3,
        progress: 0.25,
        speedKmh: 24.5,
        occupancy: 'AMARILLO',
        occupancyVotes: { VERDE: 2, AMARILLO: 7, ROJO: 3 },
        isPrimary: true
      },
      {
        id: 'bus-eo20-2',
        placa: 'B8K-319',
        codigoInterno: 'EO-20 · Unidad 118 (Delantera)',
        viajeId: 'a1eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        segmentIndex: 7,
        progress: 0.4,
        speedKmh: 21.0,
        occupancy: 'ROJO',
        occupancyVotes: { VERDE: 0, AMARILLO: 3, ROJO: 9 },
        isPrimary: false
      },
      {
        id: 'bus-eo20-3',
        placa: 'C2M-905',
        codigoInterno: 'EO-20 · Unidad 132 (Trasera)',
        viajeId: 'b2eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
        segmentIndex: 1,
        progress: 0.1,
        speedKmh: 27.8,
        occupancy: 'VERDE',
        occupancyVotes: { VERDE: 6, AMARILLO: 1, ROJO: 0 },
        isPrimary: false
      }
    ],
    congestionAlerts: [
      {
        id: 'cong-au-1',
        paradero: 'Paradero Alfonso Ugarte / Plaza Bolognesi',
        tipo: 'Paradero Colapsado · Doble Fila',
        severidad: 'ALTA',
        busesDetenidos: 6,
        carrilAfectado: 'Carril derecho y central',
        recomendacion: 'Cambia al carril izquierdo 300 m antes de Plaza Bolognesi o toma desvío por Av. Guzmán Blanco / Av. Garzón.',
        center: [-12.0635, -77.0422],
        radiusMeters: 220
      },
      {
        id: 'cong-br-2',
        paradero: 'Paradero Brasil Cdra 10',
        tipo: 'Acumulación de combis y abordaje lento',
        severidad: 'MEDIA',
        busesDetenidos: 4,
        carrilAfectado: 'Carril derecho',
        recomendacion: 'Usa la vía auxiliar izquierda o vía alterna por Av. Salaverry / Jr. Horacio Urteaga.',
        center: [-12.0850, -77.0501],
        radiusMeters: 180
      }
    ]
  },
  'io-07': {
    id: 'io-07',
    codigoAtu: 'IO-07',
    nombreComercial: 'El Chino / Eje Evitamiento – Javier Prado',
    empresa: 'Consorcio Vial Lima Este S.A.',
    ruc: '20541982764',
    viajeActivoId: 'e9eebc99-9c0b-4ef8-bb6d-6bb9bd380b88',
    color: '#0d9488',
    tarifaRef: 'S/ 2.50 – S/ 4.00',
    center: [-12.0885, -77.0150],
    zoom: 13,
    routePoints: [
      [-12.0418, -77.0014],
      [-12.0610, -76.9890],
      [-12.0858, -76.9765],
      [-12.0875, -76.9905],
      [-12.0895, -77.0040],
      [-12.0906, -77.0145],
      [-12.0913, -77.0242],
      [-12.0908, -77.0375],
      [-12.0896, -77.0504]
    ],
    stops: [
      { id: 'stop-jp-1', orden: 1, nombre: 'Paradero Puente Nuevo (Evitamiento)', lat: -12.0418, lng: -77.0014, routeIndex: 0, demand: 47 },
      { id: 'stop-jp-2', orden: 2, nombre: 'Paradero Trébol de Javier Prado', lat: -12.0858, lng: -76.9765, routeIndex: 2, demand: 36 },
      { id: 'stop-jp-3', orden: 3, nombre: 'Paradero Óvalo Quiñones / San Borja', lat: -12.0895, lng: -77.0040, routeIndex: 4, demand: 29 },
      { id: 'stop-jp-4', orden: 4, nombre: 'Paradero Masías / San Isidro', lat: -12.0913, lng: -77.0242, routeIndex: 6, demand: 41 },
      { id: 'stop-jp-5', orden: 5, nombre: 'Paradero Pershing / Jesús María', lat: -12.0896, lng: -77.0504, routeIndex: 8, demand: 21 }
    ],
    initialBuses: [
      {
        id: 'bus-io07-1',
        placa: 'D7P-441',
        codigoInterno: 'IO-07 · Unidad 208',
        viajeId: 'e9eebc99-9c0b-4ef8-bb6d-6bb9bd380b88',
        segmentIndex: 3,
        progress: 0.3,
        speedKmh: 19.4,
        occupancy: 'ROJO',
        occupancyVotes: { VERDE: 0, AMARILLO: 2, ROJO: 11 },
        isPrimary: true
      },
      {
        id: 'bus-io07-2',
        placa: 'F1R-612',
        codigoInterno: 'IO-07 · Unidad 215 (Delantera)',
        viajeId: 'c3eebc99-9c0b-4ef8-bb6d-6bb9bd380b33',
        segmentIndex: 5,
        progress: 0.6,
        speedKmh: 22.1,
        occupancy: 'AMARILLO',
        occupancyVotes: { VERDE: 1, AMARILLO: 6, ROJO: 2 },
        isPrimary: false
      },
      {
        id: 'bus-io07-3',
        placa: 'G5T-209',
        codigoInterno: 'IO-07 · Unidad 221 (Trasera)',
        viajeId: 'd4eebc99-9c0b-4ef8-bb6d-6bb9bd380b44',
        segmentIndex: 1,
        progress: 0.5,
        speedKmh: 26.0,
        occupancy: 'VERDE',
        occupancyVotes: { VERDE: 5, AMARILLO: 2, ROJO: 0 },
        isPrimary: false
      }
    ],
    congestionAlerts: [
      {
        id: 'cong-pn-1',
        paradero: 'Paradero Puente Nuevo (Vía de Evitamiento)',
        tipo: 'Cuello de botella crítico · Triple fila',
        severidad: 'CRITICA',
        busesDetenidos: 9,
        carrilAfectado: 'Carril auxiliar y derecho',
        recomendacion: 'Mantente en el carril izquierdo de Evitamiento 500 m antes de Puente Nuevo o usa Av. Ramiro Prialé.',
        center: [-12.0418, -77.0014],
        radiusMeters: 280
      },
      {
        id: 'cong-ms-2',
        paradero: 'Paradero Masías / Av. Javier Prado',
        tipo: 'Paradero Colapsado · Hora Punta',
        severidad: 'ALTA',
        busesDetenidos: 7,
        carrilAfectado: 'Carril derecho hacia San Isidro',
        recomendacion: 'Desvíate por Av. Canadá o Av. Aramburú para evitar el embudo de Masías.',
        center: [-12.0913, -77.0242],
        radiusMeters: 230
      }
    ]
  }
};

/**
 * Datos base para el panel de evaluación del predictor (RF16 / AD-05 / AD-06).
 * Separación estricta: los datos simulados nunca se mezclan con observaciones reales.
 */
export const EVALUATION_BENCHMARK = {
  trainingWindow: '01/11/2026 – 18/11/2026 (simulado de calibración)',
  testWindow: '19/11/2026 – 24/11/2026 (conjunto posterior independiente)',
  baselineMaeMin: 9.4,
  predictorMaeMin: 8.6, // Mejora de 8.5% (< 10% -> aún se mantiene la línea base según regla AD-05!)
  adoptionThresholdPct: 10,
  nominalIntervalPct: 80,
  observedCoveragePct: 79.2,
  targetCoverageRange: '75 % – 85 %',
  simulatedSamplesCount: 64
};
