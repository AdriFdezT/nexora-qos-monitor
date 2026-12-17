import { CheckCircle, AlertTriangle, FileText, Gauge, Download, Upload, Activity } from "lucide-react";

function numero(valor, decimales = 2) {
  const n = Number(valor);
  if (valor === null || valor === undefined || valor === "" || Number.isNaN(n)) return null;
  return Number(n.toFixed(decimales));
}

function textoNumero(valor, decimales = 2) {
  const n = numero(valor, decimales);
  return n === null ? "-" : n.toFixed(decimales);
}

function calcularPorcentaje(medido, contratado) {
  const m = Number(medido);
  const c = Number(contratado);

  if (!c || Number.isNaN(m) || Number.isNaN(c)) return null;

  return Number(((m / c) * 100).toFixed(1));
}

function evaluarPorcentaje(porcentaje) {
  if (porcentaje === null) return "Sin datos";
  if (porcentaje >= 80) return "Bueno";
  if (porcentaje >= 50) return "Regular";
  return "Deficiente";
}

function estiloEstado(estado) {
  if (estado === "Bueno") {
    return {
      contenedor: "bg-green-50 border-green-200",
      texto: "text-green-800",
      badge: "bg-green-100 text-green-700 border-green-200",
      icono: <CheckCircle className="text-green-700" />,
    };
  }

  if (estado === "Regular") {
    return {
      contenedor: "bg-yellow-50 border-yellow-200",
      texto: "text-yellow-800",
      badge: "bg-yellow-100 text-yellow-700 border-yellow-200",
      icono: <AlertTriangle className="text-yellow-700" />,
    };
  }

  if (estado === "Deficiente") {
    return {
      contenedor: "bg-red-50 border-red-200",
      texto: "text-red-800",
      badge: "bg-red-100 text-red-700 border-red-200",
      icono: <AlertTriangle className="text-red-700" />,
    };
  }

  return {
    contenedor: "bg-slate-50 border-slate-200",
    texto: "text-slate-700",
    badge: "bg-slate-100 text-slate-600 border-slate-200",
    icono: <FileText className="text-slate-600" />,
  };
}

function obtenerEstadoGeneral(cumplimientoDescarga, cumplimientoSubida, latencia, jitter, perdida, parametros) {
  const estados = [
    evaluarPorcentaje(cumplimientoDescarga),
    evaluarPorcentaje(cumplimientoSubida),
  ];

  if (Number(latencia) > Number(parametros.latenciaMaximaMs)) estados.push("Deficiente");
  if (Number(jitter) > Number(parametros.jitterMaximoMs)) estados.push("Deficiente");
  if (Number(perdida) > Number(parametros.perdidaMaximaPct)) estados.push("Deficiente");

  if (estados.includes("Deficiente")) return "Deficiente";
  if (estados.includes("Regular")) return "Regular";
  if (estados.every((e) => e === "Bueno")) return "Bueno";
  return "Sin datos";
}

