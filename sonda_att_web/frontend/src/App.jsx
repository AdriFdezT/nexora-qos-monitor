import { useEffect, useState } from "react";
import axios from "axios";
import GestionSondas from "./components/GestionSondas";
import ReportesDiarios from "./components/ReportesDiarios";

import {
  Activity,
  Gauge,
  Wifi,
  Upload,
  Download,
  Radio,
  MapPin,
  Clock,
  LogOut,
  Shield,
  User,
  AlertTriangle,
  CheckCircle,
  Info,
  RefreshCw,
  BarChart3,
  Signal,
  Lock,
  Eye,
  EyeOff,
  Server,
  Database,
  Network,
  SlidersHorizontal,
  Save,
  RotateCcw,
} from "lucide-react";

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
  BarChart,
  Bar,
} from "recharts";

const API_URL = "/api";
const INTERVALO_ACTUALIZACION_MS = 30000;
const PRODUCTO_NOMBRE = "Nexora";
const PRODUCTO_SUBTITULO = "Observabilidad y calidad de conectividad";
const PRODUCTO_VERSION = "Versión 1.0";

const PARAMETROS_CUMPLIMIENTO_DEFAULT = {
  normativa: "RAR ATT-DJ-RAR-TL LP 700/2025",
  categoriaServicio: "AAF",
  claseServicio: "3AAF",
  periodoAplicacion: "Tercer año en adelante",
  latenciaMaximaMs: 150,
  jitterMaximoMs: 50,
  perdidaMaximaPct: 0.5,
  tesMaximoMs: 200,
  teesMinimoPct: 97,
  cvbMinimoPct: 70,
  cvsMinimoPct: 40,
  frecuenciaMedicionMin: 20,
};

function cargarParametrosCumplimiento() {
  return PARAMETROS_CUMPLIMIENTO_DEFAULT;
}

function guardarParametrosCumplimiento() {
  // Los umbrales son fijos según RAR 700/2025.
}

const CONFIGURACION_SONDA_DEFAULT = {
  sonda: "raspi01",
  proveedor: "desconocido",
  ubicacion: "laboratorio",
  direccionReferencia: "",
  tipoConexion: "Fibra óptica",
  planDescargaMbps: 100,
  planSubidaMbps: 20,
  frecuenciaMedicionMin: 20,
  observaciones: "",
};

function limpiarConfiguracionSonda(configuracion = {}) {
  const copia = { ...configuracion };
  delete copia.servidorPrueba;

  return {
    ...CONFIGURACION_SONDA_DEFAULT,
    ...copia,
  };
}

function cargarConfiguracionSonda() {
  try {
    const guardada = localStorage.getItem("configuracionSonda");
    return guardada
      ? limpiarConfiguracionSonda(JSON.parse(guardada))
      : CONFIGURACION_SONDA_DEFAULT;
  } catch (error) {
    console.error("Error cargando configuración de sonda:", error);
    return CONFIGURACION_SONDA_DEFAULT;
  }
}

function guardarConfiguracionSonda(configuracion) {
  localStorage.setItem(
    "configuracionSonda",
    JSON.stringify(limpiarConfiguracionSonda(configuracion))
  );
}

async function cargarConfiguracionRemota(recurso) {
  const token = localStorage.getItem("token");

  if (!token) return null;

  try {
    const res = await axios.get(`${API_URL}/configuracion/${recurso}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    return res.data;
  } catch (error) {
    console.warn(
      `No se pudo cargar configuración remota '${recurso}'. Se usará localStorage.`,
      error.response?.status || error.message
    );
    return null;
  }
}

async function guardarConfiguracionRemota(recurso, datos) {
  const token = localStorage.getItem("token");

  if (!token) return false;

  try {
    await axios.put(`${API_URL}/configuracion/${recurso}`, datos, {
      headers: { Authorization: `Bearer ${token}` },
    });

    return true;
  } catch (error) {
    console.warn(
      `No se pudo guardar configuración remota '${recurso}'. Se guardó localmente.`,
      error.response?.status || error.message
    );
    return false;
  }
}

function formatearNumero(valor, decimales = 2) {
  if (valor === null || valor === undefined || valor === "") return "-";

  const numero = Number(valor);

  if (isNaN(numero)) return "-";

  return numero.toFixed(decimales);
}

function calcularCuentaRegresiva(proximaMedicionUtc, ahoraMs) {
  if (!proximaMedicionUtc) {
    return {
      disponible: false,
      vencida: false,
      texto: "--:--:--",
      horaProgramada: null,
    };
  }

  const proxima = new Date(proximaMedicionUtc);

  if (Number.isNaN(proxima.getTime())) {
    return {
      disponible: false,
      vencida: false,
      texto: "--:--:--",
      horaProgramada: null,
    };
  }

  const diferenciaMs = proxima.getTime() - ahoraMs;
  const restante = Math.max(0, Math.floor(diferenciaMs / 1000));
  const horas = Math.floor(restante / 3600);
  const minutos = Math.floor((restante % 3600) / 60);
  const segundos = restante % 60;

  return {
    disponible: true,
    vencida: diferenciaMs <= 0,
    texto: `${String(horas).padStart(2, "0")}:${String(minutos).padStart(2, "0")}:${String(segundos).padStart(2, "0")}`,
    horaProgramada: proxima.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
  };
}


function calcularCvb(descargaMbps, configuracionSonda = CONFIGURACION_SONDA_DEFAULT) {
  const plan = Number(configuracionSonda?.planDescargaMbps || 0);
  const valor = Number(descargaMbps || 0);
  if (!plan || Number.isNaN(valor)) return null;
  return (valor / plan) * 100;
}

function calcularCvs(subidaMbps, configuracionSonda = CONFIGURACION_SONDA_DEFAULT) {
  const plan = Number(configuracionSonda?.planSubidaMbps || 0);
  const valor = Number(subidaMbps || 0);
  if (!plan || Number.isNaN(valor)) return null;
  return (valor / plan) * 100;
}

function estadoATT(cumple, tieneDato = true) {
  if (!tieneDato) return "Sin datos";
  return cumple ? "Cumple" : "No cumple";
}

function normalizarEstado(estado) {
  if (estado === "Deficiente") return "No cumple";
  if (estado === "Bueno") return "Cumple";
  if (estado === "Malo") return "No cumple";
  if (estado === "Regular") return "Parcial";
  return estado;
}

function obtenerEstiloEstado(estado) {
  const estadoNormalizado = normalizarEstado(estado);

  const estilos = {
    Cumple: {
      badge: "bg-green-50 text-green-700 border-green-200",
      dot: "bg-green-500",
      text: "text-green-700",
      bg: "bg-green-50",
      border: "border-green-200",
    },
    Parcial: {
      badge: "bg-yellow-50 text-yellow-700 border-yellow-200",
      dot: "bg-yellow-500",
      text: "text-yellow-700",
      bg: "bg-yellow-50",
      border: "border-yellow-200",
    },
    "No cumple": {
      badge: "bg-red-50 text-red-700 border-red-200",
      dot: "bg-red-500",
      text: "text-red-700",
      bg: "bg-red-50",
      border: "border-red-200",
    },
    "Sin datos": {
      badge: "bg-slate-100 text-slate-600 border-slate-300",
      dot: "bg-slate-400",
      text: "text-slate-600",
      bg: "bg-slate-50",
      border: "border-slate-200",
    },
  };

  return estilos[estadoNormalizado] || estilos["Sin datos"];
}

function Semaforo({ estado, label }) {
  const estilo = obtenerEstiloEstado(estado);

  return (
    <div className="flex items-center gap-2">
      <span className={`w-3 h-3 rounded-full ${estilo.dot}`}></span>
      <span className={`text-xs font-bold ${estilo.text}`}>
        {label || normalizarEstado(estado)}
      </span>
    </div>
  );
}

function Card({ title, value, unit, icon, estado }) {
  const estadoNormalizado = normalizarEstado(estado);
  const estilo = obtenerEstiloEstado(estadoNormalizado);

  return (
    <div className="bg-white rounded-2xl shadow-sm p-5 border border-slate-200 min-w-0 h-full">
      <div className="flex items-center justify-between gap-3 mb-5">
        <p className="text-sm font-semibold text-slate-500 truncate">{title}</p>

        <div className="shrink-0 bg-blue-50 text-blue-700 p-2.5 rounded-xl">
          {icon}
        </div>
      </div>

      <div className="flex items-baseline gap-1.5 min-w-0">
        <span className="text-3xl font-bold tracking-tight text-slate-900 truncate">
          {formatearNumero(value)}
        </span>
        <span className="text-sm font-medium text-slate-500 shrink-0">{unit}</span>
      </div>

      {estadoNormalizado && (
        <div className="mt-5">
          <span
            className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold ${estilo.badge}`}
          >
            <span className={`w-2.5 h-2.5 rounded-full ${estilo.dot}`}></span>
            {estadoNormalizado}
          </span>
        </div>
      )}
    </div>
  );
}

