import { NombreIndicador, SIGLAS } from "./Indicadores";
import { useEffect, useState } from "react";
import FiltroTemporal, { rangoInicial, parametrosRango, limites } from "./FiltroTemporal";
import {
  FileText,
  CalendarDays,
  Radio,
  RefreshCw,
  AlertTriangle,
  CheckCircle,
  Download,
  Upload,
  Gauge,
  Table,
  TrendingDown,
  TrendingUp,
  FileSpreadsheet,
  FileDown,
} from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";

function hoyISO() {
  return new Date().toISOString().slice(0, 10);
}

function formatearNumero(valor, decimales = 2) {
  const numero = Number(valor);
  if (valor === null || valor === undefined || valor === "" || Number.isNaN(numero)) {
    return "-";
  }
  return numero.toFixed(decimales);
}

function valorExcel(valor, decimales = 2) {
  const numero = Number(valor);
  if (valor === null || valor === undefined || valor === "" || Number.isNaN(numero)) {
    return "";
  }
  return Number(numero.toFixed(decimales));
}

function estiloEstado(estado) {
  if (estado === "Cumple" || estado === "Bueno") {
    return {
      contenedor: "bg-green-50 border-green-200",
      texto: "text-green-800",
      badge: "bg-green-100 text-green-700 border-green-200",
      icono: <CheckCircle className="text-green-700" />,
    };
  }

  if (estado === "Parcial" || estado === "Regular") {
    return {
      contenedor: "bg-yellow-50 border-yellow-200",
      texto: "text-yellow-800",
      badge: "bg-yellow-100 text-yellow-700 border-yellow-200",
      icono: <AlertTriangle className="text-yellow-700" />,
    };
  }

  if (estado === "No cumple" || estado === "Deficiente") {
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

function TarjetaResumen({ titulo, valor, subtitulo, icono }) {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <NombreIndicador nombre={titulo} className="text-sm text-slate-600"/>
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

function FilaRango({ parametro, unidad, minimo, maximo }) {
  return (
    <tr className="border-b border-slate-100">
      <td className="py-3 px-3"><NombreIndicador nombre={parametro} className="font-semibold text-slate-700"/></td>
      <td className="py-3 px-3">
        <span className="inline-flex items-center gap-2 text-slate-700">
          <TrendingDown size={16} className="text-blue-700" />
          {formatearNumero(minimo)} {unidad}
        </span>
      </td>
      <td className="py-3 px-3">
        <span className="inline-flex items-center gap-2 text-slate-700">
          <TrendingUp size={16} className="text-red-700" />
          {formatearNumero(maximo)} {unidad}
        </span>
      </td>
    </tr>
  );
}

export default function ReportesDiarios({ API_URL, token, sondasDisponibles, perfiles = [] }) {
  const [sondaId, setSondaId] = useState("");
  const [perfilId, setPerfilId] = useState("");
  const [rango, setRango] = useState(() => rangoInicial());
  const [reporte, setReporte] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!sondaId && sondasDisponibles?.length > 0) {
      setSondaId(sondasDisponibles[0].id);
    }
  }, [sondasDisponibles, sondaId]);

  useEffect(() => {
    if (!sondaId) {
      setPerfilId("");
      return;
    }

    const disponibles = (perfiles || []).filter((perfil) => perfil.sonda === sondaId);

    if (perfilId && disponibles.some((perfil) => perfil.id === perfilId)) {
      return;
    }

    const activo = disponibles.find((perfil) => perfil.activo);
    const masReciente = [...disponibles].sort((a, b) =>
      String(b.fechaInicioUtc || b.fechaCreacionUtc || "").localeCompare(
        String(a.fechaInicioUtc || a.fechaCreacionUtc || "")
      )
    )[0];

    setPerfilId((activo || masReciente)?.id || "");
  }, [sondaId, perfiles, perfilId]);

  const perfilesSonda = (perfiles || []).filter((perfil) => perfil.sonda === sondaId);
  const perfilSeleccionado = perfilesSonda.find((perfil) => perfil.id === perfilId) || null;

  useEffect(() => {
    if (perfilId) setRango(rangoInicial(perfiles.find(p => p.id === perfilId)));
  }, [perfilId]);

  const generarReporte = async () => {
    if (!sondaId) {
      setError("Selecciona una sonda.");
      return;
    }

    if (!limites(rango).valido) {
      setError("Selecciona un intervalo válido de hasta siete días.");
      return;
    }

    setCargando(true);
    setError("");
    setReporte(null);

    try {
      const query = new URLSearchParams(parametrosRango(rango));
      if (perfilId) query.set("perfil_id", perfilId);
      const res = await fetch(
        `${API_URL}/reportes/diario/${encodeURIComponent(sondaId)}?${query}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.detail || "No se pudo generar el reporte.");
      }

      setReporte(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setCargando(false);
    }
  };

  const nombreArchivo = () => {
    const perfil = reporte?.perfil?.nombre || perfilSeleccionado?.nombre || "sin_perfil";
    return String(perfil)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .toLowerCase();
  };

  const exportarPDF = () => {
    if (!reporte) return;

    const resumen = reporte.resumen || {};
    const minimos = resumen.minimos || {};
    const maximos = resumen.maximos || {};

    const doc = new jsPDF();

    doc.setFontSize(16);
    doc.text("Informe de calidad de servicio", 14, 18);

    doc.setFontSize(10);
    doc.text(`Periodo: ${reporte.periodo || reporte.fecha}`, 14, 28);
    doc.text(`Perfil: ${reporte.perfil?.nombre || "Sin perfil"}`, 14, 34);
    doc.text(`Responsable: ${reporte.perfil?.responsable || "-"}`, 14, 40);
    doc.text(`Sonda: ${reporte.sonda.id}`, 14, 46);
    doc.text(`Proveedor detectado: ${reporte.sonda.proveedor || "Sin datos"}`, 14, 52);
    doc.text(`Ubicación: ${reporte.sonda.ubicacion}`, 14, 58);
    doc.text(`Tipo de conexión: ${reporte.sonda.tipoConexion}`, 14, 64);
    doc.text(`Plan contratado: ${reporte.sonda.planDescargaMbps}/${reporte.sonda.planSubidaMbps} Mbps`, 14, 70);
    doc.text(`Mediciones realizadas: ${resumen.totalMediciones}`, 14, 76);
    doc.text(`Evaluación de referencia (extremos): ${resumen.estadoGeneral}`, 14, 82);
    doc.text(`Referencia configurada: RAR ATT-DJ-RAR-TL LP 700/2025 - AAF 3AAF`, 14, 88);

    autoTable(doc, {
      startY: 96,
      head: [["Parámetro", "Mínimo", "Máximo"]],
      body: [
        ["Latencia (ms)", formatearNumero(minimos.latencia_ms), formatearNumero(maximos.latencia_ms)],
        ["Jitter (ms)", formatearNumero(minimos.jitter_ms), formatearNumero(maximos.jitter_ms)],
        ["Pérdida de paquetes (%)", formatearNumero(minimos.perdida_paquetes), formatearNumero(maximos.perdida_paquetes)],
        [`TES — ${SIGLAS.TES} (ms)`, formatearNumero(minimos.tes_ms), formatearNumero(maximos.tes_ms)],
        [`TEES — ${SIGLAS.TEES} (%)`, formatearNumero(minimos.tees_pct), formatearNumero(maximos.tees_pct)],
        ["Descarga (Mbps)", formatearNumero(minimos.descarga_mbps), formatearNumero(maximos.descarga_mbps)],
        ["Subida (Mbps)", formatearNumero(minimos.subida_mbps), formatearNumero(maximos.subida_mbps)],
      ],
      styles: { fontSize: 9 },
      headStyles: { fillColor: [30, 64, 175] },
    });

    const yCumplimiento = doc.lastAutoTable.finalY + 10;

    autoTable(doc, {
      startY: yCumplimiento,
      head: [["Indicador", "Valor"]],
      body: [
        ["Cumplimiento máximo descarga", `${formatearNumero(resumen.cumplimientoDescargaMaxPct, 1)} %`],
        ["Cumplimiento máximo subida", `${formatearNumero(resumen.cumplimientoSubidaMaxPct, 1)} %`],
        ["Estado descarga", resumen.estadoDescarga || "-"],
        ["Estado subida", resumen.estadoSubida || "-"],
        ["Estado general", resumen.estadoGeneral || "-"],
      ],
      styles: { fontSize: 9 },
      headStyles: { fillColor: [30, 64, 175] },
    });

    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 10,
      head: [["Análisis temporal"]],
      body: (reporte.analisisTemporal || [reporte.conclusion || ""]).map(t => [t]),
      styles: { fontSize: 9, cellPadding: 3, overflow: "linebreak" },
      headStyles: { fillColor: [30, 64, 175] },
      margin: { top: 15, bottom: 15 },
    });
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 10,
      head: [[
        "Fecha y hora",
        "Proveedor",
        "Interfaz",
        "Ookla ↓",
        "Ookla ↑",
        "iperf3 ↓",
        "iperf3 ↑",
      ]],
      body: (reporte.mediciones || []).map((m) => [
        `${m.fecha || reporte.fecha} ${m.hora}`,
        m.proveedor || "-",
        m.interfaz || "-",
        `${formatearNumero(m.ookla_descarga_mbps)} Mbps`,
        `${formatearNumero(m.ookla_subida_mbps)} Mbps`,
        `${formatearNumero(m.iperf_descarga_mbps)} Mbps`,
        `${formatearNumero(m.iperf_subida_mbps)} Mbps`,
      ]),
      styles: { fontSize: 7 },
      headStyles: { fillColor: [30, 64, 175] },
    });

    doc.save(`reporte_${nombreArchivo()}_${reporte.fecha}_${reporte.inicio?.slice(11,16).replace(":", "") || "dia"}.pdf`);
  };

  const exportarExcel = () => {
    if (!reporte) return;

    const resumen = reporte.resumen || {};
    const minimos = resumen.minimos || {};
    const maximos = resumen.maximos || {};

    const datosGenerales = [
      ["Informe de calidad de servicio"],
      [],
      ["Periodo", reporte.periodo || reporte.fecha],
      ["Perfil", reporte.perfil?.nombre || "Sin perfil"],
      ["Responsable", reporte.perfil?.responsable || ""],
      ["Sonda", reporte.sonda.id],
      ["Proveedor detectado", reporte.sonda.proveedor || "Sin datos"],
      ["Ubicación", reporte.sonda.ubicacion],
      ["Tipo de conexión", reporte.sonda.tipoConexion],
      ["Plan descarga Mbps", reporte.sonda.planDescargaMbps],
      ["Plan subida Mbps", reporte.sonda.planSubidaMbps],
      ["Mediciones realizadas", resumen.totalMediciones],
      ["Estado general", resumen.estadoGeneral],
      [],
      ["Conclusión técnica"],
      ...(reporte.analisisTemporal || [reporte.conclusion || ""]).map(t => [t]),
    ];

    const rangos = [
      ["Parámetro", "Mínimo", "Máximo", "Unidad"],
      ["Latencia", valorExcel(minimos.latencia_ms), valorExcel(maximos.latencia_ms), "ms"],
      ["Jitter", valorExcel(minimos.jitter_ms), valorExcel(maximos.jitter_ms), "ms"],
      ["Pérdida de paquetes", valorExcel(minimos.perdida_paquetes), valorExcel(maximos.perdida_paquetes), "%"],
      [`TES — ${SIGLAS.TES}`, valorExcel(minimos.tes_ms), valorExcel(maximos.tes_ms), "ms"],
      [`TEES — ${SIGLAS.TEES}`, valorExcel(minimos.tees_pct), valorExcel(maximos.tees_pct), "%"],
      ["Descarga", valorExcel(minimos.descarga_mbps), valorExcel(maximos.descarga_mbps), "Mbps"],
      ["Subida", valorExcel(minimos.subida_mbps), valorExcel(maximos.subida_mbps), "Mbps"],
      [],
      ["Cumplimiento máximo descarga", valorExcel(resumen.cumplimientoDescargaMaxPct, 1), "%"],
      ["Cumplimiento máximo subida", valorExcel(resumen.cumplimientoSubidaMaxPct, 1), "%"],
      ["Estado descarga", resumen.estadoDescarga || ""],
      ["Estado subida", resumen.estadoSubida || ""],
      ["Estado general", resumen.estadoGeneral || ""],
    ];

    const mediciones = [
      [
        "Fecha y hora",
        "Proveedor detectado",
        "Conexión",
        "Interfaz",
        "Latencia ms",
        "Jitter ms",
        "Pérdida %",
        "Ookla descarga Mbps",
        "Ookla subida Mbps",
        "iperf3 descarga Mbps",
        "iperf3 subida Mbps",
      ],
      ...(reporte.mediciones || []).map((m) => [
        `${m.fecha || reporte.fecha} ${m.hora}`,
        m.proveedor || "",
        m.tipo_conexion || "",
        m.interfaz || "",
        valorExcel(m.latencia_ms),
        valorExcel(m.jitter_ms),
        valorExcel(m.perdida_paquetes),
        valorExcel(m.ookla_descarga_mbps),
        valorExcel(m.ookla_subida_mbps),
        valorExcel(m.iperf_descarga_mbps),
        valorExcel(m.iperf_subida_mbps),
      ]),
    ];

    const wb = XLSX.utils.book_new();

    const wsGeneral = XLSX.utils.aoa_to_sheet(datosGenerales);
    const wsRangos = XLSX.utils.aoa_to_sheet(rangos);
    const wsMediciones = XLSX.utils.aoa_to_sheet(mediciones);

    wsGeneral["!cols"] = [{ wch: 28 }, { wch: 90 }];
    wsRangos["!cols"] = [{ wch: 28 }, { wch: 14 }, { wch: 14 }, { wch: 12 }];
    wsMediciones["!cols"] = [
      { wch: 12 },
      { wch: 22 },
      { wch: 14 },
      { wch: 12 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
    ];

    XLSX.utils.book_append_sheet(wb, wsGeneral, "Resumen");
    XLSX.utils.book_append_sheet(wb, wsRangos, "Minimos_Maximos");
    XLSX.utils.book_append_sheet(wb, wsMediciones, "Mediciones");

    XLSX.writeFile(wb, `reporte_${nombreArchivo()}_${reporte.fecha}_${reporte.inicio?.slice(11,16).replace(":", "") || "dia"}.xlsx`);
  };

  const resumen = reporte?.resumen || {};
  const minimos = resumen?.minimos || {};
  const maximos = resumen?.maximos || {};
  const estado = resumen?.estadoGeneral || "Sin datos";
  const estilo = estiloEstado(estado);
  const proveedoresDetectados = reporte?.sonda?.proveedoresDetectados || [];
  const multiplesProveedores = proveedoresDetectados.length > 1;

  return (
    <section className="bg-white rounded-2xl shadow-md p-6 mb-8 border border-slate-100">
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 mb-6">
        <div className="flex items-start gap-3">
          <div className="bg-blue-50 text-blue-700 p-3 rounded-xl">
            <FileText />
          </div>

          <div>
            <h2 className="text-xl font-bold text-slate-800">
              Reportes por periodo
            </h2>
            <p className="text-sm text-slate-500 mt-1 leading-6 max-w-3xl">
              Genera un informe por hora, día, semana o intervalo personalizado. El proveedor y la interfaz se toman automáticamente de cada medición.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 mb-6">
        <div className="nx-report-filters grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-2">
              Sonda
            </label>
            <div className="relative">
              <Radio className="absolute left-3 top-3.5 text-slate-400" size={18} />
              <select
                value={sondaId}
                onChange={(e) => setSondaId(e.target.value)}
                className="w-full border border-slate-300 rounded-xl pl-10 pr-4 py-3 bg-white outline-none focus:ring-2 focus:ring-blue-600"
              >
                {sondasDisponibles?.map((sonda) => (
                  <option key={sonda.id} value={sonda.id}>
                    {sonda.id} - {sonda.nombre || sonda.ubicacion || "Sin nombre"}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-2">
              Perfil de medición
            </label>
            <select
              value={perfilId}
              onChange={(e) => setPerfilId(e.target.value)}
              disabled={perfilesSonda.length === 0}
              className="w-full border border-slate-300 rounded-xl px-4 py-3 bg-white outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100 disabled:text-slate-400"
            >
              {perfilesSonda.length === 0 ? (
                <option value="">Sin perfiles para esta sonda</option>
              ) : (
                perfilesSonda.map((perfil) => (
                  <option key={perfil.id} value={perfil.id}>
                    {perfil.nombre}{perfil.activo ? " · Activo" : ""}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-sm font-bold text-slate-700 mb-2">Periodo del informe</label>
            <FiltroTemporal rango={rango} onChange={setRango}/>
          </div>

          <div className="md:col-span-2 xl:col-span-4 flex justify-end">
            <button
              type="button"
              onClick={generarReporte}
              disabled={cargando || !sondaId || !limites(rango).valido}
              className="w-full md:w-auto bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 text-white px-5 py-3 rounded-xl font-semibold flex items-center justify-center gap-2 shadow-sm"
            >
              <RefreshCw size={18} className={cargando ? "animate-spin" : ""} />
              {cargando ? "Generando..." : "Generar reporte"}
            </button>
          </div>
        </div>

        {perfilSeleccionado && (
          <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-900">
            <strong>{perfilSeleccionado.nombre}</strong> · {perfilSeleccionado.responsable || "Sin responsable"} · {perfilSeleccionado.ubicacion || "Sin ubicación"} · Plan {formatearNumero(perfilSeleccionado.planDescargaMbps)}/{formatearNumero(perfilSeleccionado.planSubidaMbps)} Mbps
          </div>
        )}
      </div>

      {error && (
        <p className="text-sm font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-5">
          {error}
        </p>
      )}

      {!reporte && !error && (
        <div className="nx-empty text-center"><FileText className="mx-auto mb-3 text-slate-400" size={30}/><strong>Tu informe aparecerá aquí</strong><p>Selecciona la sonda, el perfil y el intervalo. Pulsa Generar reporte para consultar los resultados y exportarlos.</p></div>
      )}

      {reporte && (
        <div className={`${estilo.contenedor} border rounded-2xl p-6`}>
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5 mb-6">
            <div className="flex items-start gap-3">
              <div className="bg-white/80 p-3 rounded-xl shadow-sm">
                {estilo.icono}
              </div>

              <div>
                <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                  Informe de calidad de servicio
                </p>

                <h3 className={`text-2xl font-bold mt-1 ${estilo.texto}`}>
                  Evaluación de referencia (extremos): {estado}
                </h3>

                <p className="text-sm text-slate-600 mt-2">
                  Periodo: <strong>{reporte.periodo || reporte.fecha}</strong> · Perfil:{" "}
                  <strong>{reporte.perfil?.nombre || "Sin perfil"}</strong> · Sonda:{" "}
                  <strong>{reporte.sonda.id}</strong> · Proveedor detectado:{" "}
                  <strong>{reporte.sonda.proveedor}</strong> · Plan:{" "}
                  <strong>
                    {reporte.sonda.planDescargaMbps}/{reporte.sonda.planSubidaMbps} Mbps
                  </strong> · Norma: <strong>RAR 700/2025 - AAF 3AAF</strong>
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={exportarPDF}
                className="bg-red-700 hover:bg-red-800 text-white px-4 py-2 rounded-xl font-semibold flex items-center justify-center gap-2 text-sm"
              >
                <FileDown size={17} />
                Exportar PDF
              </button>

              <button
                type="button"
                onClick={exportarExcel}
                className="bg-green-700 hover:bg-green-800 text-white px-4 py-2 rounded-xl font-semibold flex items-center justify-center gap-2 text-sm"
              >
                <FileSpreadsheet size={17} />
                Exportar Excel
              </button>

              <span className={`border rounded-full px-4 py-2 text-sm font-bold ${estilo.badge}`}>
                {estado}
              </span>
            </div>
          </div>

          <p className="text-xs text-slate-600 mb-4">La clasificación por extremos conserva el criterio previo de Nexora; no equivale a certificación regulatoria. El análisis temporal indica los resultados válidos y los casos fuera de referencia.</p>
          {multiplesProveedores && (
            <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl px-5 py-4 mb-6">
              <div className="flex items-start gap-3">
                <AlertTriangle className="shrink-0 mt-0.5" size={20} />
                <div>
                  <p className="font-bold">Se detectaron múltiples proveedores en el período.</p>
                  <p className="text-sm mt-1">
                    {proveedoresDetectados.join(", ")}. El reporte conserva cada medición con el proveedor realmente detectado.
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
            <TarjetaResumen
              titulo="Mediciones realizadas"
              valor={resumen.totalMediciones}
              subtitulo="Cantidad de registros del periodo"
              icono={<Table />}
            />

            <TarjetaResumen
              titulo="CVB máximo observado"
              valor={`${formatearNumero(resumen.cvbMaxPct ?? resumen.cumplimientoDescargaMaxPct, 1)}%`}
              subtitulo={`VB máx.: ${formatearNumero(maximos.descarga_mbps)} Mbps · Umbral: ≥ 70%`}
              icono={<Download />}
            />

            <TarjetaResumen
              titulo="CVS máximo observado"
              valor={`${formatearNumero(resumen.cvsMaxPct ?? resumen.cumplimientoSubidaMaxPct, 1)}%`}
              subtitulo={`VS máx.: ${formatearNumero(maximos.subida_mbps)} Mbps · Umbral: ≥ 40%`}
              icono={<Upload />}
            />

            <TarjetaResumen
              titulo="LAT / JIT máximo"
              valor={`${formatearNumero(maximos.latencia_ms)} / ${formatearNumero(maximos.jitter_ms)} ms`}
              subtitulo={`Pérdida de paquetes máx.: ${formatearNumero(maximos.perdida_paquetes)}% · LAT ≤150 ms, JIT ≤50 ms`}
              icono={<Gauge />}
            />
          </div>

          <div className="bg-white/75 border border-white rounded-2xl p-5 mb-6">
            <h4 className="font-bold text-slate-800 mb-4">
              Rangos registrados durante el periodo
            </h4>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500">
                    <th className="py-3 px-3">Parámetro</th>
                    <th className="py-3 px-3">Mínimo</th>
                    <th className="py-3 px-3">Máximo</th>
                  </tr>
                </thead>

                <tbody>
                  <FilaRango parametro="Latencia" unidad="ms" minimo={minimos.latencia_ms} maximo={maximos.latencia_ms} />
                  <FilaRango parametro="Jitter" unidad="ms" minimo={minimos.jitter_ms} maximo={maximos.jitter_ms} />
                  <FilaRango parametro="Pérdida de paquetes" unidad="%" minimo={minimos.perdida_paquetes} maximo={maximos.perdida_paquetes} />
                  <FilaRango parametro="TES" unidad="ms" minimo={minimos.tes_ms} maximo={maximos.tes_ms} />
                  <FilaRango parametro="TEES" unidad="%" minimo={minimos.tees_pct} maximo={maximos.tees_pct} />
                  <FilaRango parametro="Descarga" unidad="Mbps" minimo={minimos.descarga_mbps} maximo={maximos.descarga_mbps} />
                  <FilaRango parametro="Subida" unidad="Mbps" minimo={minimos.subida_mbps} maximo={maximos.subida_mbps} />
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white/75 border border-white rounded-2xl p-5 mb-6">
            <h4 className="font-bold text-slate-800 mb-2">
              Análisis temporal
            </h4>
            <p className="text-sm text-slate-700 leading-7">
              {(reporte.analisisTemporal || [reporte.conclusion]).map((texto,i)=><span key={i} className="block mb-2">{texto}</span>)}
            </p>
          </div>

          <div className="bg-white/75 border border-white rounded-2xl p-5">
            <h4 className="font-bold text-slate-800 mb-4">
              Mediciones del periodo
            </h4>

            <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500">
                    <th className="py-3 px-3">Fecha y hora</th>
                    <th className="py-3 px-3">Proveedor</th>
                    <th className="py-3 px-3">Conexión</th>
                    <th className="py-3 px-3">Latencia</th>
                    <th className="py-3 px-3">Jitter</th>
                    <th className="py-3 px-3">Pérdida</th>
                    <th className="py-3 px-3">Ookla ↓</th>
                    <th className="py-3 px-3">Ookla ↑</th>
                    <th className="py-3 px-3">iperf3 ↓</th>
                    <th className="py-3 px-3">iperf3 ↑</th>
                  </tr>
                </thead>

                <tbody>
                  {reporte.mediciones.length === 0 ? (
                    <tr>
                      <td className="py-5 px-3 text-slate-500" colSpan="10">
                        No hay mediciones para este intervalo.
                      </td>
                    </tr>
                  ) : (
                    reporte.mediciones.map((m, index) => (
                      <tr key={index} className="border-b border-slate-100 hover:bg-white">
                        <td className="py-3 px-3 font-semibold text-slate-700">{m.fecha || reporte.fecha} {m.hora}</td>
                        <td className="py-3 px-3">{m.proveedor || "-"}</td>
                        <td className="py-3 px-3">
                          {m.tipo_conexion || "-"}
                          {m.interfaz ? ` · ${m.interfaz}` : ""}
                        </td>
                        <td className="py-3 px-3">{formatearNumero(m.latencia_ms)} ms</td>
                        <td className="py-3 px-3">{formatearNumero(m.jitter_ms)} ms</td>
                        <td className="py-3 px-3">{formatearNumero(m.perdida_paquetes)}%</td>
                        <td className="py-3 px-3">{formatearNumero(m.ookla_descarga_mbps)} Mbps</td>
                        <td className="py-3 px-3">{formatearNumero(m.ookla_subida_mbps)} Mbps</td>
                        <td className="py-3 px-3">{formatearNumero(m.iperf_descarga_mbps)} Mbps</td>
                        <td className="py-3 px-3">{formatearNumero(m.iperf_subida_mbps)} Mbps</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