function generarConclusion({
  resumen,
  sondaInfo,
  cumplimientoDescarga,
  cumplimientoSubida,
  estadoGeneral,
  parametros,
}) {
  const planDescarga = Number(sondaInfo?.planDescargaMbps || 0);
  const planSubida = Number(sondaInfo?.planSubidaMbps || 0);
  const descarga = Number(resumen?.descarga_mbps || 0);
  const subida = Number(resumen?.subida_mbps || 0);
  const latencia = Number(resumen?.latencia_ms || 0);
  const jitter = Number(resumen?.jitter_ms || 0);
  const perdida = Number(resumen?.perdida_paquetes || 0);

  const proveedor = sondaInfo?.proveedor || resumen?.proveedor || "proveedor no definido";
  const sonda = resumen?.sonda || sondaInfo?.id || "sonda seleccionada";

  if (!resumen || resumen.error) {
    return `La ${sonda} no cuenta con mediciones disponibles. La sonda puede estar registrada, pero todavía no se tienen resultados suficientes para emitir una conclusión técnica.`;
  }

  if (!planDescarga || !planSubida) {
    return `La ${sonda} registra mediciones, pero no tiene un plan contratado completo configurado. Se recomienda registrar la velocidad contratada de descarga y subida para calcular el cumplimiento frente al servicio ofrecido por ${proveedor}.`;
  }

  if (estadoGeneral === "Bueno") {
    return `La ${sonda}, asociada al proveedor ${proveedor}, presenta un comportamiento adecuado frente al plan configurado de ${planDescarga}/${planSubida} Mbps. La descarga medida fue de ${descarga.toFixed(2)} Mbps (${cumplimientoDescarga}%) y la subida fue de ${subida.toFixed(2)} Mbps (${cumplimientoSubida}%). Los indicadores de latencia, jitter y pérdida se encuentran dentro de rangos aceptables, por lo que el servicio puede considerarse conforme en esta medición.`;
  }

  if (estadoGeneral === "Regular") {
    return `La ${sonda}, asociada al proveedor ${proveedor}, presenta un desempeño regular frente al plan configurado de ${planDescarga}/${planSubida} Mbps. La descarga alcanzó ${descarga.toFixed(2)} Mbps (${cumplimientoDescarga}%) y la subida alcanzó ${subida.toFixed(2)} Mbps (${cumplimientoSubida}%). Aunque el servicio no presenta una falla crítica general, se recomienda observar la tendencia en próximas mediciones y comparar resultados en distintos horarios.`;
  }

  const motivos = [];

  if (cumplimientoDescarga !== null && cumplimientoDescarga < 50) {
    motivos.push(`la descarga alcanza solo el ${cumplimientoDescarga}% del plan contratado`);
  }

  if (cumplimientoSubida !== null && cumplimientoSubida < 50) {
    motivos.push(`la subida alcanza solo el ${cumplimientoSubida}% del plan contratado`);
  }

  if (latencia > Number(parametros.latenciaMaximaMs)) {
    motivos.push(`la latencia supera el umbral configurado de ${parametros.latenciaMaximaMs} ms`);
  }

  if (jitter > Number(parametros.jitterMaximoMs)) {
    motivos.push(`el jitter supera el umbral configurado de ${parametros.jitterMaximoMs} ms`);
  }

  if (perdida > Number(parametros.perdidaMaximaPct)) {
    motivos.push(`la pérdida de paquetes supera el umbral configurado de ${parametros.perdidaMaximaPct}%`);
  }

  const detalleMotivos = motivos.length > 0 ? motivos.join("; ") : "se observan indicadores por debajo del nivel esperado";

  return `La ${sonda}, asociada al proveedor ${proveedor}, presenta un resultado deficiente frente al plan configurado de ${planDescarga}/${planSubida} Mbps. En esta medición, la descarga fue de ${descarga.toFixed(2)} Mbps (${cumplimientoDescarga ?? "-"}%) y la subida fue de ${subida.toFixed(2)} Mbps (${cumplimientoSubida ?? "-"}%). El diagnóstico se justifica porque ${detalleMotivos}. Se recomienda repetir la medición, verificar si la conexión local está usando cable o WiFi, revisar congestión horaria y contrastar los resultados con las condiciones ofrecidas por el operador.`;
}

function TarjetaIndicador({ titulo, valor, subtitulo, icono }) {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500">{titulo}</p>
          <h3 className="text-2xl font-bold text-slate-800 mt-2">{valor}</h3>
          {subtitulo && <p className="text-xs text-slate-500 mt-2">{subtitulo}</p>}
        </div>
        <div className="bg-blue-50 text-blue-700 p-3 rounded-xl">
          {icono}
        </div>
      </div>
    </div>
  );
}

