import fs from 'node:fs';
import vm from 'node:vm';

let passCount = 0;
const failures = [];
const pass = name => { passCount++; console.log(`PASS  ${name}`); };
const fail = (name, error) => { failures.push(`${name}: ${error.message}`); console.error(`FAIL  ${name}\n      ${error.message}`); };
const assert = (value, message) => { if (!value) throw new Error(message); };
const eq = (actual, expected, message='') => assert(Object.is(actual, expected), `${message} esperado=${expected} actual=${actual}`.trim());
const near = (actual, expected, tolerance=0.01, message='') => assert(Math.abs(actual-expected) <= tolerance, `${message} esperado≈${expected} actual=${actual}`.trim());
async function test(name, fn) { try { await fn(); pass(name); } catch (error) { fail(name, error); } }

const jsFiles = ['js/precios-premedic.js','js/motor-premedic.js','js/cotizacion.js','js/pmo-quote.js','js/app.js','js/portal.js'];
for (const file of jsFiles) {
  await test(`Sintaxis JavaScript ${file}`, async () => {
    new Function(fs.readFileSync(file, 'utf8'));
  });
}

const context = { window: {}, console, Intl, Date, Math, Number, String, Object, Array, Boolean, JSON, Set, Map };
vm.createContext(context);
vm.runInContext(fs.readFileSync('js/precios-premedic.js','utf8'), context, { filename:'precios-premedic.js' });
vm.runInContext(fs.readFileSync('js/motor-premedic.js','utf8'), context, { filename:'motor-premedic.js' });
vm.runInContext(fs.readFileSync('js/cotizacion.js','utf8'), context, { filename:'cotizacion.js' });
vm.runInContext(fs.readFileSync('js/pmo-quote.js','utf8'), context, { filename:'pmo-quote.js' });
const { PREMEDIC_DATA:data, PremedicMotor:motor, PremedicQuote:formal } = context.window;

const state = overrides => ({
  nombre:'Cliente Prueba', dni:'', zona:'amba', modalidad:'directo', composicion:'individual',
  aporteRecibo:'', edadTitular:29, edadPareja:null, hijos:[], asesorNombre:'', asesorTelefono:'', asesorMail:'',
  ...overrides
});

await test('Vigencia Diciembre 2026 y cuatro tramos oficiales configurados', async()=>{
  eq(data.vigencia,'Diciembre 2026');
  eq(data.edadMaxima,59);
  eq(data.tramos.length,4);
  eq(data.tramos[0],'1 a 29 años');
  eq(data.tramos[3],'50 a 59 años');
});

await test('Hay cinco planes tarifados y C-100 solo AMBA', async()=>{
  const directAmba=Object.keys(data.tarifas.directo.amba);
  assert(JSON.stringify(directAmba.sort())===JSON.stringify(['200','300','400','500','C-100'].sort()),`planes ${directAmba}`);
  assert(!('C-100' in data.tarifas.directo.interior),'C-100 aparece en Directo Interior');
  assert(!('C-100' in data.tarifas.desregulado.interior),'C-100 aparece en Desregulado Interior');
});

await test('Directo conserva la misma tabla AMBA/Interior de diciembre', async()=>{
  for (const mode of ['directo']) for (const plan of ['200','300','400','500']) {
    assert(JSON.stringify(data.tarifas[mode].amba[plan])===JSON.stringify(data.tarifas[mode].interior[plan]),`${mode} ${plan} difiere`);
  }
});

await test('Tramos cambian exactamente en 30, 40 y 50', async()=>{
  for (const [age,band] of [[29,0],[30,1],[39,1],[40,2],[49,2],[50,3],[59,3]]) {
    const r=motor.quote(state({edadTitular:age}));
    assert(r.ok,`edad ${age} rechazada`); eq(r.band,band,`edad ${age}`);
  }
});

await test('Edad 60 queda fuera del rango comercial', async()=>{
  const r=motor.quote(state({edadTitular:60}));
  assert(!r.ok,'edad 60 fue aceptada');
});

await test('Pareja usa la edad del mayor', async()=>{
  const r=motor.quote(state({composicion:'pareja',edadTitular:29,edadPareja:45}));
  assert(r.ok,r.error); eq(r.refAge,45); eq(r.band,2);
  eq(r.plans.find(p=>p.plan==='200').base,255993,'matrimonio Plan 200 banda 40-49');
});

