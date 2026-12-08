-- ============================================================================
-- PROYECTO: TuRuta Viva (MVP) — Telemetría Colaborativa y Monitoreo Geoespacial
-- MOTOR: PostgreSQL 15+ con extensión PostGIS (SRID 4326 / WGS84)
-- DESCRIPCIÓN: DDL completo de las 10 tablas del Diccionario de Datos Técnico
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS postgis;

-- Tabla 1: empresa_transporte
CREATE TABLE IF NOT EXISTS empresa_transporte (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  nombre VARCHAR(120) NOT NULL,
  ruc VARCHAR(11) NOT NULL UNIQUE
);

-- Tabla 2: ruta
CREATE TABLE IF NOT EXISTS ruta (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  empresa_id UUID NOT NULL REFERENCES empresa_transporte(id) ON DELETE RESTRICT,
  codigo_atu VARCHAR(30) NOT NULL UNIQUE,
  nombre_comercial VARCHAR(100) NOT NULL,
  itinerario JSONB DEFAULT '{}'::jsonb
);

-- Tabla 3: traza_ruta
CREATE TABLE IF NOT EXISTS traza_ruta (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ruta_id UUID NOT NULL REFERENCES ruta(id) ON DELETE CASCADE,
  geom GEOGRAPHY(LineString, 4326) NOT NULL,
  variante VARCHAR(20) NOT NULL CHECK (variante IN ('Ida', 'Vuelta', 'Desvío'))
);
CREATE INDEX IF NOT EXISTS idx_traza_ruta_geom ON traza_ruta USING GIST (geom);

-- Tabla 4: paradero
CREATE TABLE IF NOT EXISTS paradero (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  nombre VARCHAR(120) NOT NULL,
  geom GEOGRAPHY(Point, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_paradero_geom ON paradero USING GIST (geom);

-- Tabla 5: paraderos_por_ruta
CREATE TABLE IF NOT EXISTS paraderos_por_ruta (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  traza_ruta_id UUID NOT NULL REFERENCES traza_ruta(id) ON DELETE CASCADE,
  paradero_id UUID NOT NULL REFERENCES paradero(id) ON DELETE CASCADE,
  orden_en_ruta INT NOT NULL CHECK (orden_en_ruta > 0),
  UNIQUE (traza_ruta_id, orden_en_ruta)
);

-- Tabla 6: unidad_vehiculo
CREATE TABLE IF NOT EXISTS unidad_vehiculo (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  empresa_id UUID NOT NULL REFERENCES empresa_transporte(id) ON DELETE RESTRICT,
  placa VARCHAR(10) NOT NULL UNIQUE,
  codigo_interno VARCHAR(20) NOT NULL,
  estado_activo BOOLEAN NOT NULL DEFAULT TRUE
);

-- Tabla 7: viaje_activo
CREATE TABLE IF NOT EXISTS viaje_activo (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  unidad_id UUID NOT NULL REFERENCES unidad_vehiculo(id) ON DELETE RESTRICT,
  traza_ruta_id UUID NOT NULL REFERENCES traza_ruta(id) ON DELETE RESTRICT,
  hora_inicio TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  hora_fin TIMESTAMPTZ NULL
);

-- Tabla 8: telemetria_bruta (BIGSERIAL para alta concurrencia de inserciones GPS)
CREATE TABLE IF NOT EXISTS telemetria_bruta (
  id BIGSERIAL PRIMARY KEY,
  viaje_id UUID NOT NULL REFERENCES viaje_activo(id) ON DELETE CASCADE,
  dispositivo_anonimo_id UUID NOT NULL,
  geom GEOGRAPHY(Point, 4326) NOT NULL,
  velocidad_kmh NUMERIC(5,2) CHECK (velocidad_kmh >= 0 AND velocidad_kmh <= 140),
  rumbo_grados NUMERIC(5,2) CHECK (rumbo_grados >= 0 AND rumbo_grados <= 360),
  fecha_captura TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_telemetria_geom ON telemetria_bruta USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_telemetria_viaje_fecha ON telemetria_bruta (viaje_id, fecha_captura DESC);

-- Tabla 9: reporte_aforo_crowd
CREATE TABLE IF NOT EXISTS reporte_aforo_crowd (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  viaje_id UUID NOT NULL REFERENCES viaje_activo(id) ON DELETE CASCADE,
  nivel VARCHAR(10) NOT NULL CHECK (nivel IN ('VERDE', 'AMARILLO', 'ROJO')),
  fecha_reporte TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tabla 10: alerta_congestion
CREATE TABLE IF NOT EXISTS alerta_congestion (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  paradero_id UUID NOT NULL REFERENCES paradero(id) ON DELETE CASCADE,
  tipo_alerta VARCHAR(50) NOT NULL,
  geom_area GEOGRAPHY(Polygon, 4326) NOT NULL,
  fecha_inicio TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  fecha_fin TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_alerta_congestion_geom ON alerta_congestion USING GIST (geom_area);

-- Ejemplo de consulta PostGIS: Map Matching (radio <= 25 m de la ruta autorizada)
-- SELECT r.codigo_atu, r.nombre_comercial
-- FROM traza_ruta tr
-- JOIN ruta r ON r.id = tr.ruta_id
-- WHERE ST_DWithin(tr.geom, ST_SetSRID(ST_MakePoint(-77.0428, -12.0671), 4326)::geography, 25);