export default function ResultadosMedicion({
  resumen,
  parametros,
  sondaSeleccionada,
  sondasDisponibles,
}) {
  const sondaInfo =
    sondasDisponibles?.find((s) => s.id === sondaSeleccionada) ||
    sondasDisponibles?.find((s) => s.id === resumen?.sonda) ||
    {};

  const planDescarga = Number(sondaInfo?.planDescargaMbps || 0);
  const planSubida = Number(sondaInfo?.planSubidaMbps || 0);

  const cumplimientoDescarga = calcularPorcentaje(resumen?.descarga_mbps, planDescarga);
  const cumplimientoSubida = calcularPorcentaje(resumen?.subida_mbps, planSubida);

  const estadoGeneral = obtenerEstadoGeneral(
    cumplimientoDescarga,
    cumplimientoSubida,
    resumen?.latencia_ms,
    resumen?.jitter_ms,
    resumen?.perdida_paquetes,
    parametros
  );

  const estilo = estiloEstado(estadoGeneral);

  const conclusion = generarConclusion({
    resumen,
    sondaInfo,
    cumplimientoDescarga,
    cumplimientoSubida,
    estadoGeneral,
    parametros,
  });

  if (sondaSeleccionada === "todas") {
    return (
      <section className="bg-white rounded-2xl shadow-md p-6 mb-8 border border-slate-100">
        <div className="flex items-start gap-3">
          <div className="bg-blue-50 text-blue-700 p-3 rounded-xl">
            <FileText />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-800">
              Resultados de medición
            </h2>
            <p className="text-sm text-slate-500 mt-1 leading-6">
              Para emitir una conclusión específica, selecciona una sonda individual. La opción “Todas las sondas” muestra el panorama general, pero no permite comparar contra un plan contratado único.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className={`rounded-2xl border p-6 mb-8 shadow-sm ${estilo.contenedor}`}>
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5 mb-6">
        <div className="flex items-start gap-3">
          <div className="bg-white/80 p-3 rounded-xl shadow-sm">
            {estilo.icono}
          </div>

          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              Resultados de medición
            </p>

            <h2 className={`text-2xl font-bold mt-1 ${estilo.texto}`}>
              Estado general: {estadoGeneral}
            </h2>

            <p className="text-sm text-slate-600 mt-2">
              Sonda: <strong>{sondaInfo?.id || resumen?.sonda || sondaSeleccionada}</strong> · Proveedor:{" "}
              <strong>{sondaInfo?.proveedor || resumen?.proveedor || "No definido"}</strong> · Plan:{" "}
              <strong>{planDescarga || 0}/{planSubida || 0} Mbps</strong>
            </p>
          </div>
        </div>

        <span className={`border rounded-full px-4 py-2 text-sm font-bold ${estilo.badge}`}>
          {estadoGeneral}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <TarjetaIndicador
          titulo="Cumplimiento descarga"
          valor={cumplimientoDescarga === null ? "-" : `${cumplimientoDescarga}%`}
          subtitulo={`${textoNumero(resumen?.descarga_mbps)} Mbps medidos de ${planDescarga || 0} Mbps contratados`}
          icono={<Download />}
        />

        <TarjetaIndicador
          titulo="Cumplimiento subida"
          valor={cumplimientoSubida === null ? "-" : `${cumplimientoSubida}%`}
          subtitulo={`${textoNumero(resumen?.subida_mbps)} Mbps medidos de ${planSubida || 0} Mbps contratados`}
          icono={<Upload />}
        />

        <TarjetaIndicador
          titulo="Latencia / Jitter"
          valor={`${textoNumero(resumen?.latencia_ms)} / ${textoNumero(resumen?.jitter_ms)} ms`}
          subtitulo={`Referencias: ≤ ${parametros.latenciaMaximaMs} ms y ≤ ${parametros.jitterMaximoMs} ms`}
          icono={<Gauge />}
        />

        <TarjetaIndicador
          titulo="Pérdida de paquetes"
          valor={`${textoNumero(resumen?.perdida_paquetes)}%`}
          subtitulo={`Referencia: ≤ ${parametros.perdidaMaximaPct}%`}
          icono={<Activity />}
        />
      </div>

      <div className="bg-white/75 border border-white rounded-2xl p-5">
        <h3 className="font-bold text-slate-800 mb-2">
          Conclusión técnica
        </h3>
        <p className="text-sm text-slate-700 leading-7">
          {conclusion}
        </p>
      </div>
    </section>
  );
}
