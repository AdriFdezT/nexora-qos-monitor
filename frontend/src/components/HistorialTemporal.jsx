import { SIGLAS, NombreIndicador } from "./Indicadores";
import React, {useEffect,useMemo,useRef,useState} from "react";
import FiltroTemporal,{DIA,HORA,limites,parametrosRango,rangoInicial,textoBolivia} from "./FiltroTemporal";

const COLORS=["#1d4ed8","#047857","#b45309","#7c3aed"];
const valid=v=>typeof v==='number'&&Number.isFinite(v);
const specDescriptions={lat:SIGLAS.LAT,jit:SIGLAS.JIT,pp:SIGLAS.PP,tes:SIGLAS.TES,tees:SIGLAS.TEES,relativa:`CVB: ${SIGLAS.CVB} · CVS: ${SIGLAS.CVS}`,http:SIGLAS.HTTP};
const specs=[
 {id:'ookla',titulo:'Velocidad Ookla',unidad:'Mbps',series:[['ookla_descarga','Descarga'],['ookla_subida','Subida']]},
 {id:'iperf',titulo:'Velocidad iperf3',unidad:'Mbps',series:[['iperf_descarga','Descarga'],['iperf_subida','Subida']]},
 {id:'comparacion_down',titulo:'Comparación de descarga',unidad:'Mbps',series:[['ookla_descarga','Ookla'],['iperf_descarga','iperf3']]},
 {id:'comparacion_up',titulo:'Comparación de subida',unidad:'Mbps',series:[['ookla_subida','Ookla'],['iperf_subida','iperf3']]},
 {id:'lat',titulo:'Latencia (LAT)',unidad:'ms',series:[['latencia','Latencia']],limites:[['latenciaMaximaMs','Máximo LAT']]},
 {id:'jit',titulo:'Jitter (JIT)',unidad:'ms',series:[['jitter','Jitter']],limites:[['jitterMaximoMs','Máximo JIT']]},
 {id:'pp',titulo:'Pérdida de paquetes (PP)',unidad:'%',series:[['perdida','Pérdida']],limites:[['perdidaMaximaPct','Máximo PP']]},
 {id:'tes',titulo:'Tiempo de establecimiento TCP (TES)',unidad:'ms',series:[['tes','TES']],limites:[['tesMaximoMs','Máximo TES']]},
 {id:'tees',titulo:'Éxito de establecimiento TCP (TEES)',unidad:'%',series:[['tees','TEES']],limites:[['teesMinimoPct','Mínimo TEES']]},
 {id:'relativa',titulo:'Velocidad respecto al plan',unidad:'%',series:[['cvb','Descarga / plan'],['cvs','Subida / plan']],limites:[['cvbMinimoPct','Mínimo CVB'],['cvsMinimoPct','Mínimo CVS']]},
 {id:'http',titulo:'Tiempo de respuesta HTTP',unidad:'ms',series:[['http','HTTP']],nota:'Unidad registrada por la sonda; verificar consistencia entre versiones antes de comparar campañas.'},
];
function useIntervalo({API_URL,token,sonda,perfil,rango,activo=true}) {
  const [estado,setEstado]=useState({datos:[],cargando:false,error:'',key:''});
  const key=JSON.stringify([sonda,perfil,rango.inicio,rango.fin,activo]);
  useEffect(()=>{
    if(!activo) return;
    const ctrl=new AbortController();
    if(!sonda||!limites(rango).valido){setEstado({datos:[],cargando:false,error:'Selecciona una sonda y un rango válido.',key});return;}
    setEstado({datos:[],cargando:true,error:'',key});
    const p=new URLSearchParams(parametrosRango(rango));
    if(perfil)p.set('perfil_id',perfil);
    fetch(`${API_URL}/metricas/intervalo/${encodeURIComponent(sonda)}?${p}`,{headers:{Authorization:`Bearer ${token}`},signal:ctrl.signal})
      .then(async r=>{const j=await r.json();if(!r.ok)throw new Error(typeof j.detail==='string'?j.detail:'No se pudo consultar el histórico.');return j;})
      .then(j=>{if(!ctrl.signal.aborted)setEstado({datos:(j.mediciones||[]).map(d=>({...d,t:Date.parse(d.timestamp)})).filter(d=>Number.isFinite(d.t)).sort((a,b)=>a.t-b.t),cargando:false,error:'',key});})
      .catch(e=>{if(!ctrl.signal.aborted)setEstado({datos:[],cargando:false,error:e.message,key});});
    return ()=>ctrl.abort();
  },[API_URL,token,sonda,perfil,rango.inicio,rango.fin,activo,key]);
  return estado.key===key?estado:{datos:[],cargando:activo,error:''};
}
function descargar(blob,nombre){const u=URL.createObjectURL(blob); const a=document.createElement('a');a.href=u;a.download=nombre;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);}
const csvCell=v=>{let t=String(v??'');if(typeof v==='string'&&/^[=+@\-]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"';};
function exportarCSV(datos,keys,nombre){
  const encabezados=['timestamp','fecha','hora','sonda','proveedor','interfaz','tipo_conexion','ookla_server_id',...keys];
  descargar(new Blob(['\ufeff'+[encabezados.map(csvCell).join(','),...datos.map(d=>encabezados.map(k=>csvCell(d[k])).join(','))].join('\r\n')],{type:'text/csv;charset=utf-8'}),nombre+'.csv');
}
function exportarSVG(svg,nombre,png=false){
  const copia=svg.cloneNode(true);copia.setAttributeNS('http://www.w3.org/2000/xmlns/','xmlns','http://www.w3.org/2000/svg');copia.setAttribute('width','1200');copia.setAttribute('height','560');copia.querySelectorAll('[data-interactivo]').forEach(el=>el.remove());
  const blob=new Blob([new XMLSerializer().serializeToString(copia)],{type:'image/svg+xml;charset=utf-8'});
  if(!png){descargar(blob,nombre+'.svg');return Promise.resolve();}
  return new Promise((resolve,reject)=>{const url=URL.createObjectURL(blob),img=new Image();img.onload=()=>{try{const canvas=document.createElement('canvas');canvas.width=3600;canvas.height=1680;const ctx=canvas.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);canvas.toBlob(b=>{if(b){descargar(b,nombre+'.png');resolve();}else reject(new Error('No se pudo crear el PNG.'));},'image/png');}catch(e){reject(e);}finally{URL.revokeObjectURL(url);}};img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('No se pudo rasterizar el gráfico.'));};img.src=url;});
}
// SVG único para la vista y la descarga: ejes reales, sin interpolar huecos.
function Grafico({spec,datos,rango,referencias,series,svgRef,etiqueta}){
  const [hover,setHover]=useState(null);
  const {a,b,valido}=limites(rango);
  const W=1200,H=560,L=88,R=40,T=88,B=110, pw=W-L-R,ph=H-T-B;
  if(!valido)return null;
  const max=Math.max(1,...datos.flatMap(d=>series.map(([k])=>valid(d[k])?d[k]:0)),...referencias.map(r=>r[0]));
  const min=Math.min(0,...datos.flatMap(d=>series.map(([k])=>valid(d[k])?d[k]:0)));
  const yMax=max*1.08, yMin=min<0?min*1.08:0;
  const x=t=>L+(t-a)/(b-a)*pw,y=v=>T+(yMax-v)/(yMax-yMin)*ph;
  const nTicks=b-a<=HORA?4:b-a<=DIA?6:7;
  const ticks=Array.from({length:nTicks+1},(_,i)=>a+(b-a)*i/nTicks);
  const fmtTick=t=>new Intl.DateTimeFormat('es-BO',{timeZone:'America/La_Paz',...(b-a>DIA?{day:'2-digit',month:'2-digit'}:{}),hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t));
  const fmt=v=>Number(v.toPrecision(4)).toLocaleString('es-BO');
  const paths=k=>{let parts=[],part=[],last=null;for(const d of datos){if(!valid(d[k])||(last!==null&&d.t-last>30*60000)){if(part.length)parts.push(part);part=[];}if(valid(d[k]))part.push(d);last=d.t;}if(part.length)parts.push(part);return parts;};
  const h=hover!==null&&datos.length?datos.reduce((best,d)=>Math.abs(d.t-hover)<Math.abs(best.t-hover)?d:best,datos[0]):null;
  const hay=datos.some(d=>series.some(([k])=>valid(d[k])));
  return <div className="relative">
    <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="nx-paper-chart w-full h-auto" role="img" aria-label={spec.titulo} onPointerLeave={()=>setHover(null)} onPointerMove={e=>{const rect=e.currentTarget.getBoundingClientRect();const xx=(e.clientX-rect.left)/rect.width*W;if(xx>=L&&xx<=W-R)setHover(a+(xx-L)/pw*(b-a));else setHover(null);}} fontFamily="Arial, sans-serif">
      <rect width={W} height={H} fill="white"/>
      <text x={L} y="30" fontSize="24" fontWeight="bold" fill="#0f172a">{spec.titulo}</text>
      <text x={L} y="54" fontSize="15" fill="#475569">{textoBolivia(a)} — {textoBolivia(b)} (UTC−4) · {datos.length} ciclos{etiqueta?` · ${etiqueta}`:""}</text>
      {Array.from({length:6},(_,i)=>yMin+(yMax-yMin)*i/5).map(v=><g key={v}><line x1={L} x2={W-R} y1={y(v)} y2={y(v)} stroke="#e2e8f0"/><text x={L-10} y={y(v)+5} textAnchor="end" fill="#334155" fontSize="15">{fmt(v)}</text></g>)}
      {ticks.map((t,i)=><g key={i}><line x1={x(t)} x2={x(t)} y1={T} y2={H-B} stroke="#e2e8f0"/><text x={x(t)} y={H-B+24} textAnchor={i===0?'start':i===nTicks?'end':'middle'} fontSize="15" fill="#334155">{fmtTick(t)}</text></g>)}
      <path d={`M${L} ${T} V${H-B} H${W-R}`} stroke="#64748b" fill="none"/>
      <text transform={`translate(22 ${T+ph/2}) rotate(-90)`} textAnchor="middle" fontSize="16" fill="#334155">{spec.unidad}</text>
      {referencias.map(([v,n],i)=><line key={n} x1={L} x2={W-R} y1={y(v)} y2={y(v)} stroke={i?'#9a3412':'#be123c'} strokeWidth="2" strokeDasharray="8 5"/>)}
      {series.map(([k,n],i)=>paths(k).map((part,j)=><g key={`${k}-${j}`}><polyline points={part.map(d=>`${x(d.t)},${y(d[k])}`).join(' ')} fill="none" stroke={COLORS[spec.series.findIndex(s=>s[0]===k)]} strokeWidth="2.5" strokeLinejoin="round"/>{part.map((d,m)=><circle key={m} cx={x(d.t)} cy={y(d[k])} r={datos.length>150?1.5:3} fill={COLORS[spec.series.findIndex(s=>s[0]===k)]}><title>{`${textoBolivia(d.t,true)} · ${n}: ${fmt(d[k])} ${spec.unidad}`}</title></circle>)}</g>))}
      {!hay&&<text x={L+pw/2} y={T+ph/2} textAnchor="middle" fill="#64748b" fontSize="22">Sin datos válidos en el intervalo</text>}
      {series.map(([k,n],i)=><g key={k} transform={`translate(${L+i*260} ${H-45})`}><line x1="0" x2="25" stroke={COLORS[spec.series.findIndex(s=>s[0]===k)]} strokeWidth="4"/><text x="32" y="5" fontSize="16" fill="#334155">{n} (n={datos.filter(d=>valid(d[k])).length})</text></g>)}
      {referencias.map(([v,n],i)=><g key={n} transform={`translate(${L+i*420} ${H-18})`}><line x1="0" x2="25" stroke={i?'#9a3412':'#be123c'} strokeWidth="2" strokeDasharray="6 4"/><text x="32" y="5" fontSize="15" fill="#334155">{n}: {fmt(v)} {spec.unidad}</text></g>)}
      {h&&<line data-interactivo="1" x1={x(h.t)} x2={x(h.t)} y1={T} y2={H-B} stroke="#64748b" strokeDasharray="4 4"/>}
    </svg>
    {h&&<div className="absolute top-14 right-3 pointer-events-none rounded-lg shadow border border-slate-200 bg-white p-2 text-xs text-slate-700"><strong>{textoBolivia(h.t,true)}</strong>{series.map(([k,n])=><div key={k}>{n}: {valid(h[k])?`${fmt(h[k])} ${spec.unidad}`:'Sin dato'}</div>)}</div>}
  </div>;
}
function TarjetaGrafico({spec,global,rangoGeneral,contexto,parametros,perfilActual,etiqueta}){
  const [propio,setPropio]=useState(false),[rangoLocal,setRangoLocal]=useState(rangoGeneral),[ocultas,setOcultas]=useState([]),[umbrales,setUmbrales]=useState(true),[grande,setGrande]=useState(false),[errorExport,setErrorExport]=useState('');
  const svgRef=useRef(null);
  const rango=propio?rangoLocal:rangoGeneral;
  const local=useIntervalo({...contexto,rango,activo:propio});
  const {datos,cargando,error}=propio?local:global;
  const series=spec.series.filter(([k])=>!ocultas.includes(k));
  const refs=umbrales?(spec.limites||[]).map(([k,n])=>[Number(parametros[k]),n]).filter(([v])=>Number.isFinite(v)):[];
  if(umbrales&&perfilActual&&spec.id==='ookla'){
    const pd=Number(perfilActual.planDescargaMbps),pu=Number(perfilActual.planSubidaMbps);
    if(pd>0&&Number.isFinite(+parametros.cvbMinimoPct))refs.push([pd*parametros.cvbMinimoPct/100,'Referencia descarga']);
    if(pu>0&&Number.isFinite(+parametros.cvsMinimoPct))refs.push([pu*parametros.cvsMinimoPct/100,'Referencia subida']);
  }
  const nombre=`nexora_${contexto.perfil||contexto.sonda}_${spec.id}_${rango.inicio.replace(/[:T]/g,'-')}_${rango.fin.replace(/[:T]/g,'-')}`;
  const button='border border-slate-300 rounded-lg px-2 py-1.5 text-xs font-semibold hover:bg-slate-50 disabled:opacity-40';
  const contenido=<div className="nx-chart-card bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
    <div className="flex flex-wrap justify-between items-center gap-2"><div><h3 className="font-bold text-slate-800">{spec.titulo}</h3>{specDescriptions[spec.id]&&<p className="nx-indicator-description">{specDescriptions[spec.id]}</p>}</div><div className="flex gap-1 flex-wrap"><button type="button" className={button} onClick={()=>setGrande(!grande)}>{grande?'Cerrar':'Ampliar'}</button>{['PNG','SVG'].map(f=><button key={f} type="button" disabled={cargando||!!error||!datos.length||!series.length} className={button} onClick={()=>{setErrorExport('');exportarSVG(svgRef.current,nombre,f==='PNG').catch(e=>setErrorExport(e.message));}}>{f} ↓</button>)}<button type="button" className={button} disabled={!datos.length||cargando||!!error} onClick={()=>exportarCSV(datos,series.map(s=>s[0]),nombre)}>CSV ↓</button></div></div>
    <label className="text-xs text-slate-600 flex gap-2 items-center"><input type="checkbox" checked={propio} onChange={e=>{if(e.target.checked)setRangoLocal({...rangoGeneral});setPropio(e.target.checked);}}/>Intervalo independiente</label>
    {propio&&<FiltroTemporal compacto rango={rangoLocal} onChange={setRangoLocal}/>}
    <div className="flex flex-wrap gap-3 text-xs text-slate-600">{spec.series.map(([k,n])=><label key={k} className="flex gap-1 items-center"><input type="checkbox" checked={!ocultas.includes(k)} onChange={()=>setOcultas(old=>old.includes(k)?old.filter(v=>v!==k):[...old,k])}/>{n}</label>)}{(spec.limites||spec.id==='ookla')&&<label className="flex gap-1 items-center"><input type="checkbox" checked={umbrales} onChange={e=>setUmbrales(e.target.checked)}/>Referencias</label>}</div>
    {spec.nota&&<p className="text-xs text-amber-700">{spec.nota}</p>}{errorExport&&<p className="text-red-700 text-xs">{errorExport}</p>}
    {cargando?<p className="p-12 text-center text-slate-500">Cargando…</p>:error?<p className="text-red-700 text-sm">{error}</p>:!series.length?<p className="p-12 text-slate-500">Selecciona una serie.</p>:<Grafico spec={spec} datos={datos} rango={rango} referencias={refs} series={series} svgRef={svgRef} etiqueta={etiqueta}/>}
  </div>;
  return grande?<div role="dialog" aria-label={spec.titulo} className="fixed inset-0 z-50 bg-slate-900/70 p-4 overflow-auto"><div className="max-w-6xl mx-auto mt-4">{contenido}</div></div>:contenido;
}
export default function HistorialTemporal({API_URL,perfiles=[],token,parametros,sondaSeleccionada,configuracionSonda}){
  const sondaDefault=sondaSeleccionada==='todas'?(configuracionSonda?.sonda||'raspi01'):sondaSeleccionada||'raspi01';
  const [perfil,setPerfil]=useState('');
  const [etiqueta,setEtiqueta]=useState('');
  const [rango,setRango]=useState(()=>rangoInicial());
  const perfilActual=perfiles.find(p=>p.id===perfil);
  const sonda=perfilActual?.sonda||sondaDefault;
  const contexto={API_URL,token,sonda,perfil:perfilActual?.id||''};
  const global=useIntervalo({...contexto,rango});
  const cambiarPerfil=id=>{setPerfil(id);setEtiqueta('');setRango(rangoInicial(perfiles.find(p=>p.id===id)));};
  const [grupo,setGrupo]=useState('todos');
  const grupos=[['todos','Todos'],['velocidad','Velocidad'],['estabilidad','Latencia y estabilidad'],['tcp','TCP y HTTP']];
  const visibles=specs.filter(s=>grupo==='todos'||(grupo==='velocidad'&&['ookla','iperf','comparacion_down','comparacion_up','relativa'].includes(s.id))||(grupo==='estabilidad'&&['lat','jit','pp'].includes(s.id))||(grupo==='tcp'&&['tes','tees','http'].includes(s.id)));
  const n=global.datos.length;
  const disponibles=(a,b)=>n?`${(100*global.datos.filter(d=>valid(d[a])&&valid(d[b])).length/n).toFixed(1)}%`:'—';
  const promedio=k=>{const v=global.datos.map(d=>d[k]).filter(valid);return v.length?`${(v.reduce((a,b)=>a+b,0)/v.length).toFixed(2)} Mbps`:'—';};
  const intervalo=n>1?`${((global.datos[n-1].t-global.datos[0].t)/(n-1)/60000).toFixed(1)} min`:'—';
  const campos=useMemo(()=>[...new Set(specs.flatMap(s=>s.series.map(v=>v[0])))],[]);
  return <div className="space-y-5">
    <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4"><div><p className="text-xs font-semibold text-blue-700 uppercase tracking-wider">Consulta histórica</p><h2 className="text-2xl font-bold text-slate-900">Historial de mediciones</h2><p className="text-sm text-slate-500">Consulta por hora, día, semana o intervalo de hasta siete días. Los gráficos muestran observaciones reales; no se interpolan los datos faltantes.</p></div>
      <div className="nx-filter-grid"><div className="space-y-2"><label className="block text-sm font-semibold text-slate-700">Perfil de medición<select className="block w-full max-w-xl border border-slate-300 rounded-xl p-2 mt-1 bg-white" value={perfil} onChange={e=>cambiarPerfil(e.target.value)}><option value="">Sonda {sondaDefault} (sin perfil)</option>{perfiles.map(p=><option key={p.id} value={p.id}>{p.nombre} · {p.sonda}</option>)}</select></label>
      {perfilActual&&<p className="text-sm text-slate-600">{perfilActual.ubicacion} · Plan {perfilActual.planDescargaMbps}/{perfilActual.planSubidaMbps} Mbps. Los resultados se restringen al periodo del perfil.</p>}
      </div><div><p className="text-sm font-semibold text-slate-700 mb-2">Periodo de consulta</p><FiltroTemporal rango={rango} onChange={setRango}/></div></div>
      <label className="block text-xs text-slate-600">Etiqueta opcional para figuras (p. ej., S1; evita nombres personales)<input type="text" maxLength={35} value={etiqueta} onChange={e=>setEtiqueta(e.target.value)} className="block border border-slate-300 rounded-lg px-2 py-2 text-sm mt-1" placeholder="S1"/></label>
      <div className="flex flex-wrap gap-3 items-center text-sm"><strong>{global.cargando?'Consultando…':`${global.datos.length} registros`}</strong><button type="button" disabled={global.cargando||!global.datos.length} className="rounded-lg bg-blue-700 text-white px-3 py-2 disabled:opacity-40" onClick={()=>exportarCSV(global.datos,campos,`nexora_${contexto.perfil||contexto.sonda}_historico_${rango.inicio.replace(/[:T]/g,'-')}`)}>Descargar datos CSV</button></div>
      {global.error&&<p className="text-sm text-red-700">{global.error}</p>}
      <p className="text-xs text-slate-500">Ookla se muestra únicamente si hay un campo explícito de esa herramienta. El tiempo de muestreo puede superar los 20 min nominales. Sin perfil no se calcula velocidad relativa al plan.</p>
    </section>
    {!global.cargando&&!global.error&&n===0&&<div className="nx-empty"><strong>No hay mediciones en este intervalo</strong><p>Selecciona un perfil con registros o modifica la fecha. Los gráficos con intervalo independiente siguen disponibles.</p></div>}
    <section className="nx-summary-grid">{[['Ciclos registrados',global.cargando?'…':n],['Intervalo medio',intervalo],['Ookla · pares válidos',disponibles('ookla_descarga','ookla_subida')],['iperf3 · pares válidos',disponibles('iperf_descarga','iperf_subida')],['Descarga Ookla media',promedio('ookla_descarga')]].map(([k,v])=><div key={k} className="nx-summary-tile"><p>{k}</p><strong>{v}</strong></div>)}</section>
    <div className="flex flex-wrap gap-2 items-center"><h3 className="font-semibold text-slate-800 mr-2">Gráficos</h3>{grupos.map(([k,n])=><button key={k} type="button" aria-pressed={grupo===k} className={`nx-tab ${grupo===k?'nx-tab-active':''}`} onClick={()=>setGrupo(k)}>{n}</button>)}</div>
    <section className="grid grid-cols-1 xl:grid-cols-2 gap-4">{specs.map(spec=><div key={`${sonda}-${perfil}-${spec.id}`} className={visibles.includes(spec)?"min-w-0":"hidden"}><TarjetaGrafico spec={spec} global={global} rangoGeneral={rango} contexto={contexto} parametros={parametros||{}} perfilActual={perfilActual} etiqueta={etiqueta}/></div>)}</section>
    <section className="bg-white border border-slate-200 rounded-2xl p-5"><h3 className="font-bold text-slate-800 mb-3">Registros del intervalo</h3><div className="overflow-auto max-h-96"><table className="w-full text-xs"><thead className="sticky top-0 bg-slate-100"><tr>{['Fecha y hora','LAT (ms)','JIT (ms)','PP (%)','TES (ms)','TEES (%)','Ookla ↓','Ookla ↑','iperf3 ↓','iperf3 ↑'].map(t=><th className="p-2 text-left" key={t}><NombreIndicador nombre={t}/></th>)}</tr></thead><tbody>{global.datos.map((d,i)=><tr key={`${d.t}-${i}`} className="border-b border-slate-100"><td className="p-2 whitespace-nowrap">{textoBolivia(d.t,true)}</td>{['latencia','jitter','perdida','tes','tees','ookla_descarga','ookla_subida','iperf_descarga','iperf_subida'].map(k=><td className="p-2" key={k}>{valid(d[k])?d[k].toFixed(2):'--'}</td>)}</tr>)}</tbody></table></div></section>
  </div>;
}
