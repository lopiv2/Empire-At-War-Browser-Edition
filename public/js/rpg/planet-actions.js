// RPG Fase 5 — acciones por planeta seleccionado (solo lo implementado).
//
// Puro y testeable: decide qué botones mostrar. Viajar/Aterrizar/Centrar/
// Limpiar existen en galaxy-map.js; comercio/misiones/bases/contacto NO son
// botones en órbita (viven en superficie) y se explican como nota honesta.
export function availablePlanetActions({ detail, dest, travelCheck, traveling = false, pending = null, hasActiveMissions = false }) {
  if (!detail || detail.background) return { actions: [], notes: ['planeta no seleccionable'] };
  const actions = [];
  const notes = [];
  const busy = traveling || !!pending;
  // Viajar: solo si hay chequeo ok (rutas oficiales + combustible + sin bloqueos).
  actions.push({
    id: 'travel',
    label: 'Viajar',
    enabled: !!travelCheck?.ok && !busy && dest >= 0,
    reason: busy ? 'en tránsito' : (travelCheck?.ok ? '' : (travelCheck?.reason || 'sin ruta'))
  });
  // Visitar/aterrizar: cierra el bucle con planet-explore (ya implementado).
  actions.push({
    id: 'land',
    label: 'Visitar / Aterrizar',
    enabled: !busy && !hasActiveMissions && !!detail.selectable,
    reason: busy ? 'en tránsito' : hasActiveMissions ? 'contratos activos: termínalos antes de aterrizar en otro mundo' : ''
  });
  // Centrar cámara: método del visor, siempre disponible en seleccionables.
  actions.push({ id: 'focus', label: 'Centrar', enabled: !!detail.selectable, reason: '' });
  // Limpiar destino.
  actions.push({ id: 'clear', label: 'Limpiar destino', enabled: dest >= 0, reason: '' });
  // Honesto: lo que NO es botón en órbita.
  notes.push('Comercio, misiones, contacto y bases se resuelven en superficie (aterriza). En órbita solo viajas o visitas.');
  return { actions, notes };
}
