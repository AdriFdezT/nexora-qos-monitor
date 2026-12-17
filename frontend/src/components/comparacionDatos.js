export const METRICAS = [
 ['cvb','CVB','Cumplimiento de velocidad de bajada','%','cvbMinimoPct','min'],
 ['cvs','CVS','Cumplimiento de velocidad de subida','%','cvsMinimoPct','min'],
 ['ookla_descarga','Descarga Ookla','Velocidad de bajada medida por Ookla','Mbps'],
 ['ookla_subida','Subida Ookla','Velocidad de subida medida por Ookla','Mbps'],
 ['iperf_descarga','Descarga iperf3','Velocidad de bajada hacia el servidor de prueba','Mbps'],
 ['iperf_subida','Subida iperf3','Velocidad de subida hacia el servidor de prueba','Mbps'],
 ['latencia','LAT','Latencia de red','ms','latenciaMaximaMs','max'],
 ['jitter','JIT','Variación del retardo entre paquetes','ms','jitterMaximoMs','max'],
 ['perdida','PP','Pérdida de paquetes','%','perdidaMaximaPct','max'],
 ['tes','TES','Tiempo de establecimiento de sesión TCP','ms','tesMaximoMs','max'],
 ['tees','TEES','Tasa de éxito en el establecimiento de sesiones TCP','%','teesMinimoPct','min'],
 ['http','HTTP','Tiempo de respuesta HTTP (verificar unidad y versión)','ms'],
];
export const finito=v=>typeof v==='number'&&Number.isFinite(v);
export const cuantiles=(sorted,p)=>{if(!sorted.length)return null;const x=(sorted.length-1)*p,i=Math.floor(x);return sorted[i]+(sorted[Math.ceil(x)]-sorted[i])*(x-i);};
export function estadistica(rows,key,ref=null,direccion){
 const v=rows.map(r=>r[key]).filter(finito).sort((a,b)=>a-b),n=v.length;
 if(!n)return {n:0,media:null,mediana:null,sd:null,min:null,max:null,p05:null,p25:null,p75:null,p95:null,low:null,high:null,outliers:[],cumple:null,ok:null};
 const media=v.reduce((a,b)=>a+b,0)/n,q1=cuantiles(v,.25),q3=cuantiles(v,.75),iqr=q3-q1;
 const inside=v.filter(x=>x>=q1-1.5*iqr&&x<=q3+1.5*iqr);
 const ok=finito(ref)?v.filter(x=>direccion==='min'?x>=ref:x<=ref).length:null;
 return {n,media,mediana:cuantiles(v,.5),sd:n>1?Math.sqrt(v.reduce((s,x)=>s+(x-media)**2,0)/(n-1)):null,min:v[0],max:v[n-1],p05:cuantiles(v,.05),p25:q1,p75:q3,p95:cuantiles(v,.95),low:inside[0],high:inside.at(-1),outliers:v.filter(x=>x<q1-1.5*iqr||x>q3+1.5*iqr),ok,cumple:ok===null?null:100*ok/n};
}
export function segmentos(rows,key,origen,modo){
 const partes=[];let actual=[],prev=null;
 for(const r of rows){
  const x=modo==='local'?((r.t-4*3600000)%86400000+86400000)%86400000/3600000:(r.t-origen)/3600000;
  if(!finito(r[key])||(prev&&(r.t-prev.t>1800000||x<prev.x))){if(actual.length)partes.push(actual);actual=[];}
  if(finito(r[key]))actual.push({x,y:r[key],t:r.t});
  prev={t:r.t,x};
 }
 if(actual.length)partes.push(actual);return partes;
}
export function referencia(m,parametros){const v=parametros?.[m[4]];return m[4]&&v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):null;}
