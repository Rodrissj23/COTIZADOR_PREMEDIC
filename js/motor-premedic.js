window.PremedicMotor = (() => {
  const data = window.PREMEDIC_DATA;
  const PMO_MINIMO_POR_PERSONA = 16000;

  function vigenciaPara(state) {
    const zone = window.PremedicPromos?.pricingZone(state.zona) || (state.zona === 'amba' ? 'amba' : 'interior');
    return data.vigencias?.[state.modalidad]?.[zone] || data.vigencia;
  }

  function money(value) {
    return '$ ' + Number(value).toLocaleString('es-AR', { maximumFractionDigits: 2, minimumFractionDigits: Number(value) % 1 === 0 ? 0 : 2 });
  }

  function tramoIndex(edad) {
    if (edad <= 29) return 0;
    if (edad <= 39) return 1;
    if (edad <= 49) return 2;
    return 3;
  }

  function aporteComputable(aporte) {
    // Se ingresa el ítem de obra social del recibo; el original indica multiplicar por 2,33.
    return Math.round(Number(aporte || 0) * 233) / 100;
  }

  function cantidadPersonas(state) {
    const hijos = Array.isArray(state.hijos) ? state.hijos.length : 0;
    if (state.composicion === 'individual') return 1;
    if (state.composicion === 'pareja') return 2;
    if (state.composicion === 'titular_hijos') return 1 + hijos;
    if (state.composicion === 'pareja_hijos') return 2 + hijos;
    return 1;
  }

  function validate(state) {
    if (window.PremedicControlError) return { ok: false, error: window.PremedicControlError };
    if (window.PremedicControl && (!window.PremedicControl.modes.includes(state.modalidad) || !window.PremedicControl.zones.includes(state.zona))) return { ok: false, error: "Zona o modalidad no habilitada en Control." };
    if (!state.nombre?.trim()) {
      return { ok: false, error: 'Completá el nombre del cliente.' };
    }
    if (!state.edadTitular || state.edadTitular < 1 || state.edadTitular > data.edadMaxima) {
      return { ok: false, error: 'Ingresá una edad válida para el titular. Premedic se comercializa hasta los 59 años.' };
    }
    if (['pareja', 'pareja_hijos'].includes(state.composicion)) {
      if (!state.edadPareja || state.edadPareja < 1 || state.edadPareja > data.edadMaxima) {
        return { ok: false, error: 'Ingresá una edad válida para la pareja. Si tiene 60 años o más, queda fuera del rango comercial.' };
      }
    }
    if (['titular_hijos', 'pareja_hijos'].includes(state.composicion)) {
      if (!Array.isArray(state.hijos) || state.hijos.length === 0) {
        return { ok: false, error: 'Indicá la cantidad de hijos y completá sus edades.' };
      }
      for (const edad of state.hijos) {
        if (edad === null || edad === '' || Number.isNaN(Number(edad))) {
          return { ok: false, error: 'Completá la edad de todos los hijos.' };
        }
        if (Number(edad) < 0 || Number(edad) >= 25) {
          return { ok: false, error: 'Las edades de hijos contempladas por esta lista deben ser menores de 25 años.' };
        }
      }
    }
    if (state.modalidad === 'desregulado' && (state.aporteRecibo === null || state.aporteRecibo === '' || !Number.isFinite(Number(state.aporteRecibo)) || Number(state.aporteRecibo) < 0)) {
      return { ok: false, error: 'Ingresá un aporte del recibo válido para calcular Desregulado.' };
    }
    return { ok: true };
  }

  function buildCaseLabel(state) {
    const map = {
      individual: 'Individual',
      titular_hijos: 'Titular + hijo/s',
      pareja: 'Titular + pareja',
      pareja_hijos: 'Titular + pareja + hijo/s'
    };
    return map[state.composicion] || state.composicion;
  }

  function getPromotionResult(bruto, state, planName) {
    const promos = window.PremedicPromos;
    if (!promos) {
      return {
        promo: { id: 'ninguna', label: 'Sin promoción', tipo: 'none', valor: 0 },
        descuento: 0,
        subtotal: bruto,
        aporteMonotributo: 0
      };
    }
    return promos.aplicarPromocion(bruto, {
      modalidad: state.modalidad,
      zona: state.zona,
      plan: planName,
      edad: ['pareja', 'pareja_hijos'].includes(state.composicion) ? Math.max(state.edadTitular, state.edadPareja) : state.edadTitular,
      fecha: state.fechaCotizacion
    });
  }

  function calculatePlan(planName, plan, state, refAge) {
    const band = tramoIndex(refAge);
    let base = 0;
    let baseLabel = '';
    let extras = [];
    const hijos = state.hijos || [];

    if (state.composicion === 'individual') {
      base = plan.individual[band];
      baseLabel = 'Individual';
    }
    if (state.composicion === 'pareja') {
      base = plan.matrimonio[band];
      baseLabel = 'Titular + pareja';
    }
    if (state.composicion === 'titular_hijos') {
      base = plan.individual[band];
      baseLabel = 'Titular';
      extras = hijos.slice();
    }
    if (state.composicion === 'pareja_hijos') {
      const covered = Math.min(hijos.length, 3);
      if (covered === 1) base = plan.matrimonio1[band];
      if (covered === 2) base = plan.matrimonio2[band];
      if (covered >= 3) base = plan.matrimonio3[band];
      baseLabel = `Titular + pareja + ${covered} hijo${covered > 1 ? 's' : ''}`;
      extras = hijos.slice(3);
    }

    const extraItems = extras.map(edad => ({
      edad,
      tipo: edad < 1 ? 'Menor de 1 año' : 'Menor de 25 años',
      valor: edad < 1 ? plan.adicionalMenor1 : plan.adicionalMenor25
    }));
    const totalAdicionales = extraItems.reduce((sum, item) => sum + item.valor, 0);
    const bruto = base + totalAdicionales;

    // Las promociones comerciales son excluyentes entre sí. Primero se aplica
    // la única promoción seleccionada y luego, en Desregulado, se descuenta
    // el aporte computable obtenido del recibo (que no es una promoción comercial).
    const promoResult = getPromotionResult(bruto, state, planName);
    const subtotalPromocionado = promoResult.subtotal;
    const aporteComp = state.modalidad === 'desregulado' ? aporteComputable(state.aporteRecibo) : 0;
    const neto = Math.max(0, subtotalPromocionado - aporteComp);

    return {
      band,
      base,
      baseLabel,
      extras: extraItems,
      totalAdicionales,
      bruto,
      promocion: promoResult.promo,
      descuentoPromocion: promoResult.descuento,
      aporteMonotributo: promoResult.aporteMonotributo,
      subtotalPromocionado,
      aporteComputable: aporteComp,
      neto,
      cubiertoPorAporte: state.modalidad === 'desregulado' && aporteComp >= subtotalPromocionado
    };
  }

  function quote(state) {
    const validation = validate(state);
    if (!validation.ok) return validation;

    const refAge = ['pareja', 'pareja_hijos'].includes(state.composicion)
      ? Math.max(state.edadTitular, state.edadPareja)
      : state.edadTitular;

    const band = tramoIndex(refAge);
    const pricingZone = window.PremedicPromos?.pricingZone(state.zona) || (state.zona === 'amba' ? 'amba' : 'interior');
    const zonePlans = data.tarifas[state.modalidad]?.[pricingZone] || {};
    const canonicalPlanOrder = ['C-100', '200', '300', '400', '500'];
    const plans = Object.keys(zonePlans)
      .sort((a, b) => canonicalPlanOrder.indexOf(a) - canonicalPlanOrder.indexOf(b))
      .map(name => ({
        plan: name,
        ...calculatePlan(name, zonePlans[name], state, refAge)
      }));

    const aporteTotal = state.modalidad === 'desregulado' ? aporteComputable(state.aporteRecibo) : 0;
    const personas = cantidadPersonas(state);
    const aportePorPersona = personas > 0 ? aporteTotal / personas : 0;
    // Comparar el aporte total ya redondeado a centavos contra el mínimo
    // del grupo evita errores de precisión al dividir por muchos integrantes.
    const pmoDisponible = state.modalidad === 'desregulado' &&
      Math.round(aporteTotal * 100) >= PMO_MINIMO_POR_PERSONA * personas * 100;

    if (pmoDisponible) {
      plans.push({
        plan: 'PMO',
        band,
        base: 0,
        baseLabel: 'PMO · cubierto íntegramente con aportes',
        extras: [],
        totalAdicionales: 0,
        bruto: 0,
        promocion: { id: 'ninguna', label: 'Sin promoción', tipo: 'none', valor: 0 },
        descuentoPromocion: 0,
        aporteMonotributo: 0,
        subtotalPromocionado: 0,
        aporteComputable: 0,
        neto: 0,
        cubiertoPorAporte: true,
        esPMO: true,
        aportePorPersona
      });
    }

    return {
      ok: true,
      vigencia: vigenciaPara(state),
      refAge,
      band,
      bandLabel: data.tramos[band],
      compositionLabel: buildCaseLabel(state),
      plans,
      promocion: window.PremedicPromos?.getPromo() || null,
      categoriaMonotributo: window.PremedicPromos?.state.categoriaMonotributo || null,
      aporteMonotributo: window.PremedicPromos?.aporteMonotributo() || 0,
      aporteRecibo: state.modalidad === 'desregulado' ? Number(state.aporteRecibo) : 0,
      aporteComputable: aporteTotal,
      cantidadPersonas: personas,
      aportePorPersona,
      pmoDisponible
    };
  }

  return { data, vigenciaPara, money, quote, buildCaseLabel, aporteComputable };
})();
