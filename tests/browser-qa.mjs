import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE='http://127.0.0.1:4173';
let passed=0;
const failures=[];
const pass=name=>{passed++;console.log(`PASS  ${name}`)};
const fail=(name,error)=>{failures.push(`${name}: ${error.message}`);console.error(`FAIL  ${name}\n      ${error.message}`)};
const assert=(value,message)=>{if(!value)throw new Error(message)};
async function test(name,fn){try{await fn();pass(name)}catch(error){fail(name,error)}}

const browser=await chromium.launch({headless:true});

await test('Portal abre el cotizador sin trabas y sin errores JS',async()=>{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${BASE}/index.html`,{waitUntil:'networkidle'});
  assert(await page.locator('#portalScreen').isVisible(),'portal no visible');
  const portalLogo=page.locator('.portal-brand-logo');
  assert((await portalLogo.getAttribute('src'))==='assets/premedic-logo-oficial.svg','portal no usa el logo vectorial');
  assert(await portalLogo.evaluate(img=>img.complete&&img.naturalWidth>0),'logo vectorial del portal no cargó');
  const start=Date.now();
  await page.locator('#abrirCotizadorBtn').click();
  await page.locator('#cotizadorApp').waitFor({state:'visible'});
  assert(Date.now()-start<1500,`abrir cotizador tardó ${Date.now()-start}ms`);
  assert(errors.length===0,errors.join(' | '));
  await page.close();
});

await test('Directo AMBA edad 35 muestra 5 planes y precio correcto del 200',async()=>{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
  await page.locator('#nombre').fill('Juan Perez');
  await page.locator('#edadTitular').fill('35');
  await page.locator('#cotizarBtn').click();
  await page.locator('#resultadosSection').waitFor({state:'visible'});
  assert(await page.locator('#resultados .plan-card').count()===5,'no hay 5 planes');
  const price=(await page.locator('.plan-card[data-plan="200"] .plan-price').innerText()).replace(/\s/g,'');
  assert(price.includes('$121.735'),`precio 200 inesperado ${price}`);
  await page.close();
});

await test('Interior oculta C-100',async()=>{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
  await page.locator('#nombre').fill('Interior QA');
  await page.locator('#edadTitular').fill('29');
  await page.locator('#zona').selectOption('interior');
  await page.locator('#cotizarBtn').click();
  assert(await page.locator('#resultados .plan-card').count()===4,'Interior no muestra 4 planes');
  assert(await page.locator('.plan-card[data-plan="C-100"]').count()===0,'C-100 aparece en Interior');
  await page.close();
});

await test('Desregulado mantiene aporte visible y PMO aparece primero con valor $0',async()=>{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
  await page.locator('#nombre').fill('PMO QA');
  await page.locator('#edadTitular').fill('29');
  await page.locator('#modalidad').selectOption('desregulado');
  await page.locator('#aporteRecibo').fill('6274.50');
  await page.locator('#cotizarBtn').click();
  assert(await page.locator('#resultados .plan-card[data-plan="PMO"]').count()===0,'PMO apareció debajo de $16.000 por cápita');
  await page.locator('#aporteRecibo').fill('6274.51');
  await page.locator('#cotizarBtn').click();
  const first=page.locator('#resultados .plan-card').first();
  assert(await first.getAttribute('data-plan')==='PMO','PMO no quedó primero');
  assert((await first.locator('.plan-price').innerText()).includes('$ 0'),'PMO no muestra total $0');
  assert((await first.locator('.breakdown-line').innerText()).includes('Valor del plan'),'PMO no muestra Valor del plan');
  assert((await first.locator('.breakdown-line').innerText()).includes('$ 0'),'Valor del plan PMO no muestra $0');
  assert(await page.locator('#sumAporteCalculadoRow').isVisible(),'aporte computable fue ocultado');
  const contributionCopy=await page.locator('#aporteWrap').innerText();
  assert(!contributionCopy.includes('÷')&&!contributionCopy.includes('7,65'),'la explicación técnica del aporte sigue visible');
  const contributionNote=await page.locator('#notasModalidad').innerText();
  assert(!contributionNote.includes('÷')&&!contributionNote.includes('7,65'),'la leyenda técnica del aporte sigue visible en resultados');
  await page.close();
});

await test('Cantidad de hijos ya no queda limitada artificialmente a 10',async()=>{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
  await page.locator('#composicion').selectOption('titular_hijos');
  assert(await page.locator('#cantidadHijos').getAttribute('max')===null,'sigue existiendo max en runtime');
  await page.locator('#cantidadHijos').fill('12');
  assert(await page.locator('#edadesHijos input').count()===12,'no renderizó 12 edades');
  await page.close();
});

await test('Seis integrantes con $103.200 computables muestran PMO por $0 y PDF',async()=>{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  try {
    await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
    await page.locator('#nombre').fill('Familia seis QA');
    await page.locator('#edadTitular').fill('35');
    await page.locator('#modalidad').selectOption('desregulado');
    await page.locator('#composicion').selectOption('pareja_hijos');
    await page.locator('#edadPareja').fill('34');
    await page.locator('#cantidadHijos').fill('4');
    await page.locator('#cantidadHijos').press('Tab');
    const children=page.locator('#edadesHijos input');
    assert(await children.count()===4,'faltan los cuatro hijos');
    for(let i=0;i<4;i++) await children.nth(i).fill(String(i+5));
    assert(await children.count()===4,`cantidad de campos alterada tras edades: ${await children.count()}, cantidad=${await page.locator('#cantidadHijos').inputValue()}`);
    for(const [receipt,available] of [['37647.05',false],['37647.06',true],['40470.59',true]]) {
      await page.locator('#aporteRecibo').fill(receipt);
      await page.locator('#cotizarBtn').click();
      await page.waitForTimeout(100);
      const summary=await page.locator('#sumPmoEligibilityRow').innerText();
      assert(summary.includes('6 integrantes'),`conteo de integrantes incorrecto: ${summary}; cantidad=${await page.locator('#cantidadHijos').inputValue()}; hijos=${await children.count()}`);
      if(!available) assert(summary.includes('15.999,99'),'la cápita visual se redondeó al mínimo aunque no alcanza');
      assert((await page.locator('.plan-card[data-plan="PMO"]').count()===1)===available,`PMO incorrecto con aporte ${receipt}`);
    }
    const card=page.locator('.plan-card[data-plan="PMO"]');
    assert((await card.locator('.plan-price').innerText()).includes('$ 0'),'PMO debe mostrar $0');
    await page.locator('#zona').evaluate(el=>el.dispatchEvent(new Event('input',{bubbles:true})));
    assert(await card.count()===1,'un evento sin cambio de datos borró PMO');
    await card.locator('.elegir-plan').click();
    await page.locator('#verCotizacionBtn').click();
    assert(/PLAN\s+PMO/i.test(await page.locator('#previewContent').innerText()),'la vista previa PMO no se generó');
  } finally { await page.close(); }
});

await test('Cambiar edad invalida plan seleccionado',async()=>{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
  await page.locator('#nombre').fill('Seleccion QA');
  await page.locator('#edadTitular').fill('35');
  await page.locator('#cotizarBtn').click();
  await page.locator('.plan-card[data-plan="200"] .elegir-plan').click();
  const selectedCard=page.locator('.plan-card[data-plan="200"]');
  assert(await selectedCard.evaluate(card=>card.classList.contains('selected')),'la tarjeta elegida no quedó seleccionada');
  assert((await selectedCard.locator('.elegir-plan').innerText()).includes('elegido'),'el botón no confirma el plan elegido');
  assert(await page.locator('.plan-card.selected').count()===1,'hay más de un plan marcado como elegido');
  assert(await page.locator('#seleccionSection').isVisible(),'selección no visible');
  await page.locator('#edadTitular').fill('36');
  assert(!(await page.locator('#seleccionSection').isVisible()),'selección vieja quedó visible');
  await page.close();
});

await test('Preview formal genera portada, resumen y beneficios, sin hoja de cierre',async()=>{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
  await page.locator('#nombre').fill('Preview QA');
  await page.locator('#edadTitular').fill('35');
  await page.locator('#cotizarBtn').click();
  await page.locator('.plan-card[data-plan="300"] .elegir-plan').click();
  await page.locator('#verCotizacionBtn').click();
  assert(await page.locator('#previewDialog').isVisible(),'dialog no visible');
  assert(await page.locator('#previewContent .quote-page').count()===3,'preview no tiene 3 páginas');
  assert(await page.locator('#previewContent .premedic-pdf-cover').count()===1,'falta portada');
  assert(await page.locator('#previewContent .premedic-pdf-summary').count()===1,'falta resumen');
  assert(await page.locator('#previewContent .premedic-pdf-benefits').count()===1,'falta beneficios');
  const logos=page.locator('#previewContent img[src="assets/premedic-logo-oficial.svg"]');
  assert(await logos.count()===3,'las tres páginas comerciales no usan el logo vectorial');
  assert(await logos.evaluateAll(images=>images.every(img=>img.complete&&img.naturalWidth>0)),'algún logo vectorial del PDF no cargó');
  assert(await page.locator('#previewContent .quote-closing-page').count()===0,'aparece hoja de cierre');
  await page.close();
});

await test('Descarga PDF directa con nombre correcto y archivo no vacío',async()=>{
  const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
  await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
  await page.locator('#nombre').fill('Juan Perez');
  await page.locator('#edadTitular').fill('35');
  await page.locator('#cotizarBtn').click();
  await page.locator('.plan-card[data-plan="200"] .elegir-plan').click();
  const downloadPromise=page.waitForEvent('download',{timeout:60000});
  await page.locator('#guardarPdfBtn').click();
  const download=await downloadPromise;
  assert(download.suggestedFilename()==='Cotizacion Premedic (Juan Perez).pdf',`nombre ${download.suggestedFilename()}`);
  const path=await download.path();
  assert(path && fs.statSync(path).size>20000,`PDF demasiado pequeño ${path?fs.statSync(path).size:0}`);
  await page.close();
});

await test('Mobile 390px no tiene overflow horizontal',async()=>{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.goto(`${BASE}/index.html`,{waitUntil:'networkidle'});
  let dims=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}));
  assert(dims.scroll<=dims.client+2,`portal overflow ${JSON.stringify(dims)}`);
  await page.locator('#abrirCotizadorBtn').click();
  dims=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}));
  assert(dims.scroll<=dims.client+2,`cotizador overflow ${JSON.stringify(dims)}`);
  await page.close();
});

await test('Desregulado usa enero y Directo conserva diciembre al cambiar de zona',async()=>{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
  await page.locator('#nombre').fill('QA Enero');
  await page.locator('#edadTitular').fill('35');
  await page.locator('#modalidad').selectOption('desregulado');
  await page.locator('#aporteRecibo').fill('0');
  assert((await page.locator('#vigenciaBadge').innerText()).includes('Enero 2027'),'badge no muestra enero');
  await page.locator('#cotizarBtn').click();
  const card=page.locator('.plan-card[data-plan="200"]');
  assert((await card.innerText()).includes('112.701'),'Plan 200 no muestra precio de enero');
  await card.locator('.elegir-plan').click();
  await page.locator('#verCotizacionBtn').click();
  assert((await page.locator('#previewContent').innerText()).includes('tarifario Enero 2027'),'propuesta no muestra enero');
  await page.locator('#cerrarPreviewBtn').click();
  await page.locator('#zona').selectOption('interior');
  assert((await page.locator('#vigenciaBadge').innerText()).includes('Enero 2027'),'Interior no muestra enero');
  await page.locator('#cotizarBtn').click();
  assert((await page.locator('.plan-card[data-plan="200"]').innerText()).includes('112.701'),'Interior perdió precio de enero');
  await page.locator('#zona').selectOption('amba');
  await page.locator('#modalidad').selectOption('directo');
  assert((await page.locator('#vigenciaBadge').innerText()).includes('Diciembre 2026'),'Directo no muestra diciembre');
  await page.close();
});

await test('Aporte familiar del recibo se convierte por 7,65 / 3 y coincide con la propuesta',async()=>{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
  await page.locator('#nombre').fill('Prueba aporte familiar');
  await page.locator('#modalidad').selectOption('desregulado');
  assert(await page.getByLabel('Aporte de obra social del recibo',{exact:true}).isVisible(),'falta etiqueta del importe del recibo');
  await page.locator('#aporteRecibo').fill('84619.61');
  await page.locator('#edadTitular').fill('36');
  await page.locator('#composicion').selectOption('pareja_hijos');
  await page.locator('#edadPareja').fill('36');
  await page.locator('#cantidadHijos').fill('2');
  await page.locator('#cantidadHijos').press('Tab');
  await page.locator('#edadesHijos input').nth(0).fill('10');
  await page.locator('#edadesHijos input').nth(1).fill('14');
  const ages=await page.locator('#edadesHijos input').evaluateAll(inputs=>inputs.map(input=>input.value));
  assert(JSON.stringify(ages)===JSON.stringify(['10','14']),`edades incompletas ${JSON.stringify(ages)}`);
  await page.locator('#cotizarBtn').click();
  assert(await page.locator('.plan-card[data-plan="300"]').count()===1,`cotización rechazada: ${await page.locator('#mensaje').innerText()}`);
  const card=page.locator('.plan-card[data-plan="300"]');
  const text=await card.innerText();
  assert(text.includes('441.314'),'base familiar incorrecta');
  assert(text.includes('215.780,01'),'aporte computable incorrecto');
  assert(text.includes('225.533,99'),'neto familiar incorrecto');
  assert(!text.includes('197.163,69'),'persiste el factor anterior de 2,33');
  assert(!text.includes('337.073,39'),'se descontó el importe del recibo sin convertirlo');
  assert((await page.locator('#sumAporteRecibo').innerText()).includes('84.619,61'),'resumen no conserva el importe ingresado');
  assert((await page.locator('#sumAporteCalculado').innerText()).includes('215.780,01'),'resumen no diferencia el aporte calculado');
  await card.locator('.elegir-plan').click();
  await page.locator('#verCotizacionBtn').click();
  const preview=await page.locator('#previewContent').innerText();
  assert(preview.includes('- $ 215.780,01'),'propuesta no descuenta el aporte exacto');
  assert(preview.includes('$ 225.533,99'),'propuesta no coincide con pantalla');
  await page.close();
});

await test('Cambiar beneficio después de calcular actualiza importe y desglose sin elegir plan',async()=>{
  const page=await browser.newPage();
  await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
  await page.locator('#nombre').fill('QA beneficio');
  await page.locator('#edadTitular').fill('35');
  await page.locator('#cotizarBtn').click();
  await page.locator('#promocionPremedic').selectOption('tc15');
  const card=page.locator('.plan-card[data-plan="200"]');
  assert((await card.locator('.plan-price').innerText()).includes('103.474,75'),'neto TC15 incorrecto');
  assert((await card.locator('.promo-breakdown-line').innerText()).includes('18.260,25'),'falta detalle del beneficio recalculado');
  await page.locator('#promocionPremedic').selectOption('ninguna');
  assert(await card.locator('.promo-breakdown-line').count()===0,'quedó un descuento residual');
  await page.close();
});

await test('Limpiar elimina promoción y categoría de monotributo de la cotización anterior',async()=>{
  const page=await browser.newPage();
  await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
  await page.locator('#nombre').fill('Cliente anterior');
  await page.locator('#edadTitular').fill('35');
  await page.locator('#promocionPremedic').selectOption('monotributo');
  await page.locator('#categoriaMonotributo').selectOption('K');
  await page.locator('#cotizarBtn').click();
  await page.locator('#limpiarBtn').click();
  assert(await page.locator('#promocionPremedic').evaluate(el=>el.value)==='ninguna','Limpiar conservó el beneficio');
  assert(await page.locator('#categoriaMonotributo').evaluate(el=>el.value)==='A','Limpiar conservó la categoría');
  await page.locator('#nombre').fill('Cliente nuevo');
  await page.locator('#edadTitular').fill('35');
  await page.locator('#cotizarBtn').click();
  assert((await page.locator('.plan-card[data-plan="200"] .plan-price').innerText()).includes('121.735'),'el cliente nuevo heredó el descuento');
  await page.close();
});

await test('Recalcular libera el filtro del plan anteriormente elegido',async()=>{
  const page=await browser.newPage();
  await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
  await page.locator('#nombre').fill('QA filtros');
  await page.locator('#edadTitular').fill('35');
  await page.locator('#cotizarBtn').click();
  await page.locator('.plan-card[data-plan="C-100"] .elegir-plan').click();
  assert(await page.locator('#promocionPremedic option[value="tc15"]').count()===0,'C-100 permite un beneficio incompatible');
  await page.locator('#cotizarBtn').click();
  assert(await page.locator('#promocionPremedic option[value="tc15"]').count()===1,'quedó el filtro del C-100 anterior');
  await page.close();
});

await test('Promociones noviembre muestran condiciones, códigos y requisitos de afinidad',async()=>{
  const page=await browser.newPage();
  await page.clock.install({time:new Date('2026-11-04T12:00:00-03:00')});
  await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
  await page.locator('#promocionPremedic').selectOption('promo40');
  assert((await page.locator('#promoCondicionesPremedic').innerText()).includes('3 meses'),'falta duración del 40%');
  assert((await page.locator('#promoCondicionesPremedic').innerText()).includes('tarjeta de crédito'),'falta condición de pago Directo');
  assert(!await page.locator('#ordenCompraPremedic').isVisible(),'regalo Desregulado aparece en Directo');
  await page.locator('#zona').selectOption('interior');
  assert(await page.locator('#promocionPremedic option[value="monotributo"]').count()===1,'monotributo falta en Directo Interior');
  await page.locator('#modalidad').selectOption('desregulado');
  await page.locator('#zona').selectOption('misiones');
  await page.locator('#promocionPremedic').selectOption('interior25');
  const label=await page.locator('#promocionPremedic option:checked').innerText();
  assert(label.includes('MIS25')&&label.includes('31/01/2027'),'faltan código o vencimiento');
  assert((await page.locator('#ordenCompraPremedic').innerText()).includes('$19.000'),'falta orden de compra');
  await page.locator('#afinidadPremedic summary').click();
  const conditions=await page.locator('#afinidadPremedic').innerText();
  assert(conditions.includes('$1.400.000')&&conditions.includes('4 cápitas'),'faltan condiciones de afinidad');
  assert(conditions.includes('03/11/2026'),'falta referencia al listado comercial vigente');
  await page.clock.setFixedTime(new Date('2027-02-01T12:00:00-03:00'));
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  assert(await page.locator('#promocionPremedic').inputValue()==='ninguna','beneficio vencido sigue seleccionado');
  assert(!await page.locator('#ordenCompraPremedic').isVisible(),'regalo sigue disponible después del cierre');
  await page.close();
});

await test('Las acciones de diciembre respetan modalidad, vigencia y cuota',async()=>{
  const page=await browser.newPage();
  await page.clock.install({time:new Date('2026-12-30T12:00:00-03:00')});
  await page.goto(`${BASE}/index.html#cotizador`,{waitUntil:'networkidle'});
  const benefit=page.locator('#promocionPremedic');
  const order=page.locator('#ordenCompraDiciembrePremedic');
  const raffle=page.locator('#sorteosDiciembrePremedic');
  assert(!await order.isVisible(),'orden visible en Directo');
  assert(await raffle.isVisible(),'faltan sorteos en Directo');
  const raffleText=await raffle.innerText();
  assert(raffleText.includes('$300.000')&&raffleText.includes('22/12/2026')&&raffleText.includes('04/01/2027'),'faltan monto o fechas de los sorteos');

  await page.locator('#modalidad').selectOption('desregulado');
  assert(await order.isVisible(),'falta orden en Desregulado');
  assert((await order.innerText()).includes('$50.000'),'falta importe de la orden');
  assert(!await page.locator('#ordenCompraPremedic').isVisible(),'las órdenes aparecen juntas');
  assert(await raffle.isVisible(),'faltan sorteos en Desregulado');

  await page.locator('#nombre').fill('QA Celebra');
  await page.locator('#edadTitular').fill('35');
  await page.locator('#aporteRecibo').fill('0');
  await benefit.selectOption('celebra25');
  await page.locator('#cotizarBtn').click();
  const plan=page.locator('.plan-card[data-plan="300"]');
  assert((await plan.innerText()).includes('132.906'),'cuota Plan 300 incorrecta con Celebra25');
  await plan.locator('.elegir-plan').click();
  await page.locator('#verCotizacionBtn').click();
  assert((await page.locator('#previewContent').innerText()).includes('Celebra25'),'el PDF no identifica el código');
  await page.locator('#cerrarPreviewBtn').click();

  await page.clock.setFixedTime(new Date('2026-12-31T00:00:00-03:00'));
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  assert(!await order.isVisible(),'la orden sigue disponible el 31/12');
  assert(!await page.locator('#ordenCompraPremedic').isVisible(),'se muestra la orden anterior el 31/12');
  assert(await raffle.isVisible(),'los sorteos deben incluir las altas del 31/12');
  assert(await benefit.inputValue()==='ninguna','Celebra25 sigue seleccionado después del cierre');

  await page.clock.setFixedTime(new Date('2027-01-01T00:00:00-03:00'));
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  assert(!await raffle.isVisible(),'se anuncia participación de altas de enero');
  assert(await page.locator('#ordenCompraPremedic').isVisible(),'falta el beneficio previo de enero');
  await page.close();
});

await browser.close();
console.log(`\nResultado navegador: ${passed} PASS, ${failures.length} FAIL`);
if(failures.length){console.error('\nFallos:');failures.forEach(f=>console.error(`- ${f}`));process.exit(1)}