await test('Titular + hijos suma adicionales por edad', async()=>{
  const r=motor.quote(state({composicion:'titular_hijos',hijos:[0,8]}));
  assert(r.ok,r.error);
  const p=r.plans.find(x=>x.plan==='200');
  eq(p.base,96973); eq(p.totalAdicionales,201343+64841); eq(p.bruto,96973+201343+64841);
});

await test('Pareja + 1/2/3 hijos usa tarifa familiar específica', async()=>{
  const expected={1:241627,2:286197,3:323052};
  for (const count of [1,2,3]) {
    const r=motor.quote(state({composicion:'pareja_hijos',edadPareja:29,hijos:Array(count).fill(8)}));
    assert(r.ok,r.error); eq(r.plans.find(x=>x.plan==='200').base,expected[count],`${count} hijos`);
  }
});

await test('Desde el cuarto hijo se agrega adicional', async()=>{
  const r=motor.quote(state({composicion:'pareja_hijos',edadPareja:29,hijos:[8,7,6,5,0]}));
  assert(r.ok,r.error);
  const p=r.plans.find(x=>x.plan==='200');
  eq(p.base,323052); eq(p.totalAdicionales,64841+201343); eq(p.extras.length,2);
});

await test('Hijo de 24 años entra y de 25 queda fuera', async()=>{
  assert(motor.quote(state({composicion:'titular_hijos',hijos:[24]})).ok,'24 rechazado');
  assert(!motor.quote(state({composicion:'titular_hijos',hijos:[25]})).ok,'25 aceptado');
});

await test('Aporte del recibo se divide por 3 y multiplica por 7,65; se redondea a centavos', async()=>{
  near(motor.aporteComputable(30000),76500,0.001);
  near(motor.aporteComputable(1000000),2550000,0.001);
  near(motor.aporteComputable(40470.59),103200,0.001);
  near(motor.aporteComputable(44291.85),112944.22,0.001);
});

await test('Caso familiar convierte recibo $84.619,61 a aporte $215.780,01 y neto $215.611,99', async()=>{
  const r=motor.quote(state({modalidad:'desregulado',edadTitular:36,edadPareja:36,composicion:'pareja_hijos',hijos:[10,14],aporteRecibo:84619.61}));
  assert(r.ok,r.error);
  const p=r.plans.find(p=>p.plan==='300');
  eq(p.base,431392); near(p.aporteComputable,215780.01); near(p.neto,215611.99);
  near(r.aporteRecibo,84619.61); near(r.aporteComputable,215780.01); near(r.aportePorPersona,53945.0025);
  const html=formal.renderQuote({state:state({modalidad:'desregulado',edadTitular:36,edadPareja:36,composicion:'pareja_hijos',hijos:[10,14],aporteRecibo:84619.61}),result:r,selectedPlan:'300',quoteId:'QA-APORTE'});
  assert(html.includes('- $ 215.780,01'),'aporte exacto ausente en propuesta');
  assert(html.includes('$ 215.611,99'),'total familiar ausente en propuesta');
});

await test('Desregulado acepta cero y rechaza aportes vacíos, negativos o no finitos',async()=>{
  assert(motor.quote(state({modalidad:'desregulado',aporteRecibo:0})).ok,'cero rechazado');
  for(const aporteRecibo of ['',null,undefined,-1,NaN,Infinity,'abc']){
    assert(!motor.quote(state({modalidad:'desregulado',aporteRecibo})).ok,`aporte inválido aceptado: ${aporteRecibo}`);
  }
});

await test('Desregulado descuenta aporte y nunca queda negativo', async()=>{
  const r=motor.quote(state({modalidad:'desregulado',aporteRecibo:1000000}));
  assert(r.ok,r.error);
  assert(r.plans.filter(p=>!p.esPMO).every(p=>p.neto===0),'hay plan negativo/no cero');
});

await test('Directo no usa aporte monetario', async()=>{
  const a=motor.quote(state({modalidad:'directo',aporteRecibo:999999}));
  const b=motor.quote(state({modalidad:'directo',aporteRecibo:0}));
  eq(a.aporteComputable,0); eq(a.plans.find(p=>p.plan==='200').neto,b.plans.find(p=>p.plan==='200').neto);
});

await test('PMO solo aparece en Desregulado con aporte por persona >= $16.000', async()=>{
  const below=motor.quote(state({modalidad:'desregulado',aporteRecibo:6274.50}));
  assert(below.ok,below.error); assert(!below.plans.some(p=>p.esPMO),'PMO apareció por debajo');
  const atOrAbove=motor.quote(state({modalidad:'desregulado',aporteRecibo:6274.51}));
  assert(atOrAbove.ok,atOrAbove.error); const pmo=atOrAbove.plans.find(p=>p.esPMO); assert(pmo,'PMO no apareció'); eq(pmo.neto,0); eq(pmo.plan,'PMO');
  assert(!motor.quote(state({modalidad:'directo',aporteRecibo:999999})).plans.some(p=>p.esPMO),'PMO apareció en Directo');
});