function Login({ onLogin }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [mostrarPassword, setMostrarPassword] = useState(false);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);

  const iniciarSesion = async (e) => {
    e.preventDefault();
    setError("");
    setCargando(true);

    try {
      const res = await axios.post(`${API_URL}/auth/login`, {
        username,
        password,
      });

      localStorage.setItem("token", res.data.token);
      localStorage.setItem("user", JSON.stringify(res.data.user));
      onLogin(res.data.user);
    } catch (err) {
      console.error("Error login:", err);
      setError("Usuario o contraseña incorrectos");
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-white relative overflow-hidden flex items-center justify-center px-4">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,#1d4ed8,transparent_35%),radial-gradient(circle_at_bottom_right,#0f766e,transparent_35%)] opacity-60"></div>

      <div className="absolute inset-0 opacity-10 bg-[linear-gradient(to_right,#ffffff_1px,transparent_1px),linear-gradient(to_bottom,#ffffff_1px,transparent_1px)] bg-[size:48px_48px]"></div>

      <div className="relative z-10 w-full max-w-6xl grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
        <section className="hidden lg:block">
          <div className="mb-8">
            <p className="text-blue-300 font-semibold uppercase tracking-[0.3em] text-sm">
              Observabilidad de conectividad
            </p>

            <h1 className="text-5xl font-bold mt-4 leading-tight">
              {PRODUCTO_NOMBRE}
            </h1>

            <p className="text-blue-200 mt-3 text-xl font-semibold">
              {PRODUCTO_SUBTITULO}
            </p>

            <p className="text-slate-300 mt-5 text-lg leading-8">
              Visualización de métricas de red, estado de sondas, alertas y análisis técnico para supervisión de servicios de internet.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="bg-white/10 backdrop-blur border border-white/10 rounded-2xl p-5">
              <Server className="text-blue-300 mb-3" />
              <p className="font-bold">API</p>
              <p className="text-sm text-green-300 mt-1">Online</p>
            </div>

            <div className="bg-white/10 backdrop-blur border border-white/10 rounded-2xl p-5">
              <Database className="text-blue-300 mb-3" />
              <p className="font-bold">InfluxDB</p>
              <p className="text-sm text-green-300 mt-1">Conectado</p>
            </div>

            <div className="bg-white/10 backdrop-blur border border-white/10 rounded-2xl p-5">
              <Network className="text-blue-300 mb-3" />
              <p className="font-bold">MQTT</p>
              <p className="text-sm text-green-300 mt-1">Activo</p>
            </div>
          </div>
        </section>

        <section className="bg-white/95 text-slate-900 rounded-3xl shadow-2xl p-8 border border-white/40">
          <div className="text-center mb-8">
            <h2 className="text-3xl font-bold">Acceso a {PRODUCTO_NOMBRE}</h2>

            <p className="text-sm text-slate-500 mt-2">
              Ingresa tus credenciales para acceder al panel de monitoreo.
            </p>
          </div>

          <form onSubmit={iniciarSesion} className="space-y-5">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                Usuario
              </label>

              <div className="relative">
                <User className="absolute left-4 top-3.5 text-slate-400" size={20} />
                <input
                  type="text"
                  className="w-full border border-slate-300 rounded-2xl pl-12 pr-4 py-3 outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  placeholder="Ingresa tu usuario"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                Contraseña
              </label>

              <div className="relative">
                <Lock className="absolute left-4 top-3.5 text-slate-400" size={20} />

                <input
                  type={mostrarPassword ? "text" : "password"}
                  className="w-full border border-slate-300 rounded-2xl pl-12 pr-12 py-3 outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  placeholder="Ingresa tu contraseña"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />

                <button
                  type="button"
                  onClick={() => setMostrarPassword(!mostrarPassword)}
                  className="absolute right-4 top-3.5 text-slate-400 hover:text-slate-700"
                >
                  {mostrarPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-2xl px-4 py-3">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={cargando}
              className="w-full bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 text-white font-bold py-4 rounded-2xl transition shadow-lg"
            >
              {cargando ? "Verificando credenciales..." : "Ingresar al panel"}
            </button>
          </form>

          <div className="mt-6 grid grid-cols-3 gap-3 text-xs">
            <div className="bg-green-50 border border-green-200 text-green-700 rounded-xl p-3 text-center font-semibold">
              API Online
            </div>
            <div className="bg-green-50 border border-green-200 text-green-700 rounded-xl p-3 text-center font-semibold">
              BD Online
            </div>
            <div className="bg-green-50 border border-green-200 text-green-700 rounded-xl p-3 text-center font-semibold">
              MQTT Activo
            </div>
          </div>

          <div className="mt-6 bg-slate-50 rounded-2xl p-4 text-sm text-slate-600 border border-slate-200">
            <p className="font-semibold text-slate-800 mb-1">
              Usuarios de prueba:
            </p>
            <p>
              Admin: <strong>credenciales configuradas por el administrador</strong>
            </p>
            <p>
              Usuario: <strong>credenciales configuradas por el administrador</strong>
            </p>
          </div>

          <p className="text-xs text-slate-400 text-center mt-6">
            {PRODUCTO_NOMBRE} · {PRODUCTO_VERSION}
          </p>
        </section>
      </div>
    </div>
  );
}

function evaluarEstadoSonda(ultimaMedicion, heartbeat = null, frecuenciaMedicionMin = 20) {
  if (heartbeat) {
    return {
      activa: Boolean(heartbeat.activa),
      estado: heartbeat.estado || (heartbeat.activa ? "Activa" : "Inactiva"),
      mensaje:
        heartbeat.mensaje ||
        (heartbeat.activa
          ? "La sonda está enviando señales de vida."
          : "No se reciben señales recientes de la sonda."),
      ultimaSenal: heartbeat.ultima_senal || null,
      minutosDesdeUltimaSenal: heartbeat.minutos_desde_ultima_senal ?? null,
      fuente: "heartbeat",
    };
  }

  if (!ultimaMedicion) {
    return {
      activa: false,
      estado: "Inactiva",
      mensaje: "No se recibió información reciente de la sonda.",
      fuente: "medicion",
    };
  }

  const fechaMedicion = new Date(ultimaMedicion);
  const ahora = new Date();

  if (isNaN(fechaMedicion.getTime())) {
    return {
      activa: false,
      estado: "Sin datos",
      mensaje: "La fecha de la última medición no es válida.",
      fuente: "medicion",
    };
  }

  const diferenciaMinutos = (ahora - fechaMedicion) / 1000 / 60;
  const limiteInactividadMin = Math.max(45, Number(frecuenciaMedicionMin || 20) * 2.5);

  if (diferenciaMinutos <= limiteInactividadMin) {
    return {
      activa: true,
      estado: "Activa",
      mensaje: `Última medición recibida hace ${Math.max(0, Math.round(diferenciaMinutos))} minutos.`,
      fuente: "medicion",
    };
  }

  return {
    activa: false,
    estado: "Inactiva",
    mensaje: `No se reciben datos recientes. Última medición hace ${Math.round(diferenciaMinutos)} minutos. Límite de inactividad: ${Math.round(limiteInactividadMin)} minutos.`,
    fuente: "medicion",
  };
}


function evaluarMetrica(
  tipo,
  valor,
  sondaActiva = true,
  parametros = PARAMETROS_CUMPLIMIENTO_DEFAULT,
  configuracionSonda = CONFIGURACION_SONDA_DEFAULT
) {
  if (!sondaActiva) return "Sin datos";
  if (valor === null || valor === undefined || valor === "") return "Sin datos";

  const numero = Number(valor);
  if (Number.isNaN(numero)) return "Sin datos";

  if (tipo === "latencia") {
    return estadoATT(numero <= Number(parametros.latenciaMaximaMs));
  }

  if (tipo === "jitter") {
    return estadoATT(numero <= Number(parametros.jitterMaximoMs));
  }

  if (tipo === "perdida") {
    return estadoATT(numero <= Number(parametros.perdidaMaximaPct));
  }

  if (tipo === "descarga") {
    const cvb = calcularCvb(numero, configuracionSonda);
    return estadoATT(cvb >= Number(parametros.cvbMinimoPct), cvb !== null);
  }

  if (tipo === "subida") {
    const cvs = calcularCvs(numero, configuracionSonda);
    return estadoATT(cvs >= Number(parametros.cvsMinimoPct), cvs !== null);
  }

  if (tipo === "tes") {
    return estadoATT(numero <= Number(parametros.tesMaximoMs || 200));
  }

  if (tipo === "tees") {
    return estadoATT(numero >= Number(parametros.teesMinimoPct || 97));
  }

  return "Sin datos";
}


function calcularCumplimiento(resumen, parametros, sondaActiva = true, configuracionSonda = CONFIGURACION_SONDA_DEFAULT) {
  if (!sondaActiva || !resumen) {
    return {
      estado: "Sin datos",
      descripcion: "No hay información reciente de la sonda para evaluar indicadores normativos.",
      cumple: 0,
      noCumple: 0,
      sinDatos: 8,
      criterios: [],
    };
  }

  const cvb = calcularCvb(resumen.descarga_mbps, configuracionSonda);
  const cvs = calcularCvs(resumen.subida_mbps, configuracionSonda);

  const criterios = [
    {
      nombre: "LAT",
      descripcion: "Latencia",
      valor: Number(resumen.latencia_ms),
      unidad: "ms",
      referencia: `≤ ${parametros.latenciaMaximaMs} ms`,
      estado: estadoATT(Number(resumen.latencia_ms) <= Number(parametros.latenciaMaximaMs), resumen.latencia_ms !== null && resumen.latencia_ms !== undefined),
    },
    {
      nombre: "JIT",
      descripcion: "Jitter",
      valor: Number(resumen.jitter_ms),
      unidad: "ms",
      referencia: `≤ ${parametros.jitterMaximoMs} ms`,
      estado: estadoATT(Number(resumen.jitter_ms) <= Number(parametros.jitterMaximoMs), resumen.jitter_ms !== null && resumen.jitter_ms !== undefined),
    },
    {
      nombre: "PP",
      descripcion: "Pérdida de paquetes",
      valor: Number(resumen.perdida_paquetes),
      unidad: "%",
      referencia: `≤ ${parametros.perdidaMaximaPct} %`,
      estado: estadoATT(Number(resumen.perdida_paquetes) <= Number(parametros.perdidaMaximaPct), resumen.perdida_paquetes !== null && resumen.perdida_paquetes !== undefined),
    },
    {
      nombre: "CVB",
      descripcion: "Cumplimiento velocidad bajada",
      valor: cvb,
      unidad: "%",
      referencia: `≥ ${parametros.cvbMinimoPct} %`,
      estado: estadoATT(cvb >= Number(parametros.cvbMinimoPct), cvb !== null),
    },
    {
      nombre: "CVS",
      descripcion: "Cumplimiento velocidad subida",
      valor: cvs,
      unidad: "%",
      referencia: `≥ ${parametros.cvsMinimoPct} %`,
      estado: estadoATT(cvs >= Number(parametros.cvsMinimoPct), cvs !== null),
    },
    {
      nombre: "TES",
      descripcion: "Tiempo establecimiento TCP",
      valor: Number(resumen.tes_ms),
      unidad: "ms",
      referencia: `≤ ${parametros.tesMaximoMs} ms`,
      estado: estadoATT(Number(resumen.tes_ms) <= Number(parametros.tesMaximoMs), resumen.tes_ms !== null && resumen.tes_ms !== undefined),
    },
    {
      nombre: "TEES",
      descripcion: "Éxito establecimiento TCP",
      valor: Number(resumen.tees_pct),
      unidad: "%",
      referencia: `≥ ${parametros.teesMinimoPct} %`,
      estado: estadoATT(Number(resumen.tees_pct) >= Number(parametros.teesMinimoPct), resumen.tees_pct !== null && resumen.tees_pct !== undefined),
    },
    {
      nombre: "PSC",
      descripcion: "Sesiones caídas",
      valor: null,
      unidad: "%",
      referencia: "≤ 2 %",
      estado: "Sin datos",
    },
  ];

  const cumple = criterios.filter((c) => c.estado === "Cumple").length;
  const noCumple = criterios.filter((c) => c.estado === "No cumple").length;
  const sinDatos = criterios.filter((c) => c.estado === "Sin datos").length;

  let estado = "Cumple";
  if (noCumple > 0) estado = "No cumple";
  else if (sinDatos > 0) estado = "Parcial";
  if (cumple === 0 && noCumple === 0) estado = "Sin datos";

  const evaluados = cumple + noCumple;

  return {
    estado,
    cumple,
    noCumple,
    sinDatos,
    criterios,
    descripcion: `Evaluación según RAR 700/2025: ${cumple} cumplen, ${noCumple} no cumplen y ${sinDatos} quedan sin datos. Indicadores evaluados: ${evaluados}/8.`,
  };
}


function generarAnalisis(resumen, parametros, configuracionSonda = CONFIGURACION_SONDA_DEFAULT) {
  const evaluacion = calcularCumplimiento(resumen, parametros, true, configuracionSonda);
  const criteriosNoCumplen = evaluacion.criterios
    .filter((c) => c.estado === "No cumple")
    .map((c) => c.nombre);

  if (evaluacion.noCumple === 0) {
    return {
      estado: evaluacion.estado,
      colorContenedor: evaluacion.estado === "Parcial" ? "bg-yellow-50 border-yellow-200" : "bg-green-50 border-green-200",
      colorTitulo: evaluacion.estado === "Parcial" ? "text-yellow-900" : "text-green-900",
      colorTexto: evaluacion.estado === "Parcial" ? "text-yellow-700" : "text-green-700",
      texto:
        evaluacion.estado === "Parcial"
          ? "La medición cumple los indicadores disponibles, pero existen parámetros no evaluados por falta de datos."
          : "La medición cumple los indicadores normativos evaluados según RAR 700/2025.",
      detalle: evaluacion.descripcion,
      recomendacion:
        "Se recomienda mantener la medición periódica cada 20 minutos y completar los indicadores no implementados, especialmente PSC si se cuenta con información del operador.",
    };
  }

  return {
    estado: "No cumple",
    colorContenedor: "bg-red-50 border-red-200",
    colorTitulo: "text-red-900",
    colorTexto: "text-red-700",
    texto: `La medición presenta incumplimiento en los indicadores: ${criteriosNoCumplen.join(", ")}.`,
    detalle: evaluacion.descripcion,
    recomendacion:
      "Se recomienda revisar las condiciones del enlace, repetir las mediciones en las ventanas definidas y contrastar los resultados con el proveedor.",
  };
}

function generarAlertas(resumen, estadoSonda, parametros, configuracionSonda = CONFIGURACION_SONDA_DEFAULT) {
  const alertas = [];

  if (!estadoSonda.activa) {
    alertas.push({
      tipo: "critica",
      titulo: "Sonda sin datos recientes",
      mensaje:
        "La sonda no registra mediciones recientes. Verificar alimentación eléctrica, conexión de red y ejecución del script de medición.",
    });

    return alertas;
  }

  const evaluacion = calcularCumplimiento(resumen, parametros, true, configuracionSonda);
  const incumplidos = evaluacion.criterios.filter((c) => c.estado === "No cumple");

  incumplidos.forEach((criterio) => {
    alertas.push({
      tipo: "critica",
      titulo: `${criterio.nombre} fuera de umbral`,
      mensaje: `${criterio.descripcion}: valor medido ${formatearNumero(criterio.valor, 2)} ${criterio.unidad}. Referencia RAR 700/2025: ${criterio.referencia}.`,
    });
  });

  if (alertas.length === 0) {
    alertas.push({
      tipo: evaluacion.estado === "Parcial" ? "advertencia" : "ok",
      titulo: evaluacion.estado === "Parcial" ? "Evaluación parcial" : "Sin alertas normativas",
      mensaje:
        evaluacion.estado === "Parcial"
          ? "No se detectan incumplimientos en los indicadores disponibles, pero existen indicadores sin datos suficientes."
          : "No se detectan incumplimientos en los indicadores evaluados según RAR 700/2025.",
    });
  }

  return alertas;
}

function AlertaItem({ alerta }) {
  const estilos = {
    critica: {
      contenedor: "bg-red-50 border-red-200",
      icono: "text-red-700",
      titulo: "text-red-900",
      texto: "text-red-700",
      icon: <AlertTriangle size={22} />,
    },
    advertencia: {
      contenedor: "bg-yellow-50 border-yellow-200",
      icono: "text-yellow-700",
      titulo: "text-yellow-900",
      texto: "text-yellow-700",
      icon: <AlertTriangle size={22} />,
    },
    ok: {
      contenedor: "bg-green-50 border-green-200",
      icono: "text-green-700",
      titulo: "text-green-900",
      texto: "text-green-700",
      icon: <CheckCircle size={22} />,
    },
    info: {
      contenedor: "bg-blue-50 border-blue-200",
      icono: "text-blue-700",
      titulo: "text-blue-900",
      texto: "text-blue-700",
      icon: <Info size={22} />,
    },
  };

  const estilo = estilos[alerta.tipo] || estilos.info;

  return (
    <div className={`${estilo.contenedor} border rounded-xl p-4`}>
      <div className="flex items-start gap-3">
        <div className={estilo.icono}>{estilo.icon}</div>
        <div>
          <h3 className={`font-bold ${estilo.titulo}`}>{alerta.titulo}</h3>
          <p className={`text-sm mt-1 leading-6 ${estilo.texto}`}>
            {alerta.mensaje}
          </p>
        </div>
      </div>
    </div>
  );
}

function CumplimientoCard({ cumplimiento }) {
  const estilo = obtenerEstiloEstado(cumplimiento.estado);

  return (
    <section className={`rounded-2xl border p-6 shadow-sm ${estilo.bg} ${estilo.border}`}>
      <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-5">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <div className="bg-white/80 rounded-xl p-3 shadow-sm shrink-0">
              <BarChart3 className={estilo.text} size={28} />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                Evaluación normativa
              </p>
              <h2 className={`text-2xl font-bold mt-1 ${estilo.text}`}>
                {cumplimiento.estado}
              </h2>
            </div>
          </div>

          <p className="text-sm text-slate-700 mt-4 leading-6 max-w-3xl">
            {cumplimiento.descripcion}
          </p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          <span className="bg-white/80 border border-white rounded-xl px-3 py-2 text-sm">
            <span className="text-slate-500">Cumple</span>{" "}
            <strong className="text-green-700">{cumplimiento.cumple}</strong>
          </span>
          <span className="bg-white/80 border border-white rounded-xl px-3 py-2 text-sm">
            <span className="text-slate-500">No cumple</span>{" "}
            <strong className="text-red-700">{cumplimiento.noCumple}</strong>
          </span>
          <span className="bg-white/80 border border-white rounded-xl px-3 py-2 text-sm">
            <span className="text-slate-500">Sin datos</span>{" "}
            <strong className="text-slate-700">{cumplimiento.sinDatos}</strong>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
        {cumplimiento.criterios.map((criterio) => (
          <div
            key={criterio.nombre}
            className="flex items-center justify-between gap-3 bg-white/80 border border-white rounded-xl px-4 py-3 min-w-0"
          >
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-800">{criterio.nombre}</p>
              <p className="text-[11px] text-slate-500 truncate">{criterio.referencia}</p>
            </div>
            <div className="shrink-0">
              <Semaforo estado={criterio.estado} label={criterio.estado} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function ParametrosCumplimientoPanel({ parametros }) {
  const resumenParametros = [
    { etiqueta: "Normativa", valor: parametros.normativa },
    { etiqueta: "Categoría", valor: `${parametros.categoriaServicio} - ${parametros.claseServicio}` },
    { etiqueta: "LAT", valor: `≤ ${formatearNumero(parametros.latenciaMaximaMs)} ms` },
    { etiqueta: "JIT", valor: `≤ ${formatearNumero(parametros.jitterMaximoMs)} ms` },
    { etiqueta: "PP", valor: `≤ ${formatearNumero(parametros.perdidaMaximaPct)} %` },
    { etiqueta: "TES", valor: `≤ ${formatearNumero(parametros.tesMaximoMs)} ms` },
    { etiqueta: "TEES", valor: `≥ ${formatearNumero(parametros.teesMinimoPct)} %` },
    { etiqueta: "CVB", valor: `≥ ${formatearNumero(parametros.cvbMinimoPct)} %` },
    { etiqueta: "CVS", valor: `≥ ${formatearNumero(parametros.cvsMinimoPct)} %` },
    { etiqueta: "Frecuencia", valor: `${parametros.frecuenciaMedicionMin} min` },
  ];

  return (
    <section className="bg-white rounded-2xl shadow-md p-6 mb-8 border border-slate-100">
      <div className="flex items-start gap-3 mb-6">
        <div className="bg-blue-50 text-blue-700 p-3 rounded-xl">
          <Shield />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-800">
            Umbrales normativos · RAR 700/2025
          </h2>
          <p className="text-sm text-slate-500 mt-1 leading-6 max-w-3xl">
            Los parámetros de evaluación no son configurables. El sistema compara las mediciones contra umbrales fijos para Acceso Alámbrico Fijo (AAF), clase 3AAF. La configuración queda limitada al plan contratado y datos de la sonda.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {resumenParametros.map((item) => (
          <div key={item.etiqueta} className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
            <p className="text-xs uppercase tracking-wide text-slate-500 font-semibold">{item.etiqueta}</p>
            <p className="text-base font-bold text-slate-800 mt-2">{item.valor || "-"}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function ConfiguracionSondaPanel({
  configuracionSonda,
  setConfiguracionSonda,
}) {
  const configuracion = configuracionSonda || CONFIGURACION_SONDA_DEFAULT;
  const [formulario, setFormulario] = useState(configuracion);
  const [modalAbierto, setModalAbierto] = useState(false);
  const [mensaje, setMensaje] = useState("");

  useEffect(() => {
    setFormulario(configuracion);
  }, [configuracion]);

  const actualizarCampo = (campo, valor) => {
    setFormulario((actual) => ({
      ...actual,
      [campo]: valor,
    }));
  };

  const abrirModal = () => {
    setFormulario(configuracion);
    setMensaje("");
    setModalAbierto(true);
  };

  const cerrarModal = () => {
    setFormulario(configuracion);
    setModalAbierto(false);
  };

  const guardar = async (e) => {
    e.preventDefault();

    const nuevaConfiguracion = limpiarConfiguracionSonda({
      ...configuracion,
      ...formulario,
      frecuenciaMedicionMin: Number(
        formulario.frecuenciaMedicionMin || configuracion.frecuenciaMedicionMin || 20
      ),
    });

    setConfiguracionSonda(nuevaConfiguracion);
    guardarConfiguracionSonda(nuevaConfiguracion);

    const guardadoRemoto = await guardarConfiguracionRemota(
      "sonda-plan",
      nuevaConfiguracion
    );

    setMensaje(
      guardadoRemoto
        ? "Configuración operativa guardada correctamente."
        : "La configuración quedó guardada localmente, pero no pudo sincronizarse con la API."
    );

    if (guardadoRemoto) {
      setTimeout(() => {
        setModalAbierto(false);
        setMensaje("");
      }, 900);
    }
  };

  return (
    <>
      <section className="bg-white rounded-2xl shadow-sm p-6 border border-slate-200">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="flex items-start gap-3">
            <div className="bg-indigo-50 text-indigo-700 p-3 rounded-xl">
              <SlidersHorizontal />
            </div>

            <div>
              <p className="text-xs uppercase tracking-wider font-semibold text-indigo-700">
                Configuración operativa
              </p>

              <h2 className="text-xl font-bold text-slate-800 mt-1">
                Sonda {configuracion.sonda || "sin identificar"}
              </h2>

              <p className="text-sm text-slate-500 mt-2 leading-6 max-w-2xl">
                La ubicación, responsable y velocidades contratadas se administran
                desde Perfiles de medición. Aquí quedan únicamente los parámetros propios de la sonda.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={abrirModal}
            className="bg-indigo-700 hover:bg-indigo-800 text-white px-5 py-3 rounded-xl font-semibold flex items-center justify-center gap-2 shadow-sm"
          >
            <SlidersHorizontal size={18} />
            Configurar sonda
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6">
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
            <p className="text-xs uppercase tracking-wide text-slate-500 font-semibold">
              Identificador
            </p>
            <p className="text-lg font-bold text-slate-800 mt-2">
              {configuracion.sonda || "-"}
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
            <p className="text-xs uppercase tracking-wide text-slate-500 font-semibold">
              Frecuencia
            </p>
            <p className="text-lg font-bold text-slate-800 mt-2">
              Cada {formatearNumero(configuracion.frecuenciaMedicionMin, 0)} min
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
            <p className="text-xs uppercase tracking-wide text-slate-500 font-semibold">
              Método de velocidad
            </p>
            <p className="text-lg font-bold text-slate-800 mt-2">
              iperf3 · TCP multi-stream
            </p>
          </div>
        </div>
      </section>

      {modalAbierto && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-wider font-semibold text-indigo-700">
                  Configuración de sonda
                </p>
                <h2 className="text-2xl font-bold text-slate-900 mt-1">
                  Parámetros operativos
                </h2>
              </div>

              <button
                type="button"
                onClick={cerrarModal}
                className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
              >
                ×
              </button>
            </div>

            <form onSubmit={guardar} className="p-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Identificador de sonda
                  </label>
                  <input
                    type="text"
                    value={formulario.sonda || ""}
                    onChange={(e) => actualizarCampo("sonda", e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-indigo-600"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Frecuencia de medición
                  </label>
                  <div className="w-full border border-slate-200 bg-slate-50 rounded-xl px-4 py-3 text-slate-700 font-semibold">
                    20 minutos
                  </div>
                  <p className="text-xs text-slate-500 mt-2">
                    Se mantiene fija según la configuración normativa del sistema.
                  </p>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Método de prueba de velocidad
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                      <p className="text-xs text-slate-500">Herramienta</p>
                      <p className="font-bold text-slate-800 mt-1">iperf3</p>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                      <p className="text-xs text-slate-500">Transporte</p>
                      <p className="font-bold text-slate-800 mt-1">TCP multi-stream</p>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                      <p className="text-xs text-slate-500">Servidor</p>
                      <p className="font-bold text-slate-800 mt-1">AWS · puerto 5201</p>
                    </div>
                  </div>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Observaciones de la sonda
                  </label>
                  <textarea
                    rows="3"
                    value={formulario.observaciones || ""}
                    onChange={(e) => actualizarCampo("observaciones", e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-indigo-600"
                    placeholder="Notas técnicas sobre esta unidad física..."
                  />
                </div>
              </div>

              {mensaje && (
                <div className="mt-5 bg-green-50 border border-green-200 text-green-700 rounded-xl px-4 py-3 text-sm font-semibold">
                  {mensaje}
                </div>
              )}

              <div className="flex justify-end gap-3 mt-6 pt-5 border-t border-slate-200">
                <button
                  type="button"
                  onClick={cerrarModal}
                  className="px-5 py-3 rounded-xl border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50"
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  className="bg-indigo-700 hover:bg-indigo-800 text-white px-5 py-3 rounded-xl font-semibold flex items-center gap-2"
                >
                  <Save size={18} />
                  Guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

function formatearFechaPerfil(fechaIso) {
  if (!fechaIso) return "-";
  const fecha = new Date(fechaIso);
  if (Number.isNaN(fecha.getTime())) return fechaIso;
  return fecha.toLocaleString();
}

const PERFIL_FORM_DEFAULT = {
  nombre: "",
  responsable: "",
  sonda: "raspi01",
  ubicacion: "",
  direccionReferencia: "",
  planDescargaMbps: 100,
  planSubidaMbps: 100,
  tecnologiaAcceso: "Fibra óptica",
  observaciones: "",
  activar: true,
};

function PerfilesMedicionPanel({
  perfiles,
  sondasDisponibles,
  token,
  esAdmin,
  onRecargar,
}) {
  const [modalAbierto, setModalAbierto] = useState(false);
  const [perfilEditando, setPerfilEditando] = useState(null);
  const [formulario, setFormulario] = useState(PERFIL_FORM_DEFAULT);
  const [mensaje, setMensaje] = useState("");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);

  const abrirNuevo = () => {
    setPerfilEditando(null);
    setFormulario({
      ...PERFIL_FORM_DEFAULT,
      sonda: sondasDisponibles?.[0]?.id || "raspi01",
    });
    setMensaje("");
    setError("");
    setModalAbierto(true);
  };

  const abrirEditar = (perfil) => {
    setPerfilEditando(perfil);
    setFormulario({
      nombre: perfil.nombre || "",
      responsable: perfil.responsable || "",
      sonda: perfil.sonda || "raspi01",
      ubicacion: perfil.ubicacion || "",
      direccionReferencia: perfil.direccionReferencia || "",
      planDescargaMbps: perfil.planDescargaMbps ?? 0,
      planSubidaMbps: perfil.planSubidaMbps ?? 0,
      tecnologiaAcceso: perfil.tecnologiaAcceso || "No definido",
      observaciones: perfil.observaciones || "",
      activar: Boolean(perfil.activo),
    });
    setMensaje("");
    setError("");
    setModalAbierto(true);
  };

  const actualizarCampo = (campo, valor) => {
    setFormulario((actual) => ({
      ...actual,
      [campo]: valor,
    }));
  };

  const guardar = async (e) => {
    e.preventDefault();
    setGuardando(true);
    setError("");
    setMensaje("");

    const payload = {
      ...formulario,
      planDescargaMbps: Number(formulario.planDescargaMbps || 0),
      planSubidaMbps: Number(formulario.planSubidaMbps || 0),
    };

    try {
      const headers = { Authorization: `Bearer ${token}` };

      if (perfilEditando) {
        const { activar, ...datosEdicion } = payload;
        await axios.put(
          `${API_URL}/perfiles/${perfilEditando.id}`,
          datosEdicion,
          { headers }
        );
        setMensaje("Perfil actualizado correctamente.");
      } else {
        await axios.post(`${API_URL}/perfiles`, payload, { headers });
        setMensaje(
          payload.activar
            ? "Perfil creado y activado correctamente."
            : "Perfil creado correctamente."
        );
      }

      await onRecargar?.();

      setTimeout(() => {
        setModalAbierto(false);
        setMensaje("");
      }, 800);
    } catch (err) {
      setError(
        err.response?.data?.detail ||
          "No se pudo guardar el perfil de medición."
      );
    } finally {
      setGuardando(false);
    }
  };

  const cambiarEstado = async (perfil, accion) => {
    setError("");
    setMensaje("");

    try {
      await axios.post(
        `${API_URL}/perfiles/${perfil.id}/${accion}`,
        {},
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      setMensaje(
        accion === "activar"
          ? `Perfil "${perfil.nombre}" activado.`
          : `Perfil "${perfil.nombre}" finalizado.`
      );

      await onRecargar?.();
      setTimeout(() => setMensaje(""), 2500);
    } catch (err) {
      setError(
        err.response?.data?.detail ||
          `No se pudo ${accion} el perfil.`
      );
    }
  };

  return (
    <div>
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-6">
        <div>
          <p className="text-xs uppercase tracking-wider font-semibold text-blue-700">
            Campañas de medición
          </p>
          <h2 className="text-2xl font-bold text-slate-900 mt-1">
            Perfiles de medición
          </h2>
          <p className="text-sm text-slate-500 mt-2 max-w-3xl leading-6">
            Cada perfil identifica dónde está instalada una sonda, quién es responsable
            del punto de prueba y qué servicio de internet se está evaluando. Una sonda
            solo puede tener un perfil activo a la vez.
          </p>
        </div>

        {esAdmin && (
          <button
            type="button"
            onClick={abrirNuevo}
            className="bg-blue-700 hover:bg-blue-800 text-white px-5 py-3 rounded-xl font-semibold shadow-sm"
          >
            + Nuevo perfil
          </button>
        )}
      </div>

      {mensaje && (
        <div className="mb-5 bg-green-50 border border-green-200 text-green-700 rounded-xl px-4 py-3 text-sm font-semibold">
          {mensaje}
        </div>
      )}

      {error && (
        <div className="mb-5 bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm font-semibold">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {perfiles.length === 0 ? (
          <div className="xl:col-span-2 bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-500">
            Todavía no existen perfiles de medición.
          </div>
        ) : (
          perfiles.map((perfil) => (
            <article
              key={perfil.id}
              className={`bg-white rounded-2xl border shadow-sm p-6 ${
                perfil.activo
                  ? "border-green-300 ring-1 ring-green-100"
                  : "border-slate-200"
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-xl font-bold text-slate-900">
                      {perfil.nombre}
                    </h3>

                    <span
                      className={`text-xs font-bold px-3 py-1 rounded-full border ${
                        perfil.activo
                          ? "bg-green-50 text-green-700 border-green-200"
                          : perfil.estado === "Preparado"
                          ? "bg-blue-50 text-blue-700 border-blue-200"
                          : "bg-slate-100 text-slate-600 border-slate-200"
                      }`}
                    >
                      {perfil.activo ? "ACTIVO" : perfil.estado || "Finalizado"}
                    </span>
                  </div>

                  <p className="text-sm text-slate-500 mt-1">
                    {perfil.id}
                  </p>
                </div>

                {esAdmin && (
                  <button
                    type="button"
                    onClick={() => abrirEditar(perfil)}
                    className="text-sm font-semibold text-blue-700 hover:text-blue-900"
                  >
                    Editar
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4 mt-6">
                <div>
                  <p className="text-xs text-slate-500 uppercase font-semibold">
                    Sonda
                  </p>
                  <p className="font-bold text-slate-800 mt-1">
                    {perfil.sonda || "-"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-slate-500 uppercase font-semibold">
                    Responsable
                  </p>
                  <p className="font-bold text-slate-800 mt-1">
                    {perfil.responsable || "-"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-slate-500 uppercase font-semibold">
                    Ubicación
                  </p>
                  <p className="font-bold text-slate-800 mt-1">
                    {perfil.ubicacion || "-"}
                  </p>
                </div>


                <div>
                  <p className="text-xs text-slate-500 uppercase font-semibold">
                    Plan contratado
                  </p>
                  <p className="font-bold text-slate-800 mt-1">
                    ↓ {formatearNumero(perfil.planDescargaMbps)} / ↑{" "}
                    {formatearNumero(perfil.planSubidaMbps)} Mbps
                  </p>
                </div>

                <div>
                  <p className="text-xs text-slate-500 uppercase font-semibold">
                    Tecnología
                  </p>
                  <p className="font-bold text-slate-800 mt-1">
                    {perfil.tecnologiaAcceso || "-"}
                  </p>
                </div>
              </div>

              <div className="mt-5 bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm text-slate-600">
                <p>
                  <strong>Inicio:</strong> {formatearFechaPerfil(perfil.fechaInicioUtc)}
                </p>
                <p className="mt-1">
                  <strong>Fin:</strong>{" "}
                  {perfil.activo ? "En curso" : formatearFechaPerfil(perfil.fechaFinUtc)}
                </p>
              </div>

              {perfil.observaciones && (
                <p className="text-sm text-slate-500 mt-4 leading-6">
                  {perfil.observaciones}
                </p>
              )}

              {esAdmin && (
                <div className="flex flex-wrap gap-3 mt-5">
                  {!perfil.activo && perfil.estado === "Preparado" && (
                    <button
                      type="button"
                      onClick={() => cambiarEstado(perfil, "activar")}
                      className="bg-green-600 hover:bg-green-700 text-white px-4 py-2.5 rounded-xl text-sm font-semibold"
                    >
                      Activar perfil
                    </button>
                  )}

                  {perfil.activo && (
                    <button
                      type="button"
                      onClick={() => cambiarEstado(perfil, "finalizar")}
                      className="bg-slate-800 hover:bg-slate-900 text-white px-4 py-2.5 rounded-xl text-sm font-semibold"
                    >
                      Finalizar perfil
                    </button>
                  )}
                </div>
              )}
            </article>
          ))
        )}
      </div>

      {modalAbierto && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-3xl shadow-2xl border border-slate-200">
            <div className="sticky top-0 bg-white z-10 px-6 py-5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-wider font-semibold text-blue-700">
                  {perfilEditando ? "Editar perfil" : "Nuevo perfil"}
                </p>
                <h2 className="text-2xl font-bold text-slate-900 mt-1">
                  {perfilEditando
                    ? perfilEditando.nombre
                    : "Crear perfil de medición"}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setModalAbierto(false)}
                className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
              >
                ×
              </button>
            </div>

            <form onSubmit={guardar} className="p-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Nombre del perfil
                  </label>
                  <input
                    type="text"
                    value={formulario.nombre}
                    onChange={(e) => actualizarCampo("nombre", e.target.value)}
                    placeholder="Ej. Casa Juan"
                    className="w-full border border-slate-300 rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-blue-600"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Responsable / persona asignada
                  </label>
                  <input
                    type="text"
                    value={formulario.responsable}
                    onChange={(e) =>
                      actualizarCampo("responsable", e.target.value)
                    }
                    placeholder="Ej. Juan Pérez"
                    className="w-full border border-slate-300 rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Sonda asignada
                  </label>
                  <select
                    value={formulario.sonda}
                    onChange={(e) => actualizarCampo("sonda", e.target.value)}
                    disabled={Boolean(perfilEditando?.activo)}
                    className="w-full border border-slate-300 rounded-xl px-4 py-3 bg-white outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100"
                  >
                    {sondasDisponibles.map((sonda) => (
                      <option key={sonda.id} value={sonda.id}>
                        {sonda.id} - {sonda.nombre || "Sin nombre"}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Ubicación
                  </label>
                  <input
                    type="text"
                    value={formulario.ubicacion}
                    onChange={(e) => actualizarCampo("ubicacion", e.target.value)}
                    placeholder="Ej. Sopocachi, La Paz"
                    className="w-full border border-slate-300 rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-blue-600"
                    required
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Dirección o referencia
                  </label>
                  <input
                    type="text"
                    value={formulario.direccionReferencia}
                    onChange={(e) =>
                      actualizarCampo("direccionReferencia", e.target.value)
                    }
                    placeholder="Zona, calle, edificio o referencia de instalación"
                    className="w-full border border-slate-300 rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>


                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Tecnología de acceso
                  </label>
                  <select
                    value={formulario.tecnologiaAcceso}
                    onChange={(e) =>
                      actualizarCampo("tecnologiaAcceso", e.target.value)
                    }
                    className="w-full border border-slate-300 rounded-xl px-4 py-3 bg-white outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option>Fibra óptica</option>
                    <option>HFC / Cable módem</option>
                    <option>ADSL</option>
                    <option>Radioenlace</option>
                    <option>LTE / 4G</option>
                    <option>5G</option>
                    <option>No definido</option>
                    <option>Otro</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Plan de descarga
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={formulario.planDescargaMbps}
                      onChange={(e) =>
                        actualizarCampo("planDescargaMbps", e.target.value)
                      }
                      className="w-full border border-slate-300 rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-blue-600"
                      required
                    />
                    <span className="text-sm font-semibold text-slate-500">
                      Mbps
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Plan de subida
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={formulario.planSubidaMbps}
                      onChange={(e) =>
                        actualizarCampo("planSubidaMbps", e.target.value)
                      }
                      className="w-full border border-slate-300 rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-blue-600"
                      required
                    />
                    <span className="text-sm font-semibold text-slate-500">
                      Mbps
                    </span>
                  </div>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Observaciones
                  </label>
                  <textarea
                    rows="3"
                    value={formulario.observaciones}
                    onChange={(e) =>
                      actualizarCampo("observaciones", e.target.value)
                    }
                    className="w-full border border-slate-300 rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-blue-600"
                    placeholder="Condiciones del punto de instalación, notas de entrega, etc."
                  />
                </div>

                {!perfilEditando && (
                  <label className="md:col-span-2 flex items-start gap-3 bg-blue-50 border border-blue-200 rounded-xl p-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(formulario.activar)}
                      onChange={(e) =>
                        actualizarCampo("activar", e.target.checked)
                      }
                      className="mt-1"
                    />
                    <span>
                      <span className="font-bold text-blue-900">
                        Activar inmediatamente
                      </span>
                      <span className="block text-sm text-blue-700 mt-1">
                        Si esta sonda ya tiene otro perfil activo, el sistema lo finalizará
                        automáticamente al comenzar este nuevo perfil.
                      </span>
                    </span>
                  </label>
                )}
              </div>

              {error && (
                <div className="mt-5 bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm font-semibold">
                  {error}
                </div>
              )}

              {mensaje && (
                <div className="mt-5 bg-green-50 border border-green-200 text-green-700 rounded-xl px-4 py-3 text-sm font-semibold">
                  {mensaje}
                </div>
              )}

              <div className="flex justify-end gap-3 mt-6 pt-5 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalAbierto(false)}
                  className="px-5 py-3 rounded-xl border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50"
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  disabled={guardando}
                  className="bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 text-white px-5 py-3 rounded-xl font-semibold"
                >
                  {guardando ? "Guardando..." : "Guardar perfil"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}


function ComparacionVelocidadPanel({ token, sondaSeleccionada }) {
  const [datos, setDatos] = useState({ ultima: null, historico: [] });
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  const cargarComparacion = async () => {
    setCargando(true);
    setError("");
    try {
      const endpoint =
        sondaSeleccionada && sondaSeleccionada !== "todas"
          ? `${API_URL}/metricas/comparacion/${sondaSeleccionada}?limite=30`
          : `${API_URL}/metricas/comparacion?limite=30`;

      const res = await axios.get(endpoint, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setDatos({
        ultima: res.data?.ultima || null,
        historico: res.data?.historico || [],
      });
    } catch (err) {
      setError(
        err.response?.data?.detail ||
          "No se pudo cargar la comparación de velocidad."
      );
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargarComparacion();
    const id = setInterval(cargarComparacion, INTERVALO_ACTUALIZACION_MS);
    return () => clearInterval(id);
  }, [token, sondaSeleccionada]);

  const ultima = datos.ultima || {};
  const mbps = (v) =>
    v === null || v === undefined ? "—" : `${formatearNumero(v)} Mbps`;
  const pct = (v) =>
    v === null || v === undefined ? "—" : `${formatearNumero(v)}%`;

  if (cargando && !datos.ultima) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-500">
        Cargando comparación de velocidad...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4">
          {error}
        </div>
      )}

      <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5">
          <div>
            <p className="text-xs uppercase tracking-wider font-semibold text-blue-700">
              Metodologías de velocidad
            </p>
            <h2 className="text-2xl font-bold text-slate-900 mt-1">
              Ookla local vs. iperf3 Ohio
            </h2>
            <p className="text-sm text-slate-500 mt-2 max-w-3xl leading-6">
              Ookla usa el servidor local del proveedor detectado. iperf3 mide
              el rendimiento extremo a extremo contra el servidor Nexora en AWS Ohio.
            </p>
          </div>

          <button
            type="button"
            onClick={cargarComparacion}
            className="inline-flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white px-4 py-3 rounded-xl font-semibold"
          >
            <RefreshCw size={17} />
            Actualizar
          </button>
        </div>

        {datos.ultima ? (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mt-6">
              <div className="bg-blue-50 border border-blue-100 rounded-2xl p-5">
                <p className="text-xs uppercase font-bold text-blue-700">Ookla · Descarga</p>
                <p className="text-3xl font-bold text-slate-900 mt-2">{mbps(ultima.ookla_descarga_mbps)}</p>
              </div>
              <div className="bg-blue-50 border border-blue-100 rounded-2xl p-5">
                <p className="text-xs uppercase font-bold text-blue-700">Ookla · Subida</p>
                <p className="text-3xl font-bold text-slate-900 mt-2">{mbps(ultima.ookla_subida_mbps)}</p>
              </div>
              <div className="bg-amber-50 border border-amber-100 rounded-2xl p-5">
                <p className="text-xs uppercase font-bold text-amber-700">iperf3 · Descarga</p>
                <p className="text-3xl font-bold text-slate-900 mt-2">{mbps(ultima.iperf_descarga_mbps)}</p>
              </div>
              <div className="bg-amber-50 border border-amber-100 rounded-2xl p-5">
                <p className="text-xs uppercase font-bold text-amber-700">iperf3 · Subida</p>
                <p className="text-3xl font-bold text-slate-900 mt-2">{mbps(ultima.iperf_subida_mbps)}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mt-4">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                <p className="text-xs text-slate-500">Proveedor detectado</p>
                <p className="font-bold text-slate-800 mt-1">{ultima.proveedor || "Desconocido"}</p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                <p className="text-xs text-slate-500">Interfaz utilizada</p>
                <p className="font-bold text-slate-800 mt-1">
                  {ultima.tipo_conexion || "—"}{ultima.interfaz ? ` · ${ultima.interfaz}` : ""}
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                <p className="text-xs text-slate-500">Reducción descarga vs. Ookla</p>
                <p className="font-bold text-slate-800 mt-1">{pct(ultima.reduccion_descarga_pct)}</p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                <p className="text-xs text-slate-500">Reducción subida vs. Ookla</p>
                <p className="font-bold text-slate-800 mt-1">{pct(ultima.reduccion_subida_pct)}</p>
              </div>
            </div>

            <div className="mt-4 text-sm text-slate-500">
              Servidor Ookla: <strong>{ultima.ookla_server_name || "—"}</strong>
              {ultima.ookla_server_id ? ` · ID ${ultima.ookla_server_id}` : ""}
              {ultima.iperf_server ? ` · iperf3: ${ultima.iperf_server}` : ""}
            </div>
          </>
        ) : (
          <p className="text-slate-500 mt-6">Todavía no hay mediciones duales almacenadas.</p>
        )}
      </section>

      <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
        <h3 className="text-lg font-bold text-slate-900">Evolución de descarga</h3>
        <div className="h-80 mt-5">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={datos.historico}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="hora" />
              <YAxis />
              <Tooltip />
              <Line type="monotone" dataKey="ookla_descarga_mbps" name="Ookla descarga" stroke="#2563eb" strokeWidth={3} dot={false} connectNulls />
              <Line type="monotone" dataKey="iperf_descarga_mbps" name="iperf3 descarga" stroke="#d97706" strokeWidth={3} dot={false} connectNulls />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
        <h3 className="text-lg font-bold text-slate-900">Evolución de subida</h3>
        <div className="h-80 mt-5">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={datos.historico}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="hora" />
              <YAxis />
              <Tooltip />
              <Line type="monotone" dataKey="ookla_subida_mbps" name="Ookla subida" stroke="#2563eb" strokeWidth={3} dot={false} connectNulls />
              <Line type="monotone" dataKey="iperf_subida_mbps" name="iperf3 subida" stroke="#d97706" strokeWidth={3} dot={false} connectNulls />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}


function HistorialPanel({
  historico,
  perfiles,
  token,
  parametros,
  configuracionSonda,
}) {
  const [perfilSeleccionado, setPerfilSeleccionado] = useState("");
  const [historicoPerfil, setHistoricoPerfil] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const cargar = async () => {
      if (!perfilSeleccionado) {
        setHistoricoPerfil([]);
        setError("");
        return;
      }

      setCargando(true);
      setError("");

      try {
        const res = await axios.get(
          `${API_URL}/perfiles/${perfilSeleccionado}/metricas/historico?limite=500`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );

        setHistoricoPerfil(res.data.mediciones || []);
      } catch (err) {
        setHistoricoPerfil([]);
        setError(
          err.response?.data?.detail ||
            "No se pudo cargar el historial de este perfil."
        );
      } finally {
        setCargando(false);
      }
    };

    cargar();
  }, [perfilSeleccionado, token]);

  const perfilActual = perfiles.find(
    (perfil) => perfil.id === perfilSeleccionado
  );

  const datos = perfilSeleccionado ? historicoPerfil : historico;

  const proveedoresDetectados = [
    ...new Set(
      (datos || [])
        .map((item) => item?.proveedor)
        .filter(
          (valor) =>
            valor &&
            valor !== "desconocido" &&
            valor !== "desconocida"
        )
    ),
  ];

  const proveedorHistorial =
    proveedoresDetectados.length > 0
      ? proveedoresDetectados.join(", ")
      : "Sin datos";

  const configuracionEvaluacion = perfilActual
    ? {
        ...configuracionSonda,
        ubicacion: perfilActual.ubicacion,
        planDescargaMbps: perfilActual.planDescargaMbps,
        planSubidaMbps: perfilActual.planSubidaMbps,
      }
    : configuracionSonda;

  return (
    <div>
      <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 mb-6">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wider font-semibold text-blue-700">
              Consulta histórica
            </p>
            <h2 className="text-2xl font-bold text-slate-900 mt-1">
              Historial de mediciones
            </h2>
            <p className="text-sm text-slate-500 mt-2">
              Puedes revisar la vista actual o aislar únicamente las mediciones
              realizadas durante un perfil específico.
            </p>
          </div>

          <div className="min-w-[280px]">
            <label className="block text-xs uppercase tracking-wide text-slate-500 font-semibold mb-2">
              Filtrar por perfil
            </label>
            <select
              value={perfilSeleccionado}
              onChange={(e) => setPerfilSeleccionado(e.target.value)}
              className="w-full border border-slate-300 rounded-xl px-4 py-3 bg-white outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">Vista de la sonda seleccionada</option>
              {perfiles.map((perfil) => (
                <option key={perfil.id} value={perfil.id}>
                  {perfil.nombre} · {perfil.sonda}
                </option>
              ))}
            </select>
          </div>
        </div>

        {perfilActual && (
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mt-5 pt-5 border-t border-slate-200">
            <div>
              <p className="text-xs text-slate-500">Perfil</p>
              <p className="font-bold text-slate-800">{perfilActual.nombre}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Responsable</p>
              <p className="font-bold text-slate-800">
                {perfilActual.responsable || "-"}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Proveedor</p>
              <p className="font-bold text-slate-800">
                {proveedorHistorial}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Registros cargados</p>
              <p className="font-bold text-slate-800">{datos.length}</p>
            </div>
          </div>
        )}
      </section>

      {error && (
        <div className="mb-6 bg-red-50 border border-red-200 text-red-700 rounded-xl p-4">
          {error}
        </div>
      )}

      {cargando ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-500">
          Cargando historial del perfil...
        </div>
      ) : (
        <>
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl shadow-sm p-6 border border-slate-200">
              <h2 className="text-xl font-bold text-slate-800 mb-1">
                Latencia y jitter
              </h2>
              <p className="text-sm text-slate-500 mb-4">
                Evolución de estabilidad de la conexión.
              </p>

              <ResponsiveContainer width="100%" height={300}>
                <LineChart data={datos}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="hora" />
                  <YAxis />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="latencia"
                    strokeWidth={3}
                    name="Latencia"
                  />
                  <Line
                    type="monotone"
                    dataKey="jitter"
                    strokeWidth={3}
                    name="Jitter"
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="bg-white rounded-2xl shadow-sm p-6 border border-slate-200">
              <h2 className="text-xl font-bold text-slate-800 mb-1">
                Descarga y subida
              </h2>
              <p className="text-sm text-slate-500 mb-4">
                Throughput efectivo registrado por la sonda.
              </p>

              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={datos}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="hora" />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="descarga" name="Descarga" />
                  <Bar dataKey="subida" name="Subida" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <TablaUltimasMediciones
            historico={datos}
            parametros={parametros}
            configuracionSonda={configuracionEvaluacion}
          />
        </>
      )}
    </div>
  );
}


function TablaUltimasMediciones({ historico, parametros, configuracionSonda }) {
  const ultimas = [...historico].slice(-8).reverse();

  return (
    <section className="bg-white rounded-2xl shadow-md p-6 mt-8 border border-slate-100">
      <div className="flex items-center gap-3 mb-5">
        <Signal className="text-slate-700" />
        <div>
          <h2 className="text-xl font-bold text-slate-800">
            Últimas mediciones
          </h2>
          <p className="text-sm text-slate-500">
            Registro resumido de las mediciones más recientes recibidas por el sistema.
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-slate-500">
              <th className="py-3 px-3">Hora</th>
              <th className="py-3 px-3">Latencia</th>
              <th className="py-3 px-3">Jitter</th>
              <th className="py-3 px-3">TES</th>
              <th className="py-3 px-3">TEES</th>
              <th className="py-3 px-3">Descarga</th>
              <th className="py-3 px-3">Subida</th>
              <th className="py-3 px-3">Estado</th>
            </tr>
          </thead>

          <tbody>
            {ultimas.length === 0 ? (
              <tr>
                <td className="py-5 px-3 text-slate-500" colSpan="8">
                  No hay mediciones históricas disponibles.
                </td>
              </tr>
            ) : (
              ultimas.map((fila, index) => {
                const estados = [
                  evaluarMetrica("latencia", fila.latencia, true, parametros),
                  evaluarMetrica("jitter", fila.jitter, true, parametros),
                  evaluarMetrica("descarga", fila.descarga, true, parametros, configuracionSonda),
                  evaluarMetrica("subida", fila.subida, true, parametros, configuracionSonda),
                ];

                const cumplimientoFila = {
                  estado: estados.includes("No cumple")
                    ? "No cumple"
                    : estados.includes("Sin datos")
                    ? "Parcial"
                    : "Cumple",
                };

                return (
                  <tr
                    key={index}
                    className="border-b border-slate-100 hover:bg-slate-50"
                  >
                    <td className="py-3 px-3 font-semibold text-slate-700">
                      {fila.hora}
                    </td>
                    <td className="py-3 px-3">
                      {formatearNumero(fila.latencia)} ms
                    </td>
                    <td className="py-3 px-3">
                      {formatearNumero(fila.jitter)} ms
                    </td>
                    <td className="py-3 px-3">
                      {formatearNumero(fila.tes)} ms
                    </td>
                    <td className="py-3 px-3">
                      {formatearNumero(fila.tees)} %
                    </td>
                    <td className="py-3 px-3">
                      {formatearNumero(fila.descarga)} Mbps
                    </td>
                    <td className="py-3 px-3">
                      {formatearNumero(fila.subida)} Mbps
                    </td>
                    <td className="py-3 px-3">
                      <Semaforo estado={cumplimientoFila.estado} />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function App() {
  const [resumen, setResumen] = useState(null);
  const [historico, setHistorico] = useState([]);
  const [user, setUser] = useState(() => {
    const guardado = localStorage.getItem("user");
    return guardado ? JSON.parse(guardado) : null;
  });
  const [cargandoDatos, setCargandoDatos] = useState(false);
  const [errorDatos, setErrorDatos] = useState("");
  const [ultimaActualizacion, setUltimaActualizacion] = useState(null);
  const [parametros, setParametros] = useState(cargarParametrosCumplimiento);
  const [configuracionSonda, setConfiguracionSonda] = useState(cargarConfiguracionSonda);
  const [estadoHeartbeat, setEstadoHeartbeat] = useState(null);
  const [ahoraCuentaRegresiva, setAhoraCuentaRegresiva] = useState(Date.now());
  const [sondasDisponibles, setSondasDisponibles] = useState([]);
  const [sondaSeleccionada, setSondaSeleccionada] = useState(
    localStorage.getItem("sondaSeleccionada") || "raspi01"
  );
  const [perfiles, setPerfiles] = useState([]);
  const [perfilActivo, setPerfilActivo] = useState(null);
  const [seccionActiva, setSeccionActiva] = useState("dashboard");

  const token = localStorage.getItem("token");
  const esAdmin = user?.role === "admin";

  const cargarConfiguracionesGuardadas = async () => {
    const [parametrosRemotos, configuracionRemota] = await Promise.all([
      cargarConfiguracionRemota("parametros-cumplimiento"),
      cargarConfiguracionRemota("sonda-plan"),
    ]);

    if (parametrosRemotos) {
      const parametrosActualizados = {
        ...PARAMETROS_CUMPLIMIENTO_DEFAULT,
        ...parametrosRemotos,
      };
      setParametros(parametrosActualizados);
      guardarParametrosCumplimiento(parametrosActualizados);
    }

    if (configuracionRemota) {
      const configuracionActualizada = limpiarConfiguracionSonda(
        configuracionRemota
      );
      setConfiguracionSonda(configuracionActualizada);
      guardarConfiguracionSonda(configuracionActualizada);
    }
  };

  const cargarSondasDisponibles = async () => {
    const tokenActual = localStorage.getItem("token");
    if (!tokenActual) return;

    try {
      const res = await axios.get(`${API_URL}/sondas`, {
        headers: { Authorization: `Bearer ${tokenActual}` },
      });

      setSondasDisponibles(res.data.sondas || []);
    } catch (error) {
      console.error("Error cargando sondas:", error);
    }
  };

  const cargarPerfiles = async () => {
    const tokenActual = localStorage.getItem("token");
    if (!tokenActual) return;

    try {
      const res = await axios.get(`${API_URL}/perfiles`, {
        headers: { Authorization: `Bearer ${tokenActual}` },
      });

      const lista = res.data.perfiles || [];
      setPerfiles(lista);

      if (sondaSeleccionada && sondaSeleccionada !== "todas") {
        const activo = lista.find(
          (perfil) =>
            perfil.sonda === sondaSeleccionada && perfil.activo === true
        );
        setPerfilActivo(activo || null);
      } else {
        setPerfilActivo(null);
      }
    } catch (error) {
      console.error("Error cargando perfiles:", error);
      setPerfiles([]);
      setPerfilActivo(null);
    }
  };

  const cargarDatos = async () => {
    const tokenActual = localStorage.getItem("token");

    if (!tokenActual) {
      setUser(null);
      return;
    }

    setCargandoDatos(true);
    setErrorDatos("");

    try {
      const headers = {
        Authorization: `Bearer ${tokenActual}`,
      };

      const resumenUrl =
        sondaSeleccionada === "todas"
          ? `${API_URL}/metricas/resumen`
          : `${API_URL}/metricas/resumen/${sondaSeleccionada}`;

      const historicoUrl =
        sondaSeleccionada === "todas"
          ? `${API_URL}/metricas/historico`
          : `${API_URL}/metricas/historico/${sondaSeleccionada}`;

      const [resResumen, resHistorico] = await Promise.all([
        axios.get(resumenUrl, { headers }),
        axios.get(historicoUrl, { headers }),
      ]);

      setResumen(resResumen.data);
      setHistorico(resHistorico.data);

      const sondaConsulta =
        sondaSeleccionada === "todas"
          ? configuracionSonda?.sonda || resResumen.data?.sonda || "raspi01"
          : sondaSeleccionada;

      try {
        const resEstadoSonda = await axios.get(
          `${API_URL}/sondas/estado/${sondaConsulta}`,
          { headers }
        );

        setEstadoHeartbeat(resEstadoSonda.data);
      } catch (errorHeartbeat) {
        console.warn(
          "No se pudo consultar el heartbeat de la sonda.",
          errorHeartbeat.response?.status || errorHeartbeat.message
        );
        setEstadoHeartbeat(null);
      }

      setUltimaActualizacion(new Date());
    } catch (err) {
      console.error("Error cargando métricas:", err);

      if (err.response?.status === 401) {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        setUser(null);
        setResumen(null);
        setHistorico([]);
      } else {
        setErrorDatos("No se pudieron cargar las métricas del sistema.");
      }
    } finally {
      setCargandoDatos(false);
    }
  };

  useEffect(() => {
    const intervaloCuentaRegresiva = setInterval(() => {
      setAhoraCuentaRegresiva(Date.now());
    }, 1000);

    return () => clearInterval(intervaloCuentaRegresiva);
  }, []);

  useEffect(() => {
    if (!user) return;

    cargarConfiguracionesGuardadas();
    cargarSondasDisponibles();
    cargarPerfiles();
    cargarDatos();

    const intervalo = setInterval(() => {
      cargarDatos();
    }, INTERVALO_ACTUALIZACION_MS);

    return () => clearInterval(intervalo);
  }, [user, sondaSeleccionada]);

  const recargarPerfiles = async () => {
    await cargarPerfiles();
    await cargarSondasDisponibles();
    await cargarDatos();
  };

  const cerrarSesion = async () => {
    const tokenActual = localStorage.getItem("token");

    try {
      if (tokenActual) {
        await axios.post(
          `${API_URL}/auth/logout`,
          {},
          {
            headers: {
              Authorization: `Bearer ${tokenActual}`,
            },
          }
        );
      }
    } catch (err) {
      console.error("Error cerrando sesión:", err);
    }

    localStorage.removeItem("token");
    localStorage.removeItem("user");
    setUser(null);
    setResumen(null);
    setHistorico([]);
    setEstadoHeartbeat(null);
    setSondasDisponibles([]);
    setPerfiles([]);
    setPerfilActivo(null);
  };

  if (!user) {
    return <Login onLogin={setUser} />;
  }

  const resumenSeguro = resumen || {};

  const configuracionEvaluacion = perfilActivo
    ? {
        ...configuracionSonda,
        ubicacion: perfilActivo.ubicacion,
        planDescargaMbps: perfilActivo.planDescargaMbps,
        planSubidaMbps: perfilActivo.planSubidaMbps,
      }
    : configuracionSonda;

  const estadoSonda = evaluarEstadoSonda(
    resumenSeguro.ultima_medicion,
    estadoHeartbeat,
    configuracionSonda?.frecuenciaMedicionMin || 20
  );

  const cuentaRegresiva = calcularCuentaRegresiva(
    estadoHeartbeat?.proxima_medicion_utc,
    ahoraCuentaRegresiva
  );

  const estadoLatencia = evaluarMetrica(
    "latencia",
    resumenSeguro.latencia_ms,
    estadoSonda.activa,
    parametros
  );

  const estadoJitter = evaluarMetrica(
    "jitter",
    resumenSeguro.jitter_ms,
    estadoSonda.activa,
    parametros
  );

  const estadoPerdida = evaluarMetrica(
    "perdida",
    resumenSeguro.perdida_paquetes,
    estadoSonda.activa,
    parametros
  );

  const estadoDescarga = evaluarMetrica(
    "descarga",
    resumenSeguro.descarga_mbps,
    estadoSonda.activa,
    parametros,
    configuracionEvaluacion
  );

  const estadoSubida = evaluarMetrica(
    "subida",
    resumenSeguro.subida_mbps,
    estadoSonda.activa,
    parametros,
    configuracionEvaluacion
  );

  const estadoTES = evaluarMetrica(
    "tes",
    resumenSeguro.tes_ms,
    estadoSonda.activa,
    parametros,
    configuracionEvaluacion
  );

  const estadoTEES = evaluarMetrica(
    "tees",
    resumenSeguro.tees_pct,
    estadoSonda.activa,
    parametros,
    configuracionEvaluacion
  );

  const cumplimiento = calcularCumplimiento(
    resumen,
    parametros,
    estadoSonda.activa,
    configuracionEvaluacion
  );

  const analisis =
    estadoSonda.activa && resumen
      ? generarAnalisis(resumen, parametros, configuracionEvaluacion)
      : {
          estado: "Sin datos recientes",
          colorContenedor: "bg-slate-100 border-slate-300",
          colorTitulo: "text-slate-900",
          colorTexto: "text-slate-700",
          texto:
            "No es posible emitir un diagnóstico actualizado porque la sonda no registra mediciones recientes.",
          detalle:
            "Selecciona una sonda con datos recientes o verifica la conectividad del dispositivo.",
          recomendacion:
            "Verificar que la sonda esté encendida, conectada a internet y ejecutando el ciclo de medición.",
        };

  const alertas = resumen
    ? generarAlertas(
        resumen,
        estadoSonda,
        parametros,
        configuracionEvaluacion
      )
    : [
        {
          tipo: "advertencia",
          titulo: "Sin mediciones disponibles",
          mensaje:
            "No existen datos suficientes para generar alertas sobre la sonda seleccionada.",
        },
      ];

  const datosSondaVista = {
    ...configuracionSonda,
    sonda:
      sondaSeleccionada !== "todas"
        ? sondaSeleccionada
        : configuracionSonda.sonda || resumenSeguro.sonda || "raspi01",
    proveedor:
      resumenSeguro.proveedor ||
      "desconocido",
    ubicacion:
      perfilActivo?.ubicacion ||
      resumenSeguro.ubicacion ||
      configuracionSonda.ubicacion ||
      "desconocida",
  };

  const menu = [
    { id: "dashboard", label: "Dashboard", icon: <BarChart3 size={19} /> },
    { id: "perfiles", label: "Perfiles", icon: <User size={19} /> },
    ...(esAdmin
      ? [{ id: "sondas", label: "Sondas", icon: <Radio size={19} /> }]
      : []),
    { id: "historial", label: "Historial", icon: <Clock size={19} /> },
    { id: "comparacion", label: "Comparación", icon: <Gauge size={19} /> },
    { id: "reportes", label: "Reportes", icon: <Signal size={19} /> },
    ...(esAdmin
      ? [
          {
            id: "configuracion",
            label: "Configuración",
            icon: <SlidersHorizontal size={19} />,
          },
        ]
      : []),
  ];

  const titulos = {
    dashboard: ["Dashboard", "Monitoreo operativo y estado actual de la conexión."],
    perfiles: [
      "Perfiles de medición",
      "Organiza las campañas por persona, ubicación y plan contratado. El proveedor se detecta automáticamente.",
    ],
    sondas: [
      "Sondas",
      "Inventario y administración de las unidades físicas registradas.",
    ],
    historial: [
      "Historial",
      "Consulta la evolución de las métricas y separa resultados por perfil.",
    ],
    comparacion: [
      "Comparación",
      "Compara Ookla contra el servidor local del proveedor e iperf3 contra AWS Ohio.",
    ],
    reportes: [
      "Reportes",
      "Generación de reportes técnicos a partir de las mediciones almacenadas.",
    ],
    configuracion: [
      "Configuración",
      "Parámetros operativos, normativa y ajustes administrativos.",
    ],
  };

  const [tituloActual, subtituloActual] =
    titulos[seccionActiva] || titulos.dashboard;

  return (
    <div className="min-h-screen bg-slate-100">
      <aside className="hidden lg:flex lg:w-72 bg-slate-950 text-white h-screen fixed left-0 top-0 flex-col z-40">
        <div className="px-6 py-7 border-b border-white/10">
          <p className="text-xs uppercase tracking-[0.25em] text-blue-300 font-semibold">
            {PRODUCTO_SUBTITULO}
          </p>
          <h1 className="text-3xl font-bold mt-2">{PRODUCTO_NOMBRE}</h1>
          <p className="text-sm text-slate-400 mt-2">{PRODUCTO_VERSION}</p>
        </div>

        <nav className="p-4 space-y-2 flex-1">
          {menu.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSeccionActiva(item.id)}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-left font-semibold transition ${
                seccionActiva === item.id
                  ? "bg-blue-600 text-white"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </nav>

        <div className="p-4 border-t border-white/10">
          <div className="bg-white/5 rounded-xl p-4">
            <p className="text-xs text-slate-400">Sesión</p>
            <p className="font-bold mt-1">{user.nombre}</p>
            <p className="text-xs text-slate-400 mt-1">{user.role}</p>
          </div>

          <button
            type="button"
            onClick={cerrarSesion}
            className="w-full mt-3 bg-red-600 hover:bg-red-700 text-white px-4 py-3 rounded-xl font-semibold flex items-center justify-center gap-2"
          >
            <LogOut size={18} />
            Salir
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 lg:ml-72">
        <div className="lg:hidden bg-slate-950 text-white p-4 sticky top-0 z-40 shadow-lg">
          <div className="flex items-center justify-between gap-4 mb-3">
            <div>
              <h1 className="text-xl font-bold">{PRODUCTO_NOMBRE}</h1>
              <p className="text-xs text-slate-400">{PRODUCTO_VERSION}</p>
            </div>

            <button
              type="button"
              onClick={cerrarSesion}
              className="bg-red-600 px-3 py-2 rounded-lg text-sm font-semibold"
            >
              Salir
            </button>
          </div>

          <select
            value={seccionActiva}
            onChange={(e) => setSeccionActiva(e.target.value)}
            className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-3 text-white"
          >
            {menu.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </div>

        <header className="bg-white border-b border-slate-200 px-5 md:px-8 py-6">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div>
              <h2 className="text-3xl font-bold text-slate-900">
                {tituloActual}
              </h2>
              <p className="text-sm text-slate-500 mt-2">{subtituloActual}</p>
            </div>

            <div className="hidden md:flex items-center gap-3">
              <div className="bg-slate-100 border border-slate-200 rounded-xl px-4 py-3">
                <p className="text-xs text-slate-500">Usuario</p>
                <p className="text-sm font-bold text-slate-800">
                  {user.nombre} · {user.role}
                </p>
              </div>
            </div>
          </div>
        </header>

        <main className="p-5 md:p-8">
          {seccionActiva === "dashboard" && (
            <div>
              <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
                <div>
                  <p className="text-sm text-slate-500">
                    Actualización automática cada 30 segundos.
                  </p>
                </div>

                <button
                  onClick={cargarDatos}
                  disabled={cargandoDatos}
                  className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 px-4 py-3 rounded-xl font-semibold flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
                >
                  <RefreshCw
                    size={18}
                    className={cargandoDatos ? "animate-spin" : ""}
                  />
                  Actualizar
                </button>
              </section>

              <section className="bg-white rounded-2xl shadow-sm p-5 mb-6 border border-slate-200">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-slate-800">
                      Sonda visualizada
                    </h2>
                    <p className="text-sm text-slate-500 mt-1">
                      El perfil activo se aplica automáticamente a la evaluación.
                    </p>
                  </div>

                  <select
                    value={sondaSeleccionada}
                    onChange={(e) => {
                      setSondaSeleccionada(e.target.value);
                      localStorage.setItem(
                        "sondaSeleccionada",
                        e.target.value
                      );
                      setResumen(null);
                      setHistorico([]);
                    }}
                    className="border border-slate-300 rounded-xl px-4 py-3 bg-white text-slate-700 font-semibold outline-none focus:ring-2 focus:ring-blue-600 min-w-[260px]"
                  >
                    <option value="todas">Todas las sondas</option>
                    {sondasDisponibles.map((sonda) => (
                      <option key={sonda.id} value={sonda.id}>
                        {sonda.id} -{" "}
                        {sonda.nombre || sonda.ubicacion || "Sin nombre"}
                      </option>
                    ))}
                  </select>
                </div>
              </section>

              {errorDatos && (
                <div className="mb-6 bg-red-50 border border-red-200 text-red-700 rounded-xl p-4">
                  {errorDatos}
                </div>
              )}

              <section className="bg-white rounded-2xl shadow-sm p-6 mb-8 border border-slate-200">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-5">
                  <div className="flex items-center gap-3">
                    <Radio className="text-blue-700" />
                    <div>
                      <p className="text-sm text-slate-500">Sonda</p>
                      <p className="font-bold text-slate-800">
                        {datosSondaVista.sonda}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {estadoHeartbeat?.tipo_conexion_sonda === "Ethernet" ? (
                      <Network className="text-emerald-700" />
                    ) : (
                      <Wifi
                        className={
                          estadoHeartbeat?.tipo_conexion_sonda === "Wi-Fi"
                            ? "text-blue-700"
                            : "text-slate-500"
                        }
                      />
                    )}
                    <div>
                      <p className="text-sm text-slate-500">
                        Conexión de la sonda
                      </p>
                      <p className="font-bold text-slate-800">
                        {estadoHeartbeat?.tipo_conexion_sonda || "Desconocida"}
                      </p>
                      {estadoHeartbeat?.interfaz_red && (
                        <p className="text-xs text-slate-500 mt-1">
                          Interfaz: {estadoHeartbeat.interfaz_red}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <User className="text-blue-700" />
                    <div>
                      <p className="text-sm text-slate-500">Perfil activo</p>
                      <p className="font-bold text-slate-800">
                        {perfilActivo?.nombre || "Sin perfil"}
                      </p>
                      {perfilActivo?.responsable && (
                        <p className="text-xs text-slate-500 mt-1">
                          {perfilActivo.responsable}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <Wifi className="text-blue-700" />
                    <div>
                      <p className="text-sm text-slate-500">Proveedor</p>
                      <p className="font-bold text-slate-800">
                        {datosSondaVista.proveedor}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <MapPin className="text-blue-700" />
                    <div>
                      <p className="text-sm text-slate-500">Ubicación</p>
                      <p className="font-bold text-slate-800">
                        {datosSondaVista.ubicacion}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <Radio
                      className={
                        estadoSonda.activa
                          ? "text-green-700"
                          : "text-red-700"
                      }
                    />
                    <div>
                      <p className="text-sm text-slate-500">
                        Estado de sonda
                      </p>
                      <p
                        className={
                          estadoSonda.activa
                            ? "font-bold text-green-700"
                            : "font-bold text-red-700"
                        }
                      >
                        {estadoSonda.estado}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <Clock className="text-blue-700" />
                    <div>
                      <p className="text-sm text-slate-500">
                        Última medición
                      </p>
                      <p className="font-bold text-slate-800">
                        {resumenSeguro.ultima_medicion || "-"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <Clock className="text-indigo-700" />
                    <div>
                      <p className="text-sm text-slate-500">
                        Próxima medición
                      </p>
                      <p className="font-mono text-xl font-bold text-indigo-700">
                        {cuentaRegresiva.texto}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <Network className="text-blue-700" />
                    <div>
                      <p className="text-sm text-slate-500">
                        Plan del perfil
                      </p>
                      <p className="font-bold text-slate-800">
                        ↓{" "}
                        {formatearNumero(
                          configuracionEvaluacion?.planDescargaMbps
                        )}{" "}
                        / ↑{" "}
                        {formatearNumero(
                          configuracionEvaluacion?.planSubidaMbps
                        )}{" "}
                        Mbps
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              {!resumen ? (
                <section className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">
                  {cargandoDatos
                    ? "Cargando mediciones..."
                    : "No hay mediciones disponibles para esta selección."}
                </section>
              ) : (
                <>
                  <section className="mb-8">
                    <div className="mb-4">
                      <p className="text-xs uppercase tracking-wider font-semibold text-blue-700">
                        Rendimiento principal
                      </p>
                      <h2 className="text-xl font-bold text-slate-800 mt-1">
                        Calidad de la conexión
                      </h2>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
                      <Card
                        title="Descarga"
                        value={resumenSeguro.descarga_mbps}
                        unit="Mbps"
                        icon={<Download size={22} />}
                        estado={estadoDescarga}
                      />
                      <Card
                        title="Subida"
                        value={resumenSeguro.subida_mbps}
                        unit="Mbps"
                        icon={<Upload size={22} />}
                        estado={estadoSubida}
                      />
                      <Card
                        title="Latencia"
                        value={resumenSeguro.latencia_ms}
                        unit="ms"
                        icon={<Activity size={22} />}
                        estado={estadoLatencia}
                      />
                      <Card
                        title="Pérdida de paquetes"
                        value={resumenSeguro.perdida_paquetes}
                        unit="%"
                        icon={<Wifi size={22} />}
                        estado={estadoPerdida}
                      />
                    </div>
                  </section>

                  <section className="mb-8">
                    <div className="mb-4">
                      <p className="text-xs uppercase tracking-wider font-semibold text-slate-500">
                        Indicadores técnicos
                      </p>
                      <h2 className="text-lg font-bold text-slate-800 mt-1">
                        Estabilidad y establecimiento de sesión
                      </h2>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                      <Card
                        title="Jitter"
                        value={resumenSeguro.jitter_ms}
                        unit="ms"
                        icon={<Gauge size={22} />}
                        estado={estadoJitter}
                      />
                      <Card
                        title="TES"
                        value={resumenSeguro.tes_ms}
                        unit="ms"
                        icon={<Activity size={22} />}
                        estado={estadoTES}
                      />
                      <Card
                        title="TEES"
                        value={resumenSeguro.tees_pct}
                        unit="%"
                        icon={<CheckCircle size={22} />}
                        estado={estadoTEES}
                      />
                    </div>
                  </section>

                  <div className="mb-8">
                    <CumplimientoCard cumplimiento={cumplimiento} />
                  </div>

                  <section
                    className={`${analisis.colorContenedor} border rounded-2xl p-6 mb-8 shadow-sm`}
                  >
                    <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                      Análisis general
                    </p>
                    <h2
                      className={`text-2xl font-bold mt-2 ${analisis.colorTitulo}`}
                    >
                      Estado general: {analisis.estado}
                    </h2>
                    <p
                      className={`mt-4 text-sm leading-6 ${analisis.colorTexto}`}
                    >
                      {analisis.texto}
                    </p>
                    <p
                      className={`mt-3 text-sm leading-6 ${analisis.colorTexto}`}
                    >
                      {analisis.detalle}
                    </p>

                    <div className="mt-4 bg-white/70 rounded-xl p-4 border border-white">
                      <p className="text-sm font-semibold text-slate-800">
                        Recomendación técnica
                      </p>
                      <p className="text-sm text-slate-600 mt-1">
                        {analisis.recomendacion}
                      </p>
                    </div>
                  </section>

                  <section className="bg-white rounded-2xl shadow-sm p-6 border border-slate-200">
                    <div className="flex items-center gap-3 mb-5">
                      <AlertTriangle className="text-slate-700" />
                      <div>
                        <h2 className="text-xl font-bold text-slate-800">
                          Alertas del sistema
                        </h2>
                        <p className="text-sm text-slate-500">
                          Condiciones detectadas en la medición más reciente.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {alertas.map((alerta, index) => (
                        <AlertaItem key={index} alerta={alerta} />
                      ))}
                    </div>
                  </section>
                </>
              )}
            </div>
          )}

          {seccionActiva === "perfiles" && (
            <PerfilesMedicionPanel
              perfiles={perfiles}
              sondasDisponibles={sondasDisponibles}
              token={token}
              esAdmin={esAdmin}
              onRecargar={recargarPerfiles}
            />
          )}

          {seccionActiva === "sondas" && esAdmin && (
            <div className="space-y-6">
              <section className="bg-white rounded-2xl shadow-sm p-6 border border-slate-200">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div>
                    <p className="text-xs uppercase tracking-wider font-semibold text-blue-700">
                      Estado de red detectado
                    </p>
                    <h2 className="text-xl font-bold text-slate-800 mt-1">
                      {sondaSeleccionada === "todas"
                        ? "Sonda seleccionada para monitoreo"
                        : sondaSeleccionada}
                    </h2>
                    <p className="text-sm text-slate-500 mt-1">
                      El medio de conexión se obtiene automáticamente de la ruta
                      que usa Linux hacia el servidor iperf3.
                    </p>
                  </div>

                  <div className="flex items-center gap-4 bg-slate-50 border border-slate-200 rounded-2xl px-5 py-4">
                    {estadoHeartbeat?.tipo_conexion_sonda === "Ethernet" ? (
                      <Network className="text-emerald-700" size={28} />
                    ) : (
                      <Wifi
                        className={
                          estadoHeartbeat?.tipo_conexion_sonda === "Wi-Fi"
                            ? "text-blue-700"
                            : "text-slate-500"
                        }
                        size={28}
                      />
                    )}
                    <div>
                      <p className="text-xs text-slate-500">
                        Conexión actual de la sonda
                      </p>
                      <p className="text-lg font-bold text-slate-800">
                        {estadoHeartbeat?.tipo_conexion_sonda || "Desconocida"}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        {estadoHeartbeat?.interfaz_red
                          ? `Interfaz: ${estadoHeartbeat.interfaz_red}`
                          : "Esperando próximo heartbeat"}
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              <GestionSondas
                API_URL={API_URL}
                token={token}
                user={user}
              />
            </div>
          )}

          {seccionActiva === "historial" && (
            <HistorialPanel
              historico={historico}
              perfiles={perfiles}
              token={token}
              parametros={parametros}
              configuracionSonda={configuracionEvaluacion}
            />
          )}

          {seccionActiva === "comparacion" && (
            <ComparacionVelocidadPanel
              token={token}
              sondaSeleccionada={sondaSeleccionada}
            />
          )}

          {seccionActiva === "reportes" && (
            <ReportesDiarios
              API_URL={API_URL}
              token={token}
              sondasDisponibles={sondasDisponibles}
              perfiles={perfiles}
            />
          )}

          {seccionActiva === "configuracion" && esAdmin && (
            <div className="space-y-6">
              <ConfiguracionSondaPanel
                configuracionSonda={configuracionSonda}
                setConfiguracionSonda={setConfiguracionSonda}
              />

              <ParametrosCumplimientoPanel
                parametros={parametros}
                setParametros={setParametros}
              />
            </div>
          )}

          {ultimaActualizacion && (
            <p className="text-xs text-slate-500 mt-8 text-right">
              Última actualización del panel:{" "}
              {ultimaActualizacion.toLocaleTimeString()}
            </p>
          )}
        </main>
      </div>
    </div>
  );
}

