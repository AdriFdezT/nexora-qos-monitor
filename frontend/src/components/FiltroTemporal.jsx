import React from "react";
const TZ = "America/La_Paz";
export const HORA = 3600000;
export const DIA = 24 * HORA;
export const fechaBolivia = (t = Date.now()) => inputLocal(t).slice(0,10);
export function textoBolivia(t, segundos = false) {
  if (!Number.isFinite(+t)) return "—";
  return new Intl.DateTimeFormat("es-BO", {timeZone:TZ, year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",...(segundos?{second:"2-digit"}:{}),hourCycle:"h23"}).format(new Date(t));
}
function inputLocal(t, precision=false) {
  const d = new Date(t - 4*HORA);
  return d.toISOString().slice(0,precision?19:16);
}
const parseLocal = s => Date.parse(`${s}-04:00`);
export function rangoInicial(perfil) {
  const t = Date.parse(perfil?.fechaInicioUtc || "");
  const d = fechaBolivia(Number.isFinite(t) ? t : Date.now());
  const a = parseLocal(`${d}T00:00`);
  return {modo:"dia", inicio:inputLocal(a), fin:inputLocal(a+DIA)};
}
export function limites(r) {
  const a = parseLocal(r.inicio), b = parseLocal(r.fin);
  return {a,b,valido:Number.isFinite(a)&&Number.isFinite(b)&&b>a&&b-a<=7*DIA};
}
export function parametrosRango(r) {
  const {a,b,valido}=limites(r);
  if (!valido) throw new Error("Selecciona un rango válido de hasta siete días.");
  return {inicio:new Date(a).toISOString(),fin:new Date(b).toISOString()};
}
export default function FiltroTemporal({rango,onChange,compacto=false,precision=false}) {
  const {a,b,valido}=limites(rango);
  function cambiar(modo, fecha=rango.inicio.slice(0,10), hora=rango.inicio.slice(11,13)||"00") {
    if (modo === "personalizado") {onChange({...rango,modo});return;}
    const ini = parseLocal(`${fecha}T${modo==="hora"?hora:"00"}:00`);
    if (!Number.isFinite(ini)) return;
    const dur = modo==="hora"?HORA:modo==="dia"?DIA:7*DIA;
    onChange({modo,inicio:inputLocal(ini),fin:inputLocal(ini+dur)});
  }
  function mover(dir) {
    if (!valido) return;
    const delta = (b-a)*dir;
    onChange({...rango,inicio:inputLocal(a+delta,precision&&rango.modo==="personalizado"),fin:inputLocal(b+delta,precision&&rango.modo==="personalizado")});
  }
  const cls="border border-slate-300 rounded-lg px-2 py-2 bg-white text-sm max-w-full";
  return <div className="space-y-2">
    <div className="nx-segmented flex flex-wrap gap-1" role="group" aria-label="Resolución temporal">
      {[['hora','Hora'],['dia','Día'],['semana','Semana'],['personalizado','Personalizado']].map(([k,n])=><button key={k} type="button" aria-pressed={rango.modo===k} onClick={()=>cambiar(k)} className={`rounded-lg px-3 py-2 text-sm font-semibold ${rango.modo===k?'bg-blue-700 text-white':'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>{n}</button>)}
    </div>
    <div className="flex flex-wrap items-end gap-2">
      {rango.modo === "personalizado" ? <>
        <label className="text-xs text-slate-600">Desde<input className={`block ${cls}`} type="datetime-local" step={precision?1:60} value={rango.inicio} onChange={e=>onChange({...rango,inicio:e.target.value})}/></label>
        <label className="text-xs text-slate-600">Hasta (excluido)<input className={`block ${cls}`} type="datetime-local" step={precision?1:60} value={rango.fin} onChange={e=>onChange({...rango,fin:e.target.value})}/></label>
      </> : <>
        <label className="text-xs text-slate-600">{rango.modo==='semana'?'Primer día':'Fecha'}<input className={`block ${cls}`} type="date" value={rango.inicio.slice(0,10)} onChange={e=>cambiar(rango.modo,e.target.value)}/></label>
        {rango.modo==='hora'&&<label className="text-xs text-slate-600">Hora<select className={`block ${cls}`} value={rango.inicio.slice(11,13)} onChange={e=>cambiar('hora',rango.inicio.slice(0,10),e.target.value)}>{Array.from({length:24},(_,i)=>String(i).padStart(2,'0')).map(h=><option key={h}>{h}</option>)}</select></label>}
      </>}
      <button type="button" aria-label="Intervalo anterior" onClick={()=>mover(-1)} disabled={!valido} className={cls}>←</button>
      <button type="button" aria-label="Intervalo siguiente" onClick={()=>mover(1)} disabled={!valido} className={cls}>→</button>
    </div>
    <p className={`text-xs ${valido?'text-slate-500':'text-red-700'}`}>{valido?`${textoBolivia(a)} – ${textoBolivia(b)} · Bolivia (UTC−4) · fin excluido`:'Rango inválido: máximo siete días.'}</p>
    {!compacto && <p className="text-xs text-slate-500">Día: 24 horas completas. Semana: 7 días desde la fecha elegida.</p>}
  </div>;
}