await test('Umbral PMO de $16.000 incluye todos los integrantes en AMBA e Interior', async()=>{
  const families = [
    {composicion:'individual', personas:1},
    {composicion:'pareja', edadPareja:29, personas:2},
    {composicion:'titular_hijos', hijos:[5,10], personas:3},
    {composicion:'pareja_hijos', edadPareja:29, hijos:[5,10], personas:4},
    {composicion:'pareja_hijos', edadPareja:29, hijos:[5,10,12,14], personas:6},
    {composicion:'titular_hijos', hijos:[5,6,7,8,9,10,11], personas:8}
  ];
  for (const zona of ['amba','interior']) for (const {personas,...family} of families) {
    for (const [porPersona, available] of [[15000,false],[15999.99,false],[16000,true],[16000.01,true]]) {
      const r=motor.quote(state({modalidad:'desregulado',zona,...family,aporteRecibo:porPersona*personas/2.55}));
      assert(r.ok,r.error); eq(r.cantidadPersonas,personas);
      eq(r.pmoDisponible,available,`${zona} ${family.composicion} $${porPersona}`);
      eq(r.plans.some(p=>p.esPMO),available);
      if(available) eq(r.plans.find(p=>p.esPMO).neto,0);
    }
  }
});

await test('Seis integrantes con $103.200 computables acceden a PMO a $0', async()=>{
  const family = state({modalidad:'desregulado',composicion:'pareja_hijos',edadPareja:29,
    hijos:[5,10,12,14],aporteRecibo:40470.59});
  const result = motor.quote(family);
  assert(result.ok,result.error);
  eq(result.cantidadPersonas,6);
  near(result.aporteComputable,103200,0.01);
  assert(result.pmoDisponible,'PMO debería estar habilitado para seis integrantes');
  eq(result.plans.find(p=>p.plan==='PMO')?.neto,0);
  const below = motor.quote({...family,aporteRecibo:37647.05});
  assert(!below.pmoDisponible,'PMO no debe aparecer por debajo de $16.000 por integrante');
});

