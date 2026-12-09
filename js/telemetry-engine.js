/**
 * Motor Geoespacial y de Telemetría Colaborativa — TuRuta Viva
 * Implementa:
 * - Cálculos geodésicos WGS84 (Haversine en metros)
 * - Map Matching contra polilíneas de ruta (RF01, meta >= 85% / <= 35 m)
 * - Cálculo dinámico de ETA y alertas de cercanía (RF03, RF05)
 * - Reporte de aforo en 1 toque Verde/Amarillo/Rojo (RF04)
 * - Control de intervalos anti-trencito / Headways (RF06)
 * - Asistente de voz manos libres TTS en español (RF07)
 * - Demanda en siguientes paraderos (RF08) y alertas de paraderos colapsados (RF09)
 * - Integración Supabase Realtime WebSocket (telemetria_bruta) con respaldo automático
 */

import { TURUTA_CORRIDORS } from '../data/pilot-data.js';

const SUPABASE_URL = 'https://byenijtvafagrjfiqiyt.supabase.co';
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ5ZW5panR2YWZhZ3JqZmlxaXl0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk1MTM5MDcsImV4cCI6MjEwNTA4OTkwN30._ckknv6fsVCFVgkQgK07yCIlMielo2WuUkpnoAcikZ4';

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function pointToSegmentDistanceMeters(lat, lng, p1, p2) {
  const [lat1, lng1] = p1;
  const [lat2, lng2] = p2;
  const dx = lat2 - lat1;
  const dy = lng2 - lng1;
  if (dx === 0 && dy === 0) return haversineMeters(lat, lng, lat1, lng1);
  const t = Math.max(0, Math.min(1, ((lat - lat1) * dx + (lng - lng1) * dy) / (dx * dx + dy * dy)));
  const projLat = lat1 + t * dx;
  const projLng = lng1 + t * dy;
  return haversineMeters(lat, lng, projLat, projLng);
}

/**
 * Map Matching geoespacial: verifica si una coordenada GPS pertenece a una ruta autorizada
 * dentro de un umbral (por defecto 40 m).
 */
export function matchPointToRoute(lat, lng, routePoints, thresholdMeters = 40) {
  let minDistance = Infinity;
  let closestSegmentIndex = 0;

  for (let i = 0; i < routePoints.length - 1; i++) {
    const dist = pointToSegmentDistanceMeters(lat, lng, routePoints[i], routePoints[i + 1]);
    if (dist < minDistance) {
      minDistance = dist;
      closestSegmentIndex = i;
    }
  }

  return {
    matched: minDistance <= thresholdMeters,
    distanceMeters: Math.round(minDistance),
    closestSegmentIndex,
    thresholdMeters
  };
}

/**
 * Calcula posición interpolada y distancia acumulada sobre la polilínea.
 */
export function getBusPosition(routePoints, segmentIndex, progress) {
  const safeIdx = Math.min(Math.max(0, segmentIndex), routePoints.length - 2);
  const p1 = routePoints[safeIdx];
  const p2 = routePoints[safeIdx + 1];
  const lat = p1[0] + (p2[0] - p1[0]) * progress;
  const lng = p1[1] + (p2[1] - p1[1]) * progress;
  return { lat, lng };
}

export function computeRouteDistanceMeters(routePoints, fromIdx, fromProgress, toIdx, toProgress = 0) {
  if (fromIdx > toIdx || (fromIdx === toIdx && fromProgress > toProgress)) {
    return -1; // Ya pasó el punto
  }
  let dist = 0;
  for (let i = fromIdx; i <= toIdx && i < routePoints.length - 1; i++) {
    const segLen = haversineMeters(
      routePoints[i][0],
      routePoints[i][1],
      routePoints[i + 1][0],
      routePoints[i + 1][1]
    );
    if (i === fromIdx && i === toIdx) {
      dist += segLen * Math.max(0, toProgress - fromProgress);
    } else if (i === fromIdx) {
      dist += segLen * (1 - fromProgress);
    } else if (i === toIdx) {
      dist += segLen * toProgress;
    } else {
      dist += segLen;
    }
  }
  return Math.round(dist);
}

/**
 * Calcula ETA dinámico en minutos según velocidad actual del bus.
 */
export function calculateDynamicEtaMinutes(distanceMeters, speedKmh) {
  if (distanceMeters < 0) return null;
  const safeSpeedKmh = Math.max(8, speedKmh || 18); // Mínimo realista en congestión Lima
  const metersPerMin = (safeSpeedKmh * 1000) / 60;
  return Math.max(1, Math.round(distanceMeters / metersPerMin));
}

