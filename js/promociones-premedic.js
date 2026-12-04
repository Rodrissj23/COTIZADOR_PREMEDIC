(() => {
  // Condiciones Monotributo Nov 26: importe que Premedic recibe y descuenta
  // desde noviembre de 2026, no el aporte bruto de obra social.
  const MONOTRIBUTO_APORTES = Object.freeze({
    A: 23125,
    B: 23125,
    C: 23125,
    D: 27482,
    E: 33515,
    F: 38542,
    G: 41588,
    H: 49937,
    I: 61667,
    J: 69208,
    K: 79094
  });

  const LEGACY_PROMOS = [
    { id: 'ninguna', label: 'Sin beneficio', modalidades: ['directo', 'desregulado'], zonas: ['amba', 'interior', 'cordoba', 'mendoza', 'misiones', 'tucuman'], planes: ['C-100', '200', '300', '400', '500'], tipo: 'none', valor: 0 },
    { id: 'monotributo', label: 'Monotributo · descuento por categoría', modalidades: ['directo'], zonas: ['amba', 'interior', 'cordoba', 'mendoza', 'misiones', 'tucuman'], planes: ['200', '300', '400', '500'], tipo: 'monotributo', valor: 0 },
    { id: 'tc15', codigo: 'TC15', label: 'TC15 · débito automático en TC · 15% permanente', modalidades: ['directo', 'desregulado'], zonas: ['amba', 'interior', 'cordoba', 'mendoza', 'misiones', 'tucuman'], planes: ['200', '300', '400', '500'], tipo: 'porcentaje', valor: 15, permanente: true, vigenteHasta: '2027-01-31' },
    { id: 'cbu15', codigo: 'CBU15', label: 'CBU15 · débito en CBU · 15% permanente', modalidades: ['directo', 'desregulado'], zonas: ['amba', 'interior', 'cordoba', 'mendoza', 'misiones', 'tucuman'], planes: ['200', '300', '400', '500'], tipo: 'porcentaje', valor: 15, permanente: true, vigenteHasta: '2027-01-31' },
    { id: 'efectivo10', codigo: 'EDT10', label: 'EDT10 · efectivo / débito / transferencia · 10% permanente', modalidades: ['directo', 'desregulado'], zonas: ['amba', 'interior', 'cordoba', 'mendoza', 'misiones', 'tucuman'], planes: ['200', '300', '400', '500'], tipo: 'porcentaje', valor: 10, permanente: true, vigenteHasta: '2027-01-31' },
    { id: 'promo40', codigosPorModalidad: { directo: 'PRE40' }, label: '40% por 3 meses · AMBA / Córdoba', descripcion: 'Duración: 3 meses. En Directo requiere débito en tarjeta de crédito; en Desregulado admite todos los medios de pago.', modalidades: ['directo', 'desregulado'], zonas: ['amba', 'cordoba'], planes: ['200', '300', '400', '500'], tipo: 'porcentaje', valor: 40, duracionMeses: 3, vigenteHasta: '2027-01-31' },
    { id: 'flash25', codigo: 'FLASH25', label: '🔥 FLASH25 — 25% permanente · AMBA y Córdoba', modalidades: ['directo', 'desregulado'], zonas: ['amba', 'cordoba'], planes: ['300', '400', '500'], tipo: 'porcentaje', valor: 25, permanente: true, vigenteDesde: '2026-10-14', vigenteHasta: '2026-11-24', vigenteHastaHora: '12:00', vigenteHastaPorModalidad: { directo: '2026-11-24', desregulado: '2026-11-24' } },
    { id: 'celebra25', codigo: 'Celebra25', label: 'Celebra25 · 25% permanente', descripcion: 'Ventas Directas y Desreguladas de los planes 300, 400 y 500. Usá el código Celebra25 al presentar la venta.', modalidades: ['directo', 'desregulado'], zonas: ['amba', 'interior', 'cordoba', 'mendoza', 'misiones', 'tucuman'], planes: ['300', '400', '500'], tipo: 'porcentaje', valor: 25, permanente: true, vigenteDesde: '2026-12-01', vigenteHasta: '2026-12-30' },
    { id: 'interior25', codigosPorZona: { mendoza: 'MZA25', misiones: 'MIS25', tucuman: 'TUC25' }, label: '25% permanente · Interior Nuevo', descripcion: 'Mendoza, Misiones y Tucumán. Cualquier medio de pago.', modalidades: ['directo', 'desregulado'], zonas: ['mendoza', 'misiones', 'tucuman'], planes: ['C-100', '200', '300', '400', '500'], tipo: 'porcentaje', valor: 25, permanente: true, vigenteHasta: '2027-01-31' }
  ];
  const PROMOS = Object.freeze(window.PremedicControl
    ? [...LEGACY_PROMOS.filter(p => ['ninguna', 'monotributo'].includes(p.id)), ...window.PremedicControl.promotions]
    : LEGACY_PROMOS);

  const state = {
    promoId: 'ninguna',
    categoriaMonotributo: 'A'
  };

  function getPromo(id = state.promoId) {
    return PROMOS.find(p => p.id === id) || PROMOS[0];
  }

  function aporteMonotributo(categoria = state.categoriaMonotributo) {
    return MONOTRIBUTO_APORTES[categoria] || 0;
  }

  function pricingZone(zone) {
    return zone === 'amba' ? 'amba' : 'interior';
  }

  function businessDate(date = new Date()) {
    if (typeof date === 'string') return date.slice(0, 10);
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Argentina/Buenos_Aires',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(date);
    const value = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${value.year}-${value.month}-${value.day}`;
  }

  function promoVigente(promo, fecha, modalidad) {
    const hasta = promo.vigenteHastaPorModalidad?.[modalidad] || promo.vigenteHasta;
    if (!promo.vigenteDesde && !hasta) return true;
    const current = businessDate(fecha);
    // Las fechas sin hora representan el inicio del día comercial de Argentina.
    const instante = typeof fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fecha)
      ? new Date(`${fecha}T00:00:00-03:00`)
      : new Date(fecha ?? Date.now());
    const dentroDelHorario = !hasta || !promo.vigenteHastaHora
      || instante.getTime() < Date.parse(`${hasta}T${promo.vigenteHastaHora}:00-03:00`);
    return dentroDelHorario && (!promo.vigenteDesde || current >= promo.vigenteDesde)
      && (!hasta || current <= hasta);
  }

  function promoPorModalidad(promo, modalidad, zona) {
    const hasta = promo.vigenteHastaPorModalidad?.[modalidad] || promo.vigenteHasta;
    const codigo = promo.codigosPorZona?.[zona] || promo.codigosPorModalidad?.[modalidad] || promo.codigo;
    let label = promo.label;
    if (promo.codigosPorZona && codigo) label = `${codigo} · ${label}`;
    if (promo.id === 'promo40' && modalidad === 'directo') label = `PRE40 · ${label} · débito en TC`;
    if (hasta) label += ` · Altas hasta el ${hasta.split('-').reverse().join('/')}${promo.vigenteHastaHora ? ` a las ${promo.vigenteHastaHora} hs (Argentina)` : ''}`;
    return { ...promo, codigo, label };
  }

  function promoAplica({ promo = getPromo(), modalidad, zona, plan, fecha, edad }) {
    return promo.modalidades.includes(modalidad)
      && promo.zonas.includes(zona)
      && promo.planes.includes(plan)
      && promoVigente(promo, fecha, modalidad)
      && (promo.edadDesde == null || (Number.isFinite(edad) && edad >= promo.edadDesde))
      && (promo.edadHasta == null || (Number.isFinite(edad) && edad <= promo.edadHasta));
  }

  function aplicarPromocion(bruto, { modalidad, zona, plan, fecha, edad }) {
    const promo = promoPorModalidad(getPromo(), modalidad, zona);
    if (!promoAplica({ promo, modalidad, zona, plan, fecha, edad })) {
      return { promo: PROMOS[0], descuento: 0, subtotal: bruto, aporteMonotributo: 0 };
    }

    if (promo.tipo === 'porcentaje') {
      const descuento = bruto * (promo.valor / 100);
      return { promo, descuento, subtotal: Math.max(0, bruto - descuento), aporteMonotributo: 0 };
    }

    if (promo.tipo === 'monto') {
      const descuento = Math.min(bruto, promo.valor);
      return { promo, descuento, subtotal: bruto - descuento, aporteMonotributo: 0 };
    }

    if (promo.tipo === 'monotributo') {
      const aporte = aporteMonotributo();
      return { promo, descuento: aporte, subtotal: Math.max(0, bruto - aporte), aporteMonotributo: aporte };
    }

    return { promo, descuento: 0, subtotal: bruto, aporteMonotributo: 0 };
  }

  function promosDisponibles(modalidad, zona, plan = null, fecha = undefined, edad = undefined) {
    return PROMOS.filter(p => p.modalidades.includes(modalidad)
      && p.zonas.includes(zona)
      && (!plan || p.planes.includes(plan))
      && promoVigente(p, fecha, modalidad)
      && (p.edadDesde == null || (Number.isFinite(edad) && edad >= p.edadDesde))
      && (p.edadHasta == null || (Number.isFinite(edad) && edad <= p.edadHasta)))
      .map(p => promoPorModalidad(p, modalidad, zona));
  }

  window.PremedicPromos = {
    MONOTRIBUTO_APORTES,
    PROMOS,
    state,
    getPromo,
    aporteMonotributo,
    pricingZone,
    businessDate,
    promoVigente,
    promoAplica,
    aplicarPromocion,
    promosDisponibles
  };
})();