await test('Documento comercial tiene portada, resumen y beneficios, sin cierre ni cobertura recreada', async()=>{
  const s=state({modalidad:'desregulado',aporteRecibo:30000,dni:'30111222'});
  const r=motor.quote(s); const html=formal.renderQuote({state:s,result:r,selectedPlan:'300',quoteId:'PM-QA'});
  eq((html.match(/class="quote-sheet quote-page/g)||[]).length,3);
  assert(html.includes('72 hs hábiles'),'no contiene vigencia');
  assert(html.includes('premedic-pdf-cover'),'falta portada Premedic');
  assert(html.includes('premedic-pdf-summary'),'falta resumen comercial');
  assert(html.includes('premedic-pdf-benefits'),'falta hoja comercial de beneficios');
  assert(html.includes('APP Premedic Móvil'),'falta beneficio oficial de la app');
  assert(html.includes('Llamando al Doctor'),'falta beneficio oficial de telemedicina');
  assert(html.includes('Asistencia al viajero'),'falta beneficio oficial de asistencia');
  assert(!html.includes('quote-closing-page'),'incluye hoja de cierre');
  assert(!html.includes('quote-coverage-page'),'incluye cobertura recreada');
  const s2=state({dni:''}); const r2=motor.quote(s2); const html2=formal.renderQuote({state:s2,result:r2,selectedPlan:'200',quoteId:'PM-QA2'});
  assert(!html2.includes('No informado'),'imprime DNI faltante');
});

await test('PMO usa el mismo resumen oficial y no hereda contenido específico de C-100', async()=>{
  const s=state({modalidad:'desregulado',aporteRecibo:30000});
  const r=motor.quote(s); assert(r.plans.some(p=>p.esPMO),'PMO no disponible para prueba');
  const html=formal.renderQuote({state:s,result:r,selectedPlan:'PMO',quoteId:'PM-PMO'});
  eq((html.match(/class="quote-sheet quote-page/g)||[]).length,3);
  assert(html.includes('>PMO</strong>'),'no identifica PMO');
  assert(html.includes('>$ 0</strong>'),'no muestra total PMO $0');
  assert(!html.includes('Laboratorio de rutina, ECG y EEG'),'PMO heredó cobertura C-100');
  assert(!html.includes('Diagnóstico esencial'),'PMO heredó beneficios C-100');
  assert(!html.includes('dividido por 3 y multiplicado por 7,65'),'el PDF muestra una explicación del cálculo');
});

await test('Index carga el override PMO antes de la aplicación', async()=>{
  const index=fs.readFileSync('index.html','utf8');
  const pmo=index.indexOf('js/pmo-quote.js');
  const app=index.indexOf('js/app.js');
  assert(pmo>0 && app>pmo,'pmo-quote.js no carga antes de app.js');
});

await test('Todos los logos usan el recurso vectorial oficial', async()=>{
  const files=['login.html','index.html','js/cotizacion.js','js/pmo-quote.js'];
  for (const file of files) {
    const source=fs.readFileSync(file,'utf8');
    assert(!source.includes('premedic-logo-oficial.png'),`${file} todavía referencia el logo rasterizado`);
    assert(source.includes('premedic-logo-oficial.svg'),`${file} no usa el logo vectorial`);
  }
  const svg=fs.readFileSync('assets/premedic-logo-oficial.svg','utf8');
  assert(svg.includes('viewBox="0 0 146 34"'),'el SVG no conserva su viewBox oficial');
  assert(svg.includes('<path'),'el SVG no contiene trazados vectoriales');
  assert(!svg.includes('<image'),'el SVG incrusta una imagen rasterizada');
});

await test('Portal no usa MutationObserver global ni parches destructivos', async()=>{
  const portal=fs.readFileSync('js/portal.js','utf8');
  assert(!portal.includes('MutationObserver'),'sigue existiendo MutationObserver');
  assert(!portal.includes('.quote-economic-row-discount'),'portal sigue borrando desglose económico');
});

await test('App descarga PDF directo y no usa window.print', async()=>{
  const app=fs.readFileSync('js/app.js','utf8');
  assert(app.includes('html2canvas'),'no integra captura PDF');
  assert(app.includes('jspdf'),'no integra jsPDF');
  assert(app.includes('savePdfBytes(finalBytes, `Cotizacion Premedic ('),'nombre de descarga no configurado');
  assert(app.includes('outputDoc.embedPage(sourcePage)'),'los alcances no se integran como páginas PDF');
  assert(app.includes('scale = Math.min('),'el ajuste no preserva proporción');
  assert(!app.includes('window.print()'),'todavía usa diálogo de impresión');
});

await test('Selección visual clara y aporte sin fórmula técnica visible', async()=>{
  const index=fs.readFileSync('index.html','utf8');
  const app=fs.readFileSync('js/app.js','utf8');
  const styles=fs.readFileSync('css/styles/part09.css','utf8');
  assert(!index.includes('(aporte ÷ 3) × 7,65'),'index sigue mostrando la fórmula técnica');
  assert(!app.includes('(aporte del recibo ÷ 3) × 7,65'),'resultados siguen mostrando la fórmula técnica');
  assert(app.includes("button.textContent = isSelected ? `✓ Plan ${card.dataset.plan} elegido`"),'el botón no confirma la selección');
  assert(styles.includes('.plan-card.plan-card-refined.selected'),'falta estilo destacado para el plan elegido');
});

await test('Middleware protege JS y restringe functions públicas', async()=>{
  const cf=fs.readFileSync('functions/_middleware.js','utf8');
  const netlify=fs.readFileSync('netlify/edge-functions/auth.js','utf8');
  assert(!cf.includes("pathname.startsWith('/js/')"),'Cloudflare deja JS público');
  assert(!netlify.includes("path.startsWith('/js/')"),'Netlify deja JS público');
  assert(!netlify.includes("path.startsWith('/.netlify/functions/')"),'Netlify deja cualquier function pública');
});

await test('Autenticación mantiene sesión de 8h y cookie segura', async()=>{
  const auth=fs.readFileSync('netlify/functions/_auth.mjs','utf8');
  assert(auth.includes('8*60*60'),'TTL no es 8h');
  for(const flag of ['HttpOnly','Secure','SameSite=Strict']) assert(auth.includes(flag),`falta ${flag}`);
});

console.log(`\nResultado: ${passCount} PASS, ${failures.length} FAIL`);
if (failures.length) {
  console.error('\nFallos:'); failures.forEach(f=>console.error(`- ${f}`)); process.exit(1);
}
