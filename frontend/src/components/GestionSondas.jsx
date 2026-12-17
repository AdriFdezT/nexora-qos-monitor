import { useEffect, useState } from "react";
import {
  Radio,
  Plus,
  Trash2,
  RefreshCw,
  Save,
  X,
  Wifi,
  MapPin,
  Activity,
} from "lucide-react";

const SONDA_INICIAL = {
  id: "",
  nombre: "",
  ubicacion: "",
  direccionReferencia: "",
  tipoConexion: "Fibra óptica",
  planDescargaMbps: 100,
  planSubidaMbps: 20,
  estadoRegistro: "registrada",
  observaciones: "",
};

function estadoBadge(sonda) {
  const estado = sonda?.estadoConexion?.estado || "Sin señal";
  const tieneMediciones = Boolean(sonda?.tieneMediciones);

  if (estado === "Activa") {
    return {
      texto: "Activa",
      clase: "bg-green-50 text-green-700 border-green-200",
    };
  }

  if (tieneMediciones) {
    return {
      texto: "Inactiva",
      clase: "bg-red-50 text-red-700 border-red-200",
    };
  }

  return {
    texto: "Registrada sin mediciones",
    clase: "bg-slate-100 text-slate-700 border-slate-300",
  };
}

export default function GestionSondas({ API_URL, token, user }) {
  const [sondas, setSondas] = useState([]);
  const [formulario, setFormulario] = useState(SONDA_INICIAL);
  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [modoEdicion, setModoEdicion] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);

  const esAdmin = user?.role === "admin";

  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  const cargarSondas = async () => {
    if (!token) return;

    setCargando(true);
    setError("");

    try {
      const res = await fetch(`${API_URL}/sondas`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.detail || "No se pudieron cargar las sondas.");
      }

      setSondas(data.sondas || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setCargando(false);
    }
  };

  const limpiarFormulario = () => {
    setFormulario(SONDA_INICIAL);
    setModoEdicion(false);
    setMostrarFormulario(false);
    setError("");
    setMensaje("");
  };

  const actualizarCampo = (campo, valor) => {
    setFormulario((actual) => ({
      ...actual,
      [campo]: valor,
    }));
  };

  const guardarSonda = async (e) => {
    e.preventDefault();

    if (!esAdmin) return;

    setError("");
    setMensaje("");

    const datos = {
      ...formulario,
      id: formulario.id.trim(),
      planDescargaMbps: Number(formulario.planDescargaMbps),
      planSubidaMbps: Number(formulario.planSubidaMbps),
    };

    if (!datos.id) {
      setError("El ID de la sonda es obligatorio.");
      return;
    }

    try {
      const url = modoEdicion
        ? `${API_URL}/sondas/${datos.id}`
        : `${API_URL}/sondas`;

      const metodo = modoEdicion ? "PUT" : "POST";

      const res = await fetch(url, {
        method: metodo,
        headers,
        body: JSON.stringify(datos),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.detail || "No se pudo guardar la sonda.");
      }

      setMensaje(
        modoEdicion
          ? "Sonda actualizada correctamente."
          : "Sonda registrada correctamente."
      );

      setMostrarFormulario(false);
      setModoEdicion(false);
      setFormulario(SONDA_INICIAL);
      await cargarSondas();
    } catch (err) {
      setError(err.message);
    }
  };

  const editarSonda = (sonda) => {
    setFormulario({
      id: sonda.id || "",
      nombre: sonda.nombre || "",
      ubicacion: sonda.ubicacion || "",
      direccionReferencia: sonda.direccionReferencia || "",
      tipoConexion: sonda.tipoConexion || "Fibra óptica",
      planDescargaMbps: sonda.planDescargaMbps || 0,
      planSubidaMbps: sonda.planSubidaMbps || 0,
      estadoRegistro: sonda.estadoRegistro || "registrada",
      observaciones: sonda.observaciones || "",
    });

    setModoEdicion(true);
    setMostrarFormulario(true);
    setError("");
    setMensaje("");
  };

  const eliminarSonda = async (sondaId) => {
    if (!esAdmin) return;

    const confirmar = window.confirm(
      `¿Seguro que quieres eliminar la sonda ${sondaId}?`
    );

    if (!confirmar) return;

    setError("");
    setMensaje("");

    try {
      const res = await fetch(`${API_URL}/sondas/${sondaId}`, {
        method: "DELETE",
        headers,
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.detail || "No se pudo eliminar la sonda.");
      }

      setMensaje("Sonda eliminada correctamente.");
      await cargarSondas();
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    cargarSondas();
  }, [token]);

  return (
    <section className="bg-white rounded-2xl shadow-md p-6 mb-8 border border-slate-100">
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 mb-6">
        <div className="flex items-start gap-3">
          <div className="bg-blue-50 text-blue-700 p-3 rounded-xl">
            <Radio />
          </div>

          <div>
            <h2 className="text-xl font-bold text-slate-800">
              Gestión de sondas
            </h2>
            <p className="text-sm text-slate-500 mt-1 leading-6 max-w-3xl">
              Registra y administra las sondas. El proveedor se detecta automáticamente a partir de cada medición y no se configura manualmente.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={cargarSondas}
            disabled={cargando}
            className="bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 px-4 py-3 rounded-xl font-semibold flex items-center gap-2 disabled:opacity-60"
          >
            <RefreshCw size={18} className={cargando ? "animate-spin" : ""} />
            Actualizar
          </button>

          {esAdmin && (
            <button
              type="button"
              onClick={() => {
                setFormulario(SONDA_INICIAL);
                setModoEdicion(false);
                setMostrarFormulario(true);
                setMensaje("");
                setError("");
              }}
              className="bg-blue-700 hover:bg-blue-800 text-white px-5 py-3 rounded-xl font-semibold flex items-center gap-2 shadow-sm"
            >
              <Plus size={18} />
              Nueva sonda
            </button>
          )}
        </div>
      </div>

      {mensaje && (
        <p className="text-sm font-semibold text-green-700 bg-green-50 border border-green-200 rounded-xl px-4 py-3 mb-5">
          {mensaje}
        </p>
      )}

      {error && (
        <p className="text-sm font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-5">
          {error}
        </p>
      )}

      {mostrarFormulario && esAdmin && (
        <form
          onSubmit={guardarSonda}
          className="border border-slate-200 bg-slate-50 rounded-2xl p-5 mb-6"
        >
          <div className="flex items-center justify-between gap-4 mb-4">
            <h3 className="font-bold text-slate-800">
              {modoEdicion ? "Editar sonda" : "Registrar nueva sonda"}
            </h3>

            <button
              type="button"
              onClick={limpiarFormulario}
              className="text-slate-500 hover:text-slate-800"
            >
              <X size={22} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">
                ID de sonda
              </label>
              <input
                type="text"
                value={formulario.id}
                onChange={(e) => actualizarCampo("id", e.target.value)}
                disabled={modoEdicion}
                className="w-full border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-600 bg-white disabled:bg-slate-200"
                placeholder="raspi02"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">
                Nombre
              </label>
              <input
                type="text"
                value={formulario.nombre}
                onChange={(e) => actualizarCampo("nombre", e.target.value)}
                className="w-full border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-600 bg-white"
                placeholder="Sonda zona Sur"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">
                Ubicación
              </label>
              <input
                type="text"
                value={formulario.ubicacion}
                onChange={(e) => actualizarCampo("ubicacion", e.target.value)}
                className="w-full border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-600 bg-white"
                placeholder="La Paz"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">
                Tipo de conexión
              </label>
              <select
                value={formulario.tipoConexion}
                onChange={(e) => actualizarCampo("tipoConexion", e.target.value)}
                className="w-full border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-600 bg-white"
              >
                <option>Fibra óptica</option>
                <option>HFC / Cable módem</option>
                <option>ADSL</option>
                <option>Radioenlace</option>
                <option>LTE / 4G</option>
                <option>5G</option>
                <option>Otro</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">
                Plan descarga
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={formulario.planDescargaMbps}
                onChange={(e) =>
                  actualizarCampo("planDescargaMbps", e.target.value)
                }
                className="w-full border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-600 bg-white"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">
                Plan subida
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={formulario.planSubidaMbps}
                onChange={(e) =>
                  actualizarCampo("planSubidaMbps", e.target.value)
                }
                className="w-full border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-600 bg-white"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">
                Estado de registro
              </label>
              <select
                value={formulario.estadoRegistro}
                onChange={(e) =>
                  actualizarCampo("estadoRegistro", e.target.value)
                }
                className="w-full border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-600 bg-white"
              >
                <option value="registrada">Registrada</option>
                <option value="instalada">Instalada</option>
                <option value="mantenimiento">Mantenimiento</option>
                <option value="retirada">Retirada</option>
              </select>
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
                className="w-full border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-600 bg-white"
                placeholder="Zona, edificio, referencia"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-sm font-bold text-slate-700 mb-2">
                Observaciones
              </label>
              <input
                type="text"
                value={formulario.observaciones}
                onChange={(e) =>
                  actualizarCampo("observaciones", e.target.value)
                }
                className="w-full border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-600 bg-white"
                placeholder="Sonda registrada, pendiente de instalación..."
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 mt-5">
            <button
              type="button"
              onClick={limpiarFormulario}
              className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 px-4 py-3 rounded-xl font-semibold"
            >
              Cancelar
            </button>

            <button
              type="submit"
              className="bg-blue-700 hover:bg-blue-800 text-white px-5 py-3 rounded-xl font-semibold flex items-center gap-2"
            >
              <Save size={18} />
              Guardar
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-slate-500">
              <th className="py-3 px-3">Sonda</th>
              <th className="py-3 px-3">Estado</th>
              <th className="py-3 px-3">Proveedor detectado</th>
              <th className="py-3 px-3">Ubicación</th>
              <th className="py-3 px-3">Plan</th>
              <th className="py-3 px-3">Última medición</th>
              {esAdmin && <th className="py-3 px-3">Acciones</th>}
            </tr>
          </thead>

          <tbody>
            {sondas.length === 0 ? (
              <tr>
                <td className="py-5 px-3 text-slate-500" colSpan={7}>
                  No hay sondas registradas.
                </td>
              </tr>
            ) : (
              sondas.map((sonda) => {
                const badge = estadoBadge(sonda);
                const ultima = sonda.ultimaMedicion;

                return (
                  <tr
                    key={sonda.id}
                    className="border-b border-slate-100 hover:bg-slate-50"
                  >
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-800">
                        {sonda.id}
                      </div>
                      <div className="text-xs text-slate-500">
                        {sonda.nombre || "Sin nombre"}
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <span
                        className={`border rounded-full px-3 py-1 text-xs font-bold ${badge.clase}`}
                      >
                        {badge.texto}
                      </span>
                    </td>

                    <td className="py-3 px-3">
                      <div className="flex items-start gap-2">
                        <Wifi size={16} className="text-blue-700 mt-0.5" />
                        <div>
                          <div className="font-semibold text-slate-800">
                            {ultima?.proveedor || "Sin datos"}
                          </div>
                          {ultima && (
                            <div className="text-xs text-slate-500 mt-0.5">
                              Detectado automáticamente
                              {ultima.tipo_conexion_medicion
                                ? ` · ${ultima.tipo_conexion_medicion}`
                                : ""}
                              {ultima.interfaz_medicion
                                ? ` · ${ultima.interfaz_medicion}`
                                : ""}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        <MapPin size={16} className="text-blue-700" />
                        {sonda.ubicacion || "-"}
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      {sonda.planDescargaMbps || 0}/{sonda.planSubidaMbps || 0} Mbps
                    </td>

                    <td className="py-3 px-3">
                      {ultima ? (
                        <div>
                          <div className="font-semibold text-slate-700">
                            {ultima.ultima_medicion}
                          </div>
                          <div className="text-xs text-slate-500">
                            ↓ {ultima.descarga_mbps} Mbps · ↑ {ultima.subida_mbps} Mbps
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-slate-500">
                          <Activity size={16} />
                          Sin mediciones
                        </div>
                      )}
                    </td>

                    {esAdmin && (
                      <td className="py-3 px-3">
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => editarSonda(sonda)}
                            className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 px-3 py-2 rounded-xl font-semibold"
                          >
                            Editar
                          </button>

                          <button
                            type="button"
                            onClick={() => eliminarSonda(sonda.id)}
                            className="bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 px-3 py-2 rounded-xl font-semibold flex items-center gap-1"
                          >
                            <Trash2 size={16} />
                            Eliminar
                          </button>
                        </div>
                      </td>
                    )}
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
