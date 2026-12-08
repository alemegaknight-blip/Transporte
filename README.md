# Lima Decide · TuRuta Viva — MVP en la Nube

Plataforma web progresiva (PWA) que unifica los dos componentes documentados para atender la crisis del transporte en **Lima Metropolitana y Callao**:

1. **Lima Decide (Comparador Pre-Viaje):** permite a pasajeros y conductores particulares comparar alternativas puerta a puerta (duración, llegada estimada, costo, caminata e incertidumbre con rangos 80 % y trazabilidad de fuentes) sin crear cuenta, aplicando un pipeline explicable de 4 etapas, registro voluntario post-viaje con consentimiento, código seudónimo, idempotencia y retiro de datos, además del panel de evaluación Línea Base vs Modelo Predictivo IA.
2. **TuRuta Viva (Monitor Geoespacial en Tiempo Real):** mapa interactivo sobre OpenStreetMap (Leaflet) con integración WebSocket a Supabase Realtime (PostGIS) y respaldo automático en simulación, incluyendo:
   - **Pasajero:** Map Matching geodésico, ETA dinámico al paradero seleccionado, alertas de cercanía, reporte de aforo en 1 toque (Verde / Amarillo / Rojo) y código QR de paradero.
   - **Cabina de Conductor (Transporte Público):** vista de alto contraste operable a un toque, control de intervalos anti-trencito (headways), asistente de voz manos libres en español (TTS) y demanda en los próximos paraderos.
   - **Conductor Particular / Taxista:** alertas tempranas de paraderos colapsados y doble fila con sugerencia de carriles rápidos y desvíos.

## 🌐 Cómo encender y ver la web en la nube (GitHub Pages)

Este proyecto funciona **100 % en la nube** sin necesidad de servidor local ni instalar Python:

1. Entra al repositorio en GitHub: `https://github.com/alemegaknight-blip/Transporte`
2. Ve a la pestaña **Settings** → menú izquierdo **Pages**.
3. En **Build and deployment → Source**, selecciona **GitHub Actions** (recomendado, usa el flujo incluido `.github/workflows/pages.yml`) o **Deploy from a branch** → rama `main` → carpeta `/ (root)` y haz clic en **Save**.
4. Espera 30–60 segundos y abre tu web pública en:
   **`https://alemegaknight-blip.github.io/Transporte/`**

## 🧪 Ejecutar pruebas automatizadas localmente

```bash
node --test tests/engine.test.mjs
```

## 📁 Estructura del proyecto

- `index.html` — Interfaz web semántica y accesible (PWA)
- `css/styles.css` — Estilos responsivos, cabina de alto contraste y `<dialog>` nativo
- `data/pilot-data.js` — Catálogo de trayectos del piloto (Lima Decide) y corredores GeoJSON de Lima (TuRuta Viva)
- `js/decision-engine.js` — Pipeline de 4 etapas, registro voluntario con idempotencia/retiro y evaluación IA
- `js/telemetry-engine.js` — Map Matching Haversine, ETA dinámico, Headways, TTS español y Supabase Realtime
- `js/app.js` — Controlador de vistas, formularios, accesibilidad y eventos
- `sql/schema_turuta_viva.sql` — DDL completo de las 10 tablas PostgreSQL + PostGIS
- `manifest.webmanifest` y `sw.js` — Soporte instalable PWA
- `tests/engine.test.mjs` — 12 pruebas automatizadas que validan los escenarios del Anexo del Informe 3 y TuRuta Viva
- `.github/workflows/pages.yml` — Despliegue automático a GitHub Pages