/**
 * Calcula separación (Headway / Anti-trencito) entre bus actual, bus delantero y trasero (RF06).
 */
export function calculateHeadways(routePoints, primaryBus, allBuses) {
  const posMetric = (b) => b.segmentIndex + b.progress;
  const myPos = posMetric(primaryBus);

  let ahead = null;
  let aheadDist = Infinity;
  let behind = null;
  let behindDist = Infinity;

  for (const other of allBuses) {
    if (other.id === primaryBus.id) continue;
    const otherPos = posMetric(other);
    if (otherPos > myPos) {
      const dist = computeRouteDistanceMeters(
        routePoints,
        primaryBus.segmentIndex,
        primaryBus.progress,
        other.segmentIndex,
        other.progress
      );
      if (dist >= 0 && dist < aheadDist) {
        aheadDist = dist;
        ahead = other;
      }
    } else {
      const dist = computeRouteDistanceMeters(
        routePoints,
        other.segmentIndex,
        other.progress,
        primaryBus.segmentIndex,
        primaryBus.progress
      );
      if (dist >= 0 && dist < behindDist) {
        behindDist = dist;
        behind = other;
      }
    }
  }

  const aheadMin = ahead ? calculateDynamicEtaMinutes(aheadDist, primaryBus.speedKmh) : null;
  const behindMin = behind ? calculateDynamicEtaMinutes(behindDist, behind.speedKmh) : null;

  let status = 'OPTIMO';
  let recommendation = 'Separación óptima con tu flota. Mantén ritmo constante y seguro.';

  if (aheadMin !== null && aheadMin <= 2) {
    status = 'MUY_CERCA';
    recommendation = `Riesgo de trencito: unidad delantera a solo ${aheadMin} min (${aheadDist} m). Reduce ligeramente la velocidad.`;
  } else if (aheadMin !== null && aheadMin >= 9) {
    status = 'ATRASADO';
    recommendation = `Brecha amplia de ${aheadMin} min con la unidad delantera. Mantén ritmo fluido sin paradas innecesarias.`;
  } else if (behindMin !== null && behindMin <= 2) {
    status = 'PERSEGUIDO';
    recommendation = `La unidad trasera se aproxima a ${behindMin} min. Evita detenciones prolongadas en paraderos.`;
  }

  return {
    ahead: ahead ? { bus: ahead, distanceMeters: aheadDist, minutes: aheadMin } : null,
    behind: behind ? { bus: behind, distanceMeters: behindDist, minutes: behindMin } : null,
    status,
    recommendation
  };
}

/**
 * Síntesis de voz manos libres (TTS) en español (RF07)
 */
export function speakSpanish(text) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'es-PE';
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

/**
 * Controlador principal del Monitor en Vivo TuRuta Viva
 */
export class TuRutaLiveController {
  constructor(options) {
    this.mapElementId = options.mapElementId;
    this.onStateUpdate = options.onStateUpdate || (() => {});
    this.onProximityAlert = options.onProximityAlert || (() => {});
    this.onConnectionChange = options.onConnectionChange || (() => {});

    this.map = null;
    this.routeLayer = null;
    this.stopMarkers = [];
    this.busMarkers = new Map();
    this.congestionLayers = [];
    this.userMarker = null;

    this.corridorId = 'eo-20';
    this.selectedStopId = null;
    this.buses = [];
    this.autoSimTimer = null;
    this.isAutoSimulating = true;
    this.proximityThresholdMin = 3;
    this.lastProximityAlertKey = '';
    this.ttsAutoEnabled = false;
    this.gpsWatchId = null;
    this.lastMapMatch = null;
    this.anonymousDeviceId = this._generateSessionUuid();

    this.supabaseClient = null;
    this.realtimeConnected = false;
    this.lastTelemetryTimestamp = null;
    this.telemetryCount = 0;
  }

  _generateSessionUuid() {
    // RNF05: Identificador temporal de sesión, anónimo y destruido al cerrar
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return '00000000-0000-4000-8000-' + Math.random().toString(16).slice(2, 14).padEnd(12, '0');
  }

  init() {
    if (typeof window === 'undefined' || typeof window.L === 'undefined') {
      this.onConnectionChange({
        mode: 'error',
        label: 'Leaflet no disponible (revisa conexión a internet)'
      });
      return false;
    }

    const corridor = TURUTA_CORRIDORS[this.corridorId];
    this.map = window.L.map(this.mapElementId, { zoomControl: true }).setView(corridor.center, corridor.zoom);

    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap · TuRuta Viva'
    }).addTo(this.map);

    this._initSupabaseRealtime();
    this.loadCorridor(this.corridorId);
    this.startAutoSimulation();

    // Recalcular mapa automáticamente al rotar el celular o redimensionar la ventana
    const mapEl = document.getElementById(this.mapElementId);
    if (mapEl && typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => {
        this.invalidateSize();
      });
      this._resizeObserver.observe(mapEl);
    }
    setTimeout(() => this.invalidateSize(), 250);
    return true;
  }

  invalidateSize() {
    if (this.map) {
      this.map.invalidateSize();
    }
  }

  _initSupabaseRealtime() {
    if (typeof window === 'undefined' || typeof window.supabase === 'undefined') {
      this.onConnectionChange({
        mode: 'sim',
        label: 'Modo Simulación Local (CDN Realtime no cargado)'
      });
      return;
    }

    try {
      this.supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
      this.onConnectionChange({
        mode: 'connecting',
        label: 'Conectando WebSocket Supabase...'
      });

      this.supabaseClient
        .channel('canal-telemetria')
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'telemetria_bruta' },
          () => {
            this.lastTelemetryTimestamp = new Date().toLocaleTimeString('es-PE');
            this.telemetryCount += 1;
            this.onConnectionChange({
              mode: 'live',
              label: `WebSocket En Vivo · Último dato ${this.lastTelemetryTimestamp}`
            });
          }
        )
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            this.realtimeConnected = true;
            this.onConnectionChange({
              mode: 'live',
              label: 'En vivo (Supabase Realtime conectado)'
            });
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            this.realtimeConnected = false;
            this.onConnectionChange({
              mode: 'sim',
              label: 'Simulación colaborativa activa (respaldo local)'
            });
          }
        });
    } catch {
      this.realtimeConnected = false;
      this.onConnectionChange({
        mode: 'sim',
        label: 'Simulación colaborativa activa (respaldo local)'
      });
    }
  }

  loadCorridor(corridorId) {
    const corridor = TURUTA_CORRIDORS[corridorId];
    if (!corridor || !this.map) return;

    this.corridorId = corridorId;
    this.selectedStopId = corridor.stops[Math.min(4, corridor.stops.length - 1)].id;
    this.buses = corridor.initialBuses.map((b) => ({
      ...b,
      occupancyVotes: { ...b.occupancyVotes }
    }));

    // Limpiar capas previas
    if (this.routeLayer) this.map.removeLayer(this.routeLayer);
    this.stopMarkers.forEach((m) => this.map.removeLayer(m));
    this.stopMarkers = [];
    this.busMarkers.forEach((m) => this.map.removeLayer(m));
    this.busMarkers.clear();
    this.congestionLayers.forEach((l) => this.map.removeLayer(l));
    this.congestionLayers = [];

    // Dibujar polilínea GeoJSON de la ruta autorizada
    this.routeLayer = window.L.polyline(corridor.routePoints, {
      color: corridor.color,
      weight: 5,
      opacity: 0.85
    }).addTo(this.map);

    // Dibujar alertas de congestión (RF09 - alerta_congestion)
    for (const alert of corridor.congestionAlerts) {
      const fill = alert.severidad === 'CRITICA' ? '#dc2626' : alert.severidad === 'ALTA' ? '#ea580c' : '#d97706';
      const circle = window.L.circle(alert.center, {
        radius: alert.radiusMeters,
        color: fill,
        fillColor: fill,
        fillOpacity: 0.2,
        weight: 2,
        dashArray: '6 4'
      })
        .addTo(this.map)
        .bindPopup(
          `<strong>⚠ ${alert.tipo}</strong><br>${alert.paradero}<br><small>${alert.busesDetenidos} buses acumulados · ${alert.carrilAfectado}</small><br><em>${alert.recomendacion}</em>`
        );
      this.congestionLayers.push(circle);
    }

    // Dibujar paraderos oficiales
    for (const stop of corridor.stops) {
      const isSelected = stop.id === this.selectedStopId;
      const marker = window.L.circleMarker([stop.lat, stop.lng], {
        radius: isSelected ? 9 : 7,
        color: isSelected ? '#0f172a' : '#dc2626',
        fillColor: isSelected ? '#facc15' : '#ef4444',
        fillOpacity: 0.95,
        weight: 2
      })
        .addTo(this.map)
        .bindPopup(
          `<strong>${stop.nombre}</strong><br>Paradero #${stop.orden} · Demanda estimada: ${stop.demand} personas`
        );
      marker.on('click', () => {
        this.selectStop(stop.id);
      });
      this.stopMarkers.push(marker);
    }

    this.map.fitBounds(this.routeLayer.getBounds(), { padding: [36, 36] });
    this._renderBusMarkers();
    this._emitState();
  }

  selectStop(stopId) {
    this.selectedStopId = stopId;
    this.lastProximityAlertKey = '';
    const corridor = TURUTA_CORRIDORS[this.corridorId];
    corridor.stops.forEach((stop, idx) => {
      const marker = this.stopMarkers[idx];
      if (!marker) return;
      const isSelected = stop.id === stopId;
      marker.setStyle({
        radius: isSelected ? 9 : 7,
        color: isSelected ? '#0f172a' : '#dc2626',
        fillColor: isSelected ? '#facc15' : '#ef4444'
      });
    });
    this._emitState();
  }

  setProximityThreshold(minutes) {
    this.proximityThresholdMin = Math.max(1, Math.min(15, Number(minutes) || 3));
    this.lastProximityAlertKey = '';
    this._emitState();
  }

  setTtsAuto(enabled) {
    this.ttsAutoEnabled = Boolean(enabled);
  }

  _busBadgeColor(occupancy) {
    if (occupancy === 'VERDE') return '#16a34a';
    if (occupancy === 'ROJO') return '#dc2626';
    return '#d97706';
  }

  _createBusIcon(bus) {
    const color = this._busBadgeColor(bus.occupancy);
    const border = bus.isPrimary ? '3px solid #0f172a' : '2px solid #ffffff';
    return window.L.divIcon({
      className: 'turuta-bus-icon',
      html: `<div style="background:${color};color:#fff;border:${border};border-radius:999px;padding:4px 8px;font-weight:700;font-size:11px;white-space:nowrap;box-shadow:0 2px 8px rgba(15,23,42,.35);display:inline-flex;align-items:center;gap:4px;">🚌 ${bus.placa}</div>`,
      iconSize: [86, 26],
      iconAnchor: [43, 13]
    });
  }

  _renderBusMarkers() {
    const corridor = TURUTA_CORRIDORS[this.corridorId];
    for (const bus of this.buses) {
      const pos = getBusPosition(corridor.routePoints, bus.segmentIndex, bus.progress);
      bus.lat = pos.lat;
      bus.lng = pos.lng;

      const occText =
        bus.occupancy === 'VERDE'
          ? 'Asientos libres'
          : bus.occupancy === 'AMARILLO'
          ? 'Pasajeros de pie'
          : 'Unidad llena';

      const popupHtml = `
        <strong>${bus.codigoInterno}</strong> (${bus.placa})<br>
        Velocidad: <strong>${bus.speedKmh.toFixed(1)} km/h</strong><br>
        Aforo reportado: <strong>${bus.occupancy} (${occText})</strong>
      `;

      let marker = this.busMarkers.get(bus.id);
      if (!marker) {
        marker = window.L.marker([pos.lat, pos.lng], { icon: this._createBusIcon(bus) }).addTo(this.map);
        this.busMarkers.set(bus.id, marker);
      } else {
        marker.setLatLng([pos.lat, pos.lng]);
        marker.setIcon(this._createBusIcon(bus));
      }
      marker.bindPopup(popupHtml);
    }
  }

  async stepSimulation({ pushToCloud = false } = {}) {
    const corridor = TURUTA_CORRIDORS[this.corridorId];
    const maxSeg = corridor.routePoints.length - 2;

    for (const bus of this.buses) {
      const deltaProgress = 0.22 + Math.random() * 0.14;
      bus.progress += deltaProgress;
      if (bus.progress >= 1) {
        bus.progress -= 1;
        bus.segmentIndex += 1;
        if (bus.segmentIndex > maxSeg) {
          bus.segmentIndex = 0;
          bus.progress = 0;
        }
      }
      bus.speedKmh = Number((16 + Math.random() * 16).toFixed(1));
    }

    this._renderBusMarkers();
    this.lastTelemetryTimestamp = new Date().toLocaleTimeString('es-PE');
    this.telemetryCount += 1;

    const primary = this.buses.find((b) => b.isPrimary) || this.buses[0];

    // Enviar coordenada WKT PostGIS a Supabase si está conectado y se solicitó
    if (pushToCloud && this.supabaseClient && primary) {
      try {
        await this.supabaseClient.from('telemetria_bruta').insert([
          {
            viaje_id: corridor.viajeActivoId,
            dispositivo_anonimo_id: this.anonymousDeviceId,
            geom: `POINT(${primary.lng.toFixed(6)} ${primary.lat.toFixed(6)})`,
            velocidad_kmh: primary.speedKmh
          }
        ]);
      } catch {
        // Respaldo silencioso: la UI sigue operando localmente
      }
    }

    this._emitState();
  }

  startAutoSimulation() {
    this.stopAutoSimulation();
    this.isAutoSimulating = true;
    this.autoSimTimer = setInterval(() => {
      this.stepSimulation({ pushToCloud: false });
    }, 3000);
  }

  stopAutoSimulation() {
    this.isAutoSimulating = false;
    if (this.autoSimTimer) {
      clearInterval(this.autoSimTimer);
      this.autoSimTimer = null;
    }
  }

  toggleAutoSimulation() {
    if (this.isAutoSimulating) {
      this.stopAutoSimulation();
    } else {
      this.startAutoSimulation();
    }
    this._emitState();
    return this.isAutoSimulating;
  }

  centerOnPrimaryBus() {
    const primary = this.buses.find((b) => b.isPrimary) || this.buses[0];
    if (primary && this.map) {
      this.map.setView([primary.lat, primary.lng], 15);
      const marker = this.busMarkers.get(primary.id);
      if (marker) marker.openPopup();
    }
  }

  focusCongestionAlert(alertId) {
    const corridor = TURUTA_CORRIDORS[this.corridorId];
    const alert = corridor.congestionAlerts.find((a) => a.id === alertId);
    if (alert && this.map) {
      this.map.setView(alert.center, 16);
    }
  }

  /**
   * RF04: Reporte de aforo en 1 toque (VERDE, AMARILLO, ROJO)
   */
  async reportOccupancy(level) {
    const normalized = ['VERDE', 'AMARILLO', 'ROJO'].includes(level) ? level : 'AMARILLO';
    const primary = this.buses.find((b) => b.isPrimary) || this.buses[0];
    if (!primary) return null;

    primary.occupancy = normalized;
    primary.occupancyVotes[normalized] = (primary.occupancyVotes[normalized] || 0) + 1;
    this._renderBusMarkers();

    // Intentar persistir en tabla reporte_aforo_crowd de Supabase si existe
    if (this.supabaseClient) {
      try {
        await this.supabaseClient.from('reporte_aforo_crowd').insert([
          {
            viaje_id: primary.viajeId,
            nivel: normalized
          }
        ]);
      } catch {
        // Respaldo local garantizado
      }
    }

    this._emitState();
    return { bus: primary.codigoInterno, level: normalized, timestamp: new Date().toLocaleTimeString('es-PE') };
  }

  /**
   * RF01: Activa o simula emparejamiento de ruta (Map Matching) por GPS
   */
  testMapMatching({ useRealGps = false } = {}) {
    const corridor = TURUTA_CORRIDORS[this.corridorId];
    return new Promise((resolve) => {
      const applyPoint = (lat, lng, sourceLabel) => {
        const result = matchPointToRoute(lat, lng, corridor.routePoints, 45);
        this.lastMapMatch = {
          ...result,
          lat,
          lng,
          sourceLabel,
          corridorCode: corridor.codigoAtu,
          timestamp: new Date().toLocaleTimeString('es-PE')
        };

        if (this.map) {
          if (this.userMarker) this.map.removeLayer(this.userMarker);
          this.userMarker = window.L.circleMarker([lat, lng], {
            radius: 8,
            color: '#1d4ed8',
            fillColor: '#3b82f6',
            fillOpacity: 0.9,
            weight: 3
          })
            .addTo(this.map)
            .bindPopup(
              `<strong>Tu ubicación (${sourceLabel})</strong><br>${
                result.matched
                  ? `✅ Emparejado con ${corridor.codigoAtu} (${result.distanceMeters} m)`
                  : `❌ Fuera de corredor (${result.distanceMeters} m de ${corridor.codigoAtu})`
              }`
            )
            .openPopup();
        }
        this._emitState();
        resolve(this.lastMapMatch);
      };

      if (useRealGps && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        navigator.geolocation.getCurrentPosition(
          (pos) => applyPoint(pos.coords.latitude, pos.coords.longitude, 'GPS del dispositivo'),
          () => {
            // Fallback limpio a coordenada a bordo simulada en Av. Alfonso Ugarte / Brasil
            const primary = this.buses.find((b) => b.isPrimary) || this.buses[0];
            applyPoint(primary.lat + 0.00012, primary.lng - 0.00008, 'GPS simulado a bordo (permiso no concedido)');
          },
          { enableHighAccuracy: true, timeout: 6000 }
        );
      } else {
        const primary = this.buses.find((b) => b.isPrimary) || this.buses[0];
        applyPoint(primary.lat + 0.0001, primary.lng - 0.00007, 'Simulación GPS a bordo');
      }
    });
  }

  getSnapshot() {
    const corridor = TURUTA_CORRIDORS[this.corridorId];
    const primary = this.buses.find((b) => b.isPrimary) || this.buses[0];
    const selectedStop = corridor.stops.find((s) => s.id === this.selectedStopId) || corridor.stops[0];

    // Calcular distancia y ETA al paradero seleccionado para el bus más cercano que aún no lo pasó
    const busesApproaching = this.buses
      .map((bus) => {
        const dist = computeRouteDistanceMeters(
          corridor.routePoints,
          bus.segmentIndex,
          bus.progress,
          selectedStop.routeIndex,
          0
        );
        const eta = calculateDynamicEtaMinutes(dist, bus.speedKmh);
        return { ...bus, distanceToStopM: dist, etaMin: eta };
      })
      .filter((b) => b.distanceToStopM >= 0)
      .sort((a, b) => a.distanceToStopM - b.distanceToStopM);

    const nextBus = busesApproaching[0] || {
      ...primary,
      distanceToStopM: null,
      etaMin: null,
      passedStop: true
    };

    const headways = calculateHeadways(corridor.routePoints, primary, this.buses);

    // Próximos 4 paraderos delante del bus principal (RF08)
    const upcomingStops = corridor.stops
      .filter((s) => s.routeIndex > primary.segmentIndex)
      .slice(0, 4)
      .map((s) => {
        const dist = computeRouteDistanceMeters(
          corridor.routePoints,
          primary.segmentIndex,
          primary.progress,
          s.routeIndex,
          0
        );
        const level = s.demand >= 32 ? 'ALTA' : s.demand >= 20 ? 'MEDIA' : 'BAJA';
        return {
          ...s,
          distanceMeters: dist,
          etaMin: calculateDynamicEtaMinutes(dist, primary.speedKmh),
          demandLevel: level
        };
      });

    return {
      corridor,
      buses: this.buses,
      primaryBus: primary,
      selectedStop,
      nextBus,
      headways,
      upcomingStops,
      congestionAlerts: corridor.congestionAlerts,
      isAutoSimulating: this.isAutoSimulating,
      proximityThresholdMin: this.proximityThresholdMin,
      realtimeConnected: this.realtimeConnected,
      lastTelemetryTimestamp: this.lastTelemetryTimestamp,
      telemetryCount: this.telemetryCount,
      lastMapMatch: this.lastMapMatch,
      anonymousDeviceId: this.anonymousDeviceId
    };
  }

  _emitState() {
    const snapshot = this.getSnapshot();
    this.onStateUpdate(snapshot);

    // RF05: Notificación de cercanía configurable
    if (
      snapshot.nextBus &&
      snapshot.nextBus.etaMin !== null &&
      snapshot.nextBus.etaMin <= this.proximityThresholdMin
    ) {
      const alertKey = `${snapshot.nextBus.id}-${snapshot.selectedStop.id}`;
      if (this.lastProximityAlertKey !== alertKey) {
        this.lastProximityAlertKey = alertKey;
        this.onProximityAlert({
          bus: snapshot.nextBus,
          stop: snapshot.selectedStop,
          etaMin: snapshot.nextBus.etaMin
        });
      }
    }

    // RF07: Alerta automática TTS para cabina si está activado y hay riesgo de trencito
    if (this.ttsAutoEnabled && snapshot.headways.status === 'MUY_CERCA') {
      speakSpanish(snapshot.headways.recommendation);
    }
  }
}
